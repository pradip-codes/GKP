/**
 * Attendance liveness with our own face engine, over HTTP.
 * The database, S3 and the neural networks are replaced, so this tests the rules and the wiring:
 * who passes, who is refused, and that a challenge works once.
 * Run: node src/tests/test_local_face_engine_flow.js
 */
process.env.FACE_ENGINE = 'local';
delete process.env.FACE_LOCAL_MATCH_THRESHOLD;
delete process.env.FACE_LOCAL_REAL_THRESHOLD;
delete process.env.FACE_LOCAL_SAME_PERSON_THRESHOLD;
const Module = require('module');
const assert = require('assert');

const USER = '10000000-0000-4000-8000-000000000002';
const EMP = '11111111-1111-4111-8111-111111111111';
const SESSION = '22222222-2222-4222-8222-222222222222';
let session;
let attempts;
let enrolled; // embedding of the enrolled photo
let profiles; // trained face profiles
let learned; // attendance faces kept for training
let audit; // audit log text

const query = async (sql, params = []) => {
  const q = sql.replace(/\s+/g, ' ').trim();
  const one = (row) => ({ rows: row ? [row] : [], rowCount: row ? 1 : 0 });
  if (q.startsWith('SELECT COUNT(*)::int AS count FROM attendance_verification_sessions')) return one({ count: attempts });
  if (q.includes('FROM face_profiles')) return { rows: profiles };
  if (q.startsWith('INSERT INTO face_training_samples')) { learned.push(params); return one(null); }
  if (/audit/i.test(q)) audit += JSON.stringify(params);
  if (q.includes('FROM users WHERE') || q.includes('FROM users u')) return one({ id: USER, role: 'EMPLOYEE', status: 'active', is_active: true, email: 'e@example.com' });
  if (q.includes('FROM employees')) return one({ id: EMP, user_id: USER, employee_status: 'ACTIVE' });
  if (q.includes('FROM employee_biometric_templates')) return one({ id: 't', version: 1, s3_key: 'employee-biometric/x.jpg' });
  if (q.includes('FROM attendance_verification_sessions WHERE id')) return one({ ...session });
  if (q.startsWith('UPDATE attendance_verification_sessions')) {
    if (q.includes('COALESCE(provider_liveness_session_id')) {
      session.provider_liveness_session_id ||= params[0];
      session.status = 'LIVENESS_PENDING';
    } else if (q.includes("'LOCAL_USED-'")) {
      if (session.provider_liveness_session_id !== params[1]) return one(null);
      session.provider_liveness_session_id = `LOCAL_USED-${params[1]}`;
    } else if (/[ ,]status = 'PASSED'/.test(q)) session.status = 'PASSED';
    else if (q.includes('liveness_status = $1, status = $2')) [session.liveness_status, session.status] = params;
    return one({ ...session });
  }
  return one(null);
};

const realRequire = Module.prototype.require;
Module.prototype.require = function patched(request) {
  if (/config\/database$/.test(request)) return { query, getClient: async () => ({ query, release() {} }), pool: {} };
  if (/aws\/s3\.service$/.test(request)) {
    const pass = (req, res, next) => next();
    return {
      upload: { single: () => pass, any: () => pass, array: () => pass, fields: () => pass },
      getObjectStream: async () => ({ stream: [Buffer.from(JSON.stringify({ faces: [{ v: enrolled, w: 200, h: 270 }] }))] }),
    };
  }
  if (/buildingGeofence\.service$/.test(request)) return { verifyLocationInBuilding: async (lat) => ({ matched: typeof lat === 'number', building: { name: 'HQ' } }) };
  // Run the rules in this process so the fake networks below apply
  if (/faceWorkerClient$/.test(request)) return { runJob: (job, input) => realRequire.call(module, '../services/biometric/local/faceRules')[job](input) };
  return realRequire.apply(this, arguments);
};

// A test "photo" is JSON describing what the networks would see
const engine = require('../services/biometric/local/faceEngine');
engine.load = async () => ({});
engine.decode = async (buffer) => ({ width: 640, height: 480, ...JSON.parse(buffer.toString()) });
engine.detect = async (img) => img.faces;
engine.yaw = (face) => face.yaw;
engine.embed = async (img, face) => Float32Array.from(face.v);
engine.realness = async (img, face) => face.real;

const express = require('express');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/jwt.js');
const auth = `Bearer ${jwt.sign({ id: USER, role: 'EMPLOYEE' }, JWT_SECRET, { expiresIn: '5m' })}`;

const ME = [1, 0];
const OTHER = [0, 1];
let n = 0;
const frame = (move, over = {}) => ({
  n: n++, // every camera frame is different
  faces: [{
    v: ME, real: 0.95, w: move === 'CLOSER' ? 270 : 200, h: move === 'CLOSER' ? 364 : 270,
    yaw: { LEFT: 0.3, RIGHT: -0.3 }[move] || 0.01, ...over,
  }],
});

const main = async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/attendance', require('../modules/attendance/attendance.routes'));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1/attendance/verification/liveness`;

  const reset = () => {
    session = { id: SESSION, employee_id: EMP, status: 'CREATED', liveness_status: 'PENDING', expires_at: new Date(Date.now() + 3e5) };
    attempts = 0;
    enrolled = ME;
    profiles = [];
    learned = [];
    audit = '';
  };
  const begin = async (engineName = 'local') => {
    const res = await fetch(`${base}/session`, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ session_id: SESSION, engine: engineName }) });
    return { http: res.status, ...(await res.json()) };
  };
  const send = async (id, frames) => {
    const form = new FormData();
    form.append('session_id', SESSION);
    form.append('provider_session_id', id);
    form.append('latitude', '18.5');
    form.append('longitude', '73.8');
    form.append('accuracy', '12');
    frames.forEach(({ step, body }, i) => form.append('frames', new Blob([JSON.stringify(body)], { type: 'image/jpeg' }), `${step}-${i}.jpg`));
    const res = await fetch(`${base}/result`, { method: 'POST', headers: { authorization: auth }, body: form });
    return { http: res.status, ...(await res.json()) };
  };
  const record = (steps, make = frame) => steps.flatMap((move, step) => [0, 1, 2].map(() => ({ step, body: make(move, step) })));
  const attempt = async (make, setup) => {
    reset();
    if (setup) setup();
    const { data } = await begin();
    return send(data.providerSessionId, record(data.steps, make));
  };
  const check = (name, ok, got) => { assert.ok(ok, `${name}: ${JSON.stringify(got)}`); console.log(`PASS  ${name}`); };

  let r = await attempt();
  check('genuine employee passes', r.http === 200 && session.status === 'PASSED', r);

  for (const [name, reason, make] of [
    ['still photo', 'MOVE_NOT_SEEN', () => frame('CENTER')],
    ['flat photo tilted to fake a turn', 'MOVE_NOT_SEEN', (m) => frame(m, m === 'LEFT' || m === 'RIGHT' ? { w: 140 } : {})],
    ['turns the wrong way', 'MOVE_NOT_SEEN', (m) => frame({ LEFT: 'RIGHT', RIGHT: 'LEFT' }[m] || 'CENTER')],
    ['another person does the moves', 'PERSON_CHANGED', (m, step) => frame(m, step ? { v: OTHER } : {})],
    ['screen or print', 'SPOOF_SUSPECTED', (m) => frame(m, { real: 0.05 })],
    ['second person beside the employee', 'MULTIPLE_FACES', (m) => { const f = frame(m); f.faces.push({ ...f.faces[0], w: 180 }); return f; }],
    ['nobody in the frame', 'NO_FACE', () => ({ n: n++, faces: [] })],
  ]) {
    r = await attempt(make);
    check(`refused: ${name}`, r.http === 400 && r.reason === reason && session.status !== 'PASSED', r);
  }

  r = await attempt(frame, () => { enrolled = OTHER; });
  check('refused: live person is not the enrolled employee', r.http === 400 && r.reason === 'FACE_MISMATCH' && session.status !== 'PASSED', r);

  const mine = { template_id: 't', code: 'EMP1', name: 'Asha', embedding: ME };
  const colleague = { template_id: 'c', code: 'EMP2', name: 'Ravi', embedding: OTHER };
  r = await attempt(frame, () => { profiles = [colleague, mine]; });
  check('the answer names the recognised employee', r.http === 200 && r.data.verification.identifiedAs.code === 'EMP1' && r.data.verification.identifiedAs.name === 'Asha', r);
  check('the verified face is kept for the next training', learned.length === 1 && learned[0][0] === 't' && learned[0][1] === 'ATTENDANCE' && Array.isArray(learned[0][2]), learned);

  r = await attempt((m) => frame(m, { v: OTHER }), () => { profiles = [colleague, mine]; });
  check('refused: a colleague marks attendance, and nothing is learned', r.http === 400 && r.reason === 'FACE_MISMATCH' && learned.length === 0, r);
  check('the colleague is named to admins only', audit.includes('EMP2') && !JSON.stringify(r).includes('Ravi'), { audit, r });

  const between = [0.7071, 0.7071];
  r = await attempt((m) => frame(m, { v: [0.6, 0.8] }), () => { profiles = [colleague, mine]; });
  check('refused: passes the limit but fits a colleague better', r.http === 400 && r.reason === 'FACE_MISMATCH', r);
  r = await attempt((m) => frame(m, { v: [0.9, 0.436] }), () => { profiles = [{ ...colleague, embedding: between }, mine]; });
  check('a look-alike colleague does not block the employee', r.http === 200 && r.data.verification.identifiedAs.code === 'EMP1', r);

  reset();
  let started = await begin();
  const again = await begin();
  check('asking twice returns the same challenge', again.data.providerSessionId === started.data.providerSessionId, again);
  r = await send('LOCAL-made-up:CENTER,LEFT', record(['CENTER', 'LEFT']));
  check('refused: a challenge the client invented', r.http === 400 && session.status !== 'PASSED', r);
  const both = await Promise.all([1, 2].map(() => send(started.data.providerSessionId, record(started.data.steps, () => frame('CENTER')))));
  check('two answers at once: only one is judged', both.filter((x) => x.reason === 'MOVE_NOT_SEEN').length === 1, both);
  r = await send(started.data.providerSessionId, record(started.data.steps));
  check('refused: second answer to a used challenge', r.http === 400 && session.status !== 'PASSED', r);

  reset();
  attempts = 10;
  started = await begin();
  check('too many attempts are blocked', started.http === 429 && started.reason === 'TOO_MANY_ATTEMPTS', started);

  reset();
  const aws = require('../services/biometric/faceLiveness.provider');
  aws.createLivenessSession = async () => ({ status: 'SESSION_CREATED', sessionId: 'aws-session' });
  aws.getTemporaryCredentials = async () => ({ accessKeyId: 'x' });
  r = await begin(null);
  check('mobile app, which does not ask for the local engine, stays on AWS', r.http === 200 && !r.data.engine && r.data.providerSessionId === 'aws-session', r);
  process.env.FACE_ENGINE = 'aws';
  reset();
  r = await begin();
  check('FACE_ENGINE=aws puts the website back on AWS', !r.data.engine && r.data.providerSessionId === 'aws-session', r);

  console.log('\nAll local face engine tests passed.');
  process.exit(0);
};

main().catch((err) => { console.error('FAIL ', err.message); process.exit(1); });
