/** Attendance and face registration accept only the account owner's own face. No real DB or AWS. */
const assert = require('assert');
const Module = require('module');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const ME = '11111111-1111-1111-1111-111111111111';
const USER = '22222222-2222-2222-2222-222222222222';
const state = { session: null, duplicate: null, sql: [], inspect: null, liveness: 0, similarity: true, inserted: 0 };

const query = async (sql, params = []) => {
  state.sql.push({ sql, params });
  if (/FROM attendance_verification_sessions/.test(sql)) return { rows: state.session ? [state.session] : [] };
  if (/JOIN employees me/.test(sql)) return { rows: state.duplicate ? [state.duplicate] : [] };
  if (/INSERT INTO employee_biometric_templates/.test(sql)) { state.inserted++; return { rows: [{ id: 't1', version: 1 }] }; }
  if (/FROM employee_biometric_templates/.test(sql) && /MAX/.test(sql)) return { rows: [{ max_ver: 0 }] };
  if (/FROM employee_biometric_templates/.test(sql)) return { rows: state.template ? [state.template] : [] };
  if (/FROM employees/.test(sql)) return { rows: [{ id: ME }] };
  return { rows: [], rowCount: 1 };
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (/config\/database$/.test(request)) return { query, getClient: async () => ({ query, release() {} }) };
  if (/audit\.service$/.test(request)) return { logAction: async () => {} };
  if (/faceBiometric\.provider$/.test(request)) return {
    inspectEnrollmentFace: async () => state.inspect, validateFaceQuality() {}, calculateImageHash: () => 'h',
    indexFaceReference: async () => ({ faceId: 'f-new' }),
  };
  if (/faceLiveness\.provider$/.test(request)) return {
    getLivenessSessionResult: async () => { state.liveness++; return { isLive: true, status: 'LIVENESS_PASSED', referenceImageBuffer: Buffer.from('x') }; },
  };
  if (/faceMatch\.provider$/.test(request)) return { compareFace: async () => ({ matched: false, matchStatus: 'FACE_MISMATCH', similarity: 12 }) };
  if (/s3\.service$|biometricStorage|s3Biometric/.test(request)) {
    return new Proxy({}, { get: () => async () => ({ bucket: 'b', key: 'k' }) });
  }
  return load.call(this, request, ...rest);
};

const jwt = require('jsonwebtoken');
const enrollment = require('../modules/attendance-enrollment/attendance-enrollment.service');
const verification = require('../modules/attendance-verification/attendance-verification.service');
const secret = require('../config/jwt')?.JWT_SECRET || process.env.JWT_SECRET;

const reqUser = { id: USER, role: 'EMPLOYEE', client_type: 'MOBILE' };
const enroll = (user = reqUser) => enrollment.commitFaceEnrollment({
  sessionToken: jwt.sign({ type: 'BIOMETRIC_ENROLLMENT_SESSION', employeeId: ME }, secret),
  imageBuffer: Buffer.alloc(30000), mimeType: 'image/jpeg', reqUser: user,
});

(async () => {
  state.inspect = { faceCount: 2, matches: null };
  await assert.rejects(enroll(), (e) => e.statusCode === 400 && /More than one face/.test(e.message));
  state.inspect = { faceCount: 0, matches: null };
  await assert.rejects(enroll(), (e) => e.statusCode === 400 && /No clear face/.test(e.message));

  state.inspect = { faceCount: 1, matches: [{ faceId: 'f-other', similarity: 99 }] };
  state.duplicate = { employee_id: 'x', employee_code: 'EMP009' };
  await assert.rejects(enroll(), (e) => e.statusCode === 409 && !/EMP009/.test(e.message), 'employee is not told whose face it is');
  await assert.rejects(enroll({ ...reqUser, role: 'SUPER_ADMIN' }), (e) => e.statusCode === 409 && /EMP009/.test(e.message));
  assert.strictEqual(state.inserted, 0, 'a refused face is never saved');

  state.duplicate = null;
  await enroll();
  assert.strictEqual(state.inserted, 1, 'own face registers');

  const check = (providerSessionId) => verification.validateLivenessResult({
    sessionId: 's1', providerSessionId, latitude: 18.5, longitude: 73.8, accuracy: 10, mocked: false, timestamp: Date.now(), speed: 0, reqUser,
  });
  state.session = { id: 's1', employee_id: ME, status: 'LIVENESS_PENDING', provider_liveness_session_id: 'aws-1', expires_at: new Date(Date.now() + 60000) };
  await assert.rejects(check('aws-other'), (e) => e.reason === 'LIVENESS_SESSION_MISMATCH');
  assert.strictEqual(state.liveness, 0);

  state.template = { id: 't1', version: 1, s3_key: 'k' };
  await assert.rejects(check('aws-1'), (e) => e.reason === 'FACE_MISMATCH' && /does not match/.test(e.message));
  assert.ok(!state.sql.some((q) => /INSERT INTO employee_attendance/.test(q.sql)), 'no attendance written');

  console.log('PASS: attendance accepts only the account owner\'s own face');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
