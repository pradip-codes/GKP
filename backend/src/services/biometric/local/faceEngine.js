/**
 * Self-hosted face engine. Runs on this server's CPU; no image leaves the backend.
 *
 *   YuNet        (MIT)         face box + 5 landmarks
 *   SFace        (Apache-2.0)  128-number face embedding, compared by cosine similarity
 *   MiniFASNet×2 (Apache-2.0)  passive anti-spoofing (printed photo / screen replay)
 *
 * Model files and licences are in backend/models/face.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MODEL_DIR = path.join(__dirname, '../../../../models/face');
const MODELS = {
  detector: { file: 'yunet.onnx', sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4' },
  recognizer: { file: 'sface.onnx', sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79' },
  spoofNear: { file: 'fas_v2.onnx', sha256: 'b32929adc2d9c34b9486f8c4c7bc97c1b69bc0ea9befefc380e4faae4e463907' },
  spoofWide: { file: 'fas_v1se.onnx', sha256: 'ebab7f90c7833fbccd46d3a555410e78d969db5438e169b6524be444862b3676' },
};

const DETECT_SIZE = 640; // YuNet input is fixed at 640x640
const MAX_IMAGE_SIDE = 1280;
const MAX_INPUT_PIXELS = 50e6; // refuse decompression bombs
const FACE_SCORE_MIN = 0.7;
const NMS_IOU = 0.3;
const MAX_FACE = 260; // widest face, in detector pixels, with reliable landmarks
const IDEAL_FACE = 180;

// Where SFace expects the eyes, nose and mouth corners in its 112x112 input
const ALIGN_POINTS = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

let loading = null;

/** Loads the models once. A failed load is retried on the next call. */
const load = () => {
  if (!loading) {
    loading = (async () => {
      const ort = require('onnxruntime-node');
      const sharp = require('sharp');
      const threads = Math.max(1, parseInt(process.env.FACE_ENGINE_THREADS || '2', 10) || 2);
      const sessions = {};
      for (const [name, { file, sha256 }] of Object.entries(MODELS)) {
        const bytes = await fs.promises.readFile(path.join(MODEL_DIR, file));
        if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) {
          throw new Error(`Face model ${file} is corrupt or was replaced`);
        }
        sessions[name] = await ort.InferenceSession.create(bytes, {
          intraOpNumThreads: threads,
          interOpNumThreads: 1,
          logSeverityLevel: 3, // errors only; SFace prints a warning per weight otherwise
        });
      }
      return { ort, sharp, sessions };
    })().catch((err) => { loading = null; throw err; });
  }
  return loading;
};

const run = async (name, data, dims) => {
  const { ort, sessions } = await load();
  const session = sessions[name];
  return session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, dims) });
};

/** Decodes a JPEG/PNG to RGB pixels, honouring phone rotation. */
const decode = async (buffer) => {
  const { sharp } = await load();
  const { data, info } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#000' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error('Unsupported image channels');
  return { data, width: info.width, height: info.height };
};

/**
 * Bilinear sampling into a planar float tensor. (a, b, tx, c, d, ty) maps output pixels to source pixels.
 * Pixels outside the source are 0, as in OpenCV's warpAffine.
 */
const sample = (img, outW, outH, [a, b, tx, c, d, ty], bgr) => {
  const { data, width: w, height: h } = img;
  const plane = outW * outH;
  const out = new Float32Array(plane * 3);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const sx = a * x + b * y + tx;
      const sy = c * x + d * y + ty;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      for (let k = 0; k < 4; k++) {
        const px = x0 + (k & 1);
        const py = y0 + (k >> 1);
        const weight = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy);
        if (!weight || px < 0 || py < 0 || px >= w || py >= h) continue;
        const src = (py * w + px) * 3;
        const dst = y * outW + x;
        for (let ch = 0; ch < 3; ch++) out[(bgr ? 2 - ch : ch) * plane + dst] += weight * data[src + ch];
      }
    }
  }
  return out;
};

const iou = (p, q) => {
  const w = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
  const h = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (p.w * p.h + q.w * q.h - w * h);
};

const detectAt = async (img, maxSide) => {
  const { sharp } = await load();
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  let small = img;
  if (scale < 1) {
    const { data, info } = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } })
      .resize(Math.round(img.width * scale), Math.round(img.height * scale), { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    small = { data, width: info.width, height: info.height };
  }
  const plane = DETECT_SIZE * DETECT_SIZE;
  const input = new Float32Array(plane * 3); // BGR, zero padding right and bottom
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const src = (y * small.width + x) * 3;
      const dst = y * DETECT_SIZE + x;
      input[dst] = small.data[src + 2];
      input[plane + dst] = small.data[src + 1];
      input[2 * plane + dst] = small.data[src];
    }
  }
  const out = await run('detector', input, [1, 3, DETECT_SIZE, DETECT_SIZE]);
  const sx = img.width / small.width;
  const sy = img.height / small.height;
  const found = [];
  for (const stride of [8, 16, 32]) {
    const cols = DETECT_SIZE / stride;
    const cls = out[`cls_${stride}`].data;
    const obj = out[`obj_${stride}`].data;
    const box = out[`bbox_${stride}`].data;
    const kps = out[`kps_${stride}`].data;
    for (let i = 0; i < cls.length; i++) {
      const clamp = (v) => Math.min(1, Math.max(0, v));
      const score = Math.sqrt(clamp(cls[i]) * clamp(obj[i]));
      if (score < FACE_SCORE_MIN) continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const w = Math.exp(box[i * 4 + 2]) * stride;
      const h = Math.exp(box[i * 4 + 3]) * stride;
      const points = [];
      for (let n = 0; n < 5; n++) {
        points.push([(kps[i * 10 + 2 * n] + col) * stride * sx, (kps[i * 10 + 2 * n + 1] + row) * stride * sy]);
      }
      found.push({
        score,
        x: ((col + box[i * 4]) * stride - w / 2) * sx,
        y: ((row + box[i * 4 + 1]) * stride - h / 2) * sy,
        w: w * sx,
        h: h * sy,
        points,
      });
    }
  }
  found.sort((p, q) => q.score - p.score);
  const kept = [];
  for (const f of found) if (kept.every((k) => iou(k, f) <= NMS_IOU)) kept.push(f);
  return kept.sort((p, q) => q.w * q.h - p.w * p.h);
};

/**
 * Faces in the image, largest first.
 * The detector places landmarks badly on big faces (a turned head looks straight), so a big or
 * missed face is measured again on a smaller copy where it is close to IDEAL_FACE pixels wide.
 */
const detect = async (img) => {
  const faces = await detectAt(img, DETECT_SIZE);
  if (!faces.length) return detectAt(img, DETECT_SIZE / 2);
  const side = Math.min(DETECT_SIZE, Math.max(img.width, img.height));
  const seenWidth = faces[0].w * (side / Math.max(img.width, img.height));
  if (seenWidth <= MAX_FACE) return faces;
  const again = await detectAt(img, Math.round(side * (IDEAL_FACE / seenWidth)));
  return again.length ? again : faces;
};

/** Unit-length embedding of one detected face. */
const embed = async (img, face) => {
  // Least-squares similarity transform from the 112x112 template to the image landmarks
  const mean = (pts) => pts.reduce((m, p) => [m[0] + p[0] / 5, m[1] + p[1] / 5], [0, 0]);
  const mt = mean(ALIGN_POINTS);
  const mf = mean(face.points);
  // Fit image -> template as OpenCV does, then invert it for sampling
  let re = 0;
  let im = 0;
  let norm = 0;
  for (let i = 0; i < 5; i++) {
    const fx = face.points[i][0] - mf[0];
    const fy = face.points[i][1] - mf[1];
    const gx = ALIGN_POINTS[i][0] - mt[0];
    const gy = ALIGN_POINTS[i][1] - mt[1];
    re += fx * gx + fy * gy;
    im += fx * gy - fy * gx;
    norm += fx * fx + fy * fy;
  }
  re /= norm;
  im /= norm;
  const det = re * re + im * im;
  const a = re / det;
  const b = im / det;
  const matrix = [a, b, mf[0] - a * mt[0] - b * mt[1], -b, a, mf[1] + b * mt[0] - a * mt[1]];
  const out = await run('recognizer', sample(img, 112, 112, matrix, false), [1, 3, 112, 112]);
  return normalize(Object.values(out)[0].data);
};

const normalize = (v) => {
  const length = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return Float32Array.from(v, (x) => x / length);
};

/** Cosine similarity of two embeddings, -1 to 1. */
const similarity = (p, q) => p.reduce((s, x, i) => s + x * q[i], 0);

/** Average of several embeddings of the same person; steadier than any single frame. */
const average = (list) => normalize(list[0].map((_, i) => list.reduce((s, v) => s + v[i], 0)));

const spoofCrop = (img, face, wanted) => {
  const scale = Math.min((img.height - 1) / face.h, (img.width - 1) / face.w, wanted);
  const cx = face.x + face.w / 2;
  const cy = face.y + face.h / 2;
  const x1 = Math.max(0, Math.trunc(cx - (face.w * scale) / 2));
  const y1 = Math.max(0, Math.trunc(cy - (face.h * scale) / 2));
  const x2 = Math.min(img.width - 1, Math.trunc(cx + (face.w * scale) / 2));
  const y2 = Math.min(img.height - 1, Math.trunc(cy + (face.h * scale) / 2));
  const kx = (x2 - x1 + 1) / 80;
  const ky = (y2 - y1 + 1) / 80;
  return sample(img, 80, 80, [kx, 0, x1 + kx / 2 - 0.5, 0, ky, y1 + ky / 2 - 0.5], true);
};

/** Probability (0-1) that the face is a live person and not a print or a screen. */
const realness = async (img, face) => {
  let total = 0;
  for (const [name, scale] of [['spoofNear', 2.7], ['spoofWide', 4.0]]) {
    const logits = Object.values(await run(name, spoofCrop(img, face, scale), [1, 3, 80, 80]))[0].data;
    const top = Math.max(...logits);
    const exp = Array.from(logits, (x) => Math.exp(x - top));
    total += exp[1] / exp.reduce((s, x) => s + x, 0); // class 1 = live
  }
  return total / 2;
};

/**
 * How far the head is turned: nose offset from the eye midpoint, in eye distances.
 * About 0 facing the camera, positive when the person turns to their own left.
 * On a flat photo the nose stays between the eyes however the photo is tilted, so the value barely moves.
 */
const yaw = (face) => {
  const [right, left, nose] = face.points;
  const ex = left[0] - right[0];
  const ey = left[1] - right[1];
  const nx = nose[0] - (left[0] + right[0]) / 2;
  const ny = nose[1] - (left[1] + right[1]) / 2;
  return (nx * ex + ny * ey) / (ex * ex + ey * ey || 1);
};

module.exports = { load, decode, detect, embed, similarity, average, realness, yaw };
