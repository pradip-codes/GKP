/**
 * The rules of the face check. Runs inside faceWorker.js, because the networks block the thread they run on.
 */
const crypto = require('crypto');
const engine = require('./faceEngine');

const MIN_FACE_WIDTH = 80; // pixels
const TURN_MIN = 0.18; // yaw change from the person's own straight pose, roughly 25 degrees
const SHAPE_MIN = 0.82; // a tilted flat photo gets narrower, a real turned head does not
const STRAIGHT_MAX = 0.25; // wide, because phones and laptops are often held at an angle
const CLOSER_MIN = 1.2; // face width compared with the starting distance
const MIN_FRAMES_PER_STEP = 2;
const SECOND_FACE = 0.6; // another face this large, compared with the main one, is a second person

const setting = (name, fallback) => {
  const value = parseFloat(process.env[name]);
  return Number.isFinite(value) && value > 0 && value < 1 ? value : fallback;
};
// Cosine similarity needed to accept the enrolled person. See backend/docs/FACE_ENGINE.md for how it was chosen.
const matchThreshold = () => setting('FACE_LOCAL_MATCH_THRESHOLD', 0.45);
// The same person's turned face scores lower than a straight one, so this only has to catch a swap
const samePersonThreshold = () => setting('FACE_LOCAL_SAME_PERSON_THRESHOLD', 0.4);
const realThreshold = () => setting('FACE_LOCAL_REAL_THRESHOLD', 0.3);

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

// The website picks its error screen by words in the text, so avoid 'camera', 'location', 'outside' and 'accurate' here
const MESSAGES = {
  NO_FACE: 'We could not see your face clearly. Use good light, keep your full face in the circle and retry.',
  MULTIPLE_FACES: 'More than one person is visible. Please make sure only you are in the frame.',
  FACE_TOO_SMALL: 'You are too far away. Move a little closer and retry.',
  MOVE_NOT_SEEN: 'Your head movement did not match the instructions. Please follow each instruction and retry.',
  PERSON_CHANGED: 'The same person must stay in the frame for the whole check. Please retry.',
  SPOOF_SUSPECTED: 'Live presence could not be confirmed. Look straight ahead in good light, without a photo or screen, and retry.',
};

/** @param files [{ step: number, buffer: Uint8Array }] in capture order */
const liveness = async ({ steps, files }) => {
  const scores = {};
  const fail = (code, extra = {}) => ({
    isLive: false,
    status: 'LIVENESS_FAILED',
    decisionReason: code,
    message: MESSAGES[code],
    confidence: Math.round((scores.real || 0) * 100),
    details: { ...scores, ...extra },
  });

  const seen = new Set();
  let unreadable = 0;
  let crowded = 0;
  let tiny = 0;

  /** The single face in a frame, or null when the frame is unusable. */
  const look = async (buffer) => {
    // A camera never produces the same bytes twice
    const hash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (seen.has(hash)) return null;
    seen.add(hash);
    let img;
    try {
      img = await engine.decode(buffer);
    } catch (err) {
      unreadable++;
      return null;
    }
    const [face, second] = await engine.detect(img);
    if (!face) return null;
    // Ignore small faces in the background of an office, not someone standing alongside
    if (second && second.w > face.w * SECOND_FACE) { crowded++; return null; }
    if (face.w < MIN_FACE_WIDTH) { tiny++; return null; }
    return { img, face, yaw: engine.yaw(face), width: face.w / img.width, shape: face.w / face.h };
  };

  /** Looks through one step's frames until enough of them satisfy the rule. Later frames first: the move is complete there. */
  const search = async (step, enough, rule) => {
    const buffers = files.filter((f) => f.step === step).map((f) => f.buffer);
    const middle = Math.floor(buffers.length / 2);
    const good = [];
    const all = [];
    for (const buffer of [...buffers.slice(middle), ...buffers.slice(0, middle).reverse()]) {
      const f = await look(buffer);
      if (!f) continue;
      all.push(f);
      if (rule(f)) good.push(f);
      if (good.length === enough) break;
    }
    return { good, all };
  };

  // 1. A straight look first, as the starting point for judging the moves
  const { good: straight } = await search(0, 3, (f) => Math.abs(f.yaw) <= STRAIGHT_MAX);
  if (straight.length < MIN_FRAMES_PER_STEP) {
    if (crowded) return fail('MULTIPLE_FACES');
    return fail(tiny ? 'FACE_TOO_SMALL' : 'NO_FACE', { unreadable });
  }
  const baseYaw = median(straight.map((f) => f.yaw));
  const baseWidth = median(straight.map((f) => f.width));
  const baseShape = median(straight.map((f) => f.shape));

  // Then each movement, in the order the server asked for
  const proof = [];
  for (let i = 1; i < steps.length; i++) {
    const move = steps[i];
    const crowdedBefore = crowded;
    const { good, all } = await search(i, MIN_FRAMES_PER_STEP, (f) => {
      const turned = move === 'LEFT' ? f.yaw - baseYaw : baseYaw - f.yaw;
      if (move !== 'CLOSER') return turned >= TURN_MIN && f.shape / baseShape >= SHAPE_MIN;
      return f.width / baseWidth >= CLOSER_MIN && Math.abs(turned) < TURN_MIN;
    });
    if (good.length < MIN_FRAMES_PER_STEP) {
      if (crowded - crowdedBefore >= MIN_FRAMES_PER_STEP) return fail('MULTIPLE_FACES');
      return fail('MOVE_NOT_SEEN', { step: i, move, yaw: all.map((f) => +(f.yaw - baseYaw).toFixed(2)), closer: all.map((f) => +(f.width / baseWidth).toFixed(2)) });
    }
    // The least turned frame that still proves the move is the easiest to recognise
    good.sort((p, q) => Math.abs(p.yaw) - Math.abs(q.yaw));
    proof.push(good[0]);
  }

  // 2. The same person throughout
  const vectors = [];
  for (const f of straight) vectors.push(await engine.embed(f.img, f.face));
  const embedding = engine.average(vectors);
  const same = [];
  for (const f of proof) same.push(engine.similarity(embedding, await engine.embed(f.img, f.face)));
  scores.samePerson = same.map((s) => +s.toFixed(3));
  if (Math.min(...same) < samePersonThreshold()) return fail('PERSON_CHANGED');

  // 3. Not a print or a screen
  const real = [];
  for (const f of straight) real.push(await engine.realness(f.img, f.face));
  scores.real = real.reduce((s, x) => s + x, 0) / real.length;
  if (scores.real < realThreshold()) return fail('SPOOF_SUSPECTED');

  return {
    isLive: true,
    status: 'LIVENESS_PASSED',
    decisionReason: 'LIVENESS_CONFIRMED',
    confidence: Math.round(scores.real * 100),
    details: scores,
    embedding,
  };
};

/** Embedding of the largest face in a photo, or null when there is none. */
const embedPhoto = async ({ photo }) => {
  const img = await engine.decode(photo);
  const [face] = await engine.detect(img);
  return face ? engine.embed(img, face) : null;
};

/** Similarity of a live person to their enrolled photo. */
const match = async ({ embedding, photo }) => {
  const threshold = matchThreshold();
  const enrolled = await embedPhoto({ photo });
  if (!enrolled) return { matched: false, matchStatus: 'REFERENCE_FACE_NOT_FOUND', score: 0, threshold };
  const score = engine.similarity(embedding, enrolled);
  return { matched: score >= threshold, matchStatus: score >= threshold ? 'FACE_MATCHED' : 'FACE_MISMATCH', score, threshold };
};

/** What is wrong with an enrolment photo, or null when it is usable. */
const enrollmentProblem = async ({ photo }) => {
  await engine.load(); // a server problem must not be reported as a bad photo
  let faces;
  try {
    faces = await engine.detect(await engine.decode(photo));
  } catch (err) {
    return 'The face photo could not be read. Please capture it again.';
  }
  const [face, second] = faces;
  if (!face) return 'No face was found in the photo. Please capture a clear, front-facing photo in good light.';
  if (second && second.w > face.w * SECOND_FACE) return 'More than one face was found. Only the employee may be in the photo.';
  if (face.w < MIN_FACE_WIDTH) return 'The face is too small in the photo. Please move closer and capture again.';
  return null;
};

module.exports = { liveness, match, embedPhoto, enrollmentProblem, matchThreshold };
