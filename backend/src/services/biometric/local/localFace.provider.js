/**
 * Face liveness and face match on our own server, in place of AWS Rekognition.
 *
 * Liveness: the server picks a random list of head movements for each session. The browser records
 * frames for each one, and the server checks that
 *   - one face is visible, and it is the same person in every step
 *   - the head really turned or came closer, in the order that was asked
 *   - the anti-spoofing models do not see a print or a screen
 * The browser's own opinion is never trusted.
 */
const crypto = require('crypto');
const logger = require('../../../config/logger');
const { runJob } = require('./faceWorkerClient');

const PREFIX = 'LOCAL-';
const MOVES = ['LEFT', 'RIGHT', 'CLOSER'];
const MAX_FRAMES = 30;

/** On unless FACE_ENGINE=aws. */
const isEnabled = () => String(process.env.FACE_ENGINE || 'local').toLowerCase() !== 'aws';

/** The steps are part of the id, which is stored on the session row, so any server can check the result. */
const createChallenge = () => {
  const steps = ['CENTER'];
  while (steps.length < 4) {
    const options = MOVES.filter((m) => m !== steps[steps.length - 1]);
    steps.push(options[crypto.randomInt(options.length)]);
  }
  return `${PREFIX}${crypto.randomUUID()}:${steps.join(',')}`;
};

const isLocalId = (id) => typeof id === 'string' && id.startsWith(PREFIX);
const stepsOf = (id) => id.split(':')[1].split(',');

/** @param files [{ step: number, buffer: Buffer }] in capture order */
const checkLiveness = async (challengeId, files) => {
  try {
    const started = Date.now();
    const result = await runJob('liveness', { steps: stepsOf(challengeId), files: files.slice(0, MAX_FRAMES) });
    logger.info('[LOCAL FACE] Liveness checked', {
      challengeId, isLive: result.isLive, reason: result.decisionReason, ms: Date.now() - started, ...result.details,
    });
    return result;
  } catch (err) {
    logger.error('[LOCAL FACE] Liveness check could not run:', err.message);
    return { isLive: false, status: 'LIVENESS_PROVIDER_ERROR', confidence: 0, error: err.message };
  }
};

const readS3 = async (key) => {
  const { getObjectStream } = require('../../aws/s3.service');
  const { stream } = await getObjectStream(key);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
};

/** Compares the live person with their enrolled photo. Same result shape as the AWS face match provider. */
const compareFace = async (embedding, referenceKey) => {
  const providerName = 'LOCAL_FACE_ENGINE';
  try {
    const { matched, matchStatus, score, threshold } = await runJob('match', { embedding, photo: await readS3(referenceKey) });
    if (matchStatus === 'REFERENCE_FACE_NOT_FOUND') logger.warn('[LOCAL FACE] No face found in enrolled photo', { referenceKey });
    return { matched, matchStatus, similarity: +(score * 100).toFixed(2), threshold: threshold * 100, providerName };
  } catch (err) {
    logger.error('[LOCAL FACE] Face match could not run:', err.message);
    return { matched: false, matchStatus: 'FACE_PROVIDER_ERROR', similarity: 0, providerName, error: err.message };
  }
};

/** Embedding of the face in a stored photo, or null when there is none. */
const embedPhoto = async (key) => runJob('embedPhoto', { photo: await readS3(key) });

/** Throws a 400 when an enrolment photo has no usable face, because attendance would fail every day afterwards. */
const assertEnrollmentPhoto = async (photo) => {
  let problem;
  try {
    problem = await runJob('enrollmentProblem', { photo });
  } catch (err) {
    // A server problem is not the employee's fault, so do not block enrolment for it
    logger.error('[LOCAL FACE] Engine unavailable, enrolment photo not checked:', err.message);
    return;
  }
  if (problem) {
    const error = new Error(problem);
    error.statusCode = 400;
    throw error;
  }
};

module.exports = { isEnabled, createChallenge, isLocalId, stepsOf, checkLiveness, compareFace, embedPhoto, assertEnrollmentPhoto, MAX_FRAMES };
