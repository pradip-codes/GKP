/**
 * Learns each employee's face from their enrolled photo and their verified attendance, and tells who a live face is.
 *
 * The recognition network itself does not change. Training builds one profile per employee: the average of the
 * enrolled face and recent attendance faces.
 */
const { query, getClient } = require('../../../config/database');
const logger = require('../../../config/logger');
const localFace = require('./localFace.provider');
const { similarity, average } = require('./faceEngine');
const { matchThreshold } = require('./faceRules');

const LEARN_MIN = 0.55; // a day's face must be this close to the enrolled photo, so a wrong accept can never teach the profile
const KEEP_DAYS = 30; // most recent attendance faces used per employee
const TRAINING_LOCK = 730451928;

const ACTIVE = `
  FROM employee_biometric_templates t JOIN employees e ON e.id = t.employee_id
  WHERE t.status = 'ACTIVE' AND t.s3_key IS NOT NULL AND e.employee_status IS DISTINCT FROM 'TERMINATED'`;

const saveSample = (templateId, source, embedding) => query(
  `INSERT INTO face_training_samples (template_id, source, embedding) VALUES ($1, $2, $3::real[]) ON CONFLICT DO NOTHING`,
  [templateId, source, Array.from(embedding)] // pg would send a typed array as raw bytes
);

/** Keeps today's verified face for the next training. Never fails the attendance. */
const learnFromAttendance = async (templateId, embedding) => {
  try {
    await saveSample(templateId, 'ATTENDANCE', embedding);
  } catch (err) {
    logger.error(`[FACE TRAINING] Could not keep an attendance face: ${err.message}`);
  }
};

const learnEnrolledPhotos = async () => {
  const { rows } = await query(
    `SELECT t.id, t.s3_key, e.employee_id AS code ${ACTIVE}
       AND NOT EXISTS (SELECT 1 FROM face_training_samples s WHERE s.template_id = t.id AND s.source = 'ENROLLED')`
  );
  const unusable = [];
  let learned = 0;
  for (const { id, s3_key: key, code } of rows) {
    try {
      const embedding = await localFace.embedPhoto(key);
      if (embedding) {
        await saveSample(id, 'ENROLLED', embedding);
        learned++;
      } else unusable.push(code);
    } catch (err) {
      logger.warn(`[FACE TRAINING] Enrolled photo of ${code} skipped: ${err.message}`);
      unusable.push(code);
    }
  }
  return { learned, unusable };
};

const buildProfiles = async () => {
  const { rows } = await query(
    `SELECT s.template_id, s.source, s.captured_on::text AS day, s.embedding, e.employee_id AS code
       FROM face_training_samples s
       JOIN employee_biometric_templates t ON t.id = s.template_id
       JOIN employees e ON e.id = t.employee_id
      ORDER BY s.captured_on DESC`
  );
  const people = new Map();
  for (const row of rows) {
    if (!people.has(row.template_id)) people.set(row.template_id, { code: row.code, enrolled: null, days: [] });
    const person = people.get(row.template_id);
    if (row.source === 'ENROLLED') person.enrolled = row.embedding;
    else person.days.push(row);
  }

  const profiles = [];
  for (const [templateId, { code, enrolled, days }] of people) {
    if (!enrolled) continue;
    const good = days.filter((d) => similarity(d.embedding, enrolled) >= LEARN_MIN).slice(0, KEEP_DAYS);
    const vector = Array.from(average([enrolled, ...good.map((d) => d.embedding)]));
    await query(
      `INSERT INTO face_profiles (template_id, embedding, sample_count, trained_at) VALUES ($1, $2::real[], $3, NOW())
       ON CONFLICT (template_id) DO UPDATE SET embedding = EXCLUDED.embedding, sample_count = EXCLUDED.sample_count, trained_at = NOW()`,
      [templateId, vector, good.length + 1]
    );
    // Drop faces that were not used; they never will be
    await query(
      `DELETE FROM face_training_samples WHERE template_id = $1 AND source = 'ATTENDANCE' AND captured_on::text <> ALL($2::text[])
         AND captured_on < CURRENT_DATE`,
      [templateId, good.map((d) => d.day)]
    );
    profiles.push({ code, vector, samples: good.length + 1 });
  }
  return profiles;
};

/** Employees whose faces look the same: one person enrolled twice, a wrong photo, or relatives. */
const findLookAlikes = async (profiles) => {
  const pairs = [];
  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      if (similarity(profiles[i].vector, profiles[j].vector) >= matchThreshold()) pairs.push([profiles[i].code, profiles[j].code]);
    }
    if (i % 20 === 0) await new Promise(setImmediate); // let API requests through
  }
  return pairs;
};

/**
 * Trains all profiles. Returns the summary, or null when another server is training or a recent run exists.
 * @param {number} skipIfWithinHours do nothing when the last run is newer than this
 */
const train = async ({ skipIfWithinHours = 0 } = {}) => {
  if (!localFace.isEnabled()) return null;
  const client = await getClient(); // the lock belongs to this connection
  let locked = false;
  try {
    ({ rows: [{ locked }] } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [TRAINING_LOCK]));
    if (!locked) return null;
    const { rows: [recent] } = await query(
      `SELECT 1 FROM face_training_runs WHERE finished_at > NOW() - $1 * INTERVAL '1 hour' LIMIT 1`, [skipIfWithinHours]
    );
    if (recent) return null;

    // Forget enrolments that were revoked or replaced, and employees who left
    for (const table of ['face_training_samples', 'face_profiles']) {
      await query(`DELETE FROM ${table} WHERE template_id NOT IN (SELECT t.id ${ACTIVE})`);
    }
    const { learned, unusable } = await learnEnrolledPhotos();
    const profiles = await buildProfiles();
    const summary = {
      employees: profiles.length,
      faces: profiles.reduce((sum, p) => sum + p.samples, 0),
      newEnrolledPhotos: learned,
      unusablePhotos: unusable,
      lookAlikes: await findLookAlikes(profiles),
    };
    await query('INSERT INTO face_training_runs (summary) VALUES ($1)', [JSON.stringify(summary)]);
    logger.info(`[FACE TRAINING] Finished ${JSON.stringify(summary)}`);
    return summary;
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock($1)', [TRAINING_LOCK]).catch(() => {});
    client.release();
  }
};

const loadProfiles = async () => {
  try {
    const { rows } = await query(
      `SELECT p.template_id, p.embedding, e.employee_id AS code, e.full_name AS name
         FROM face_profiles p JOIN employee_biometric_templates t ON t.id = p.template_id JOIN employees e ON e.id = t.employee_id
        WHERE t.status = 'ACTIVE' AND e.employee_status IS DISTINCT FROM 'TERMINATED'`
    );
    return rows;
  } catch (err) {
    logger.error(`[FACE TRAINING] Profiles unavailable, using the enrolled photo only: ${err.message}`);
    return [];
  }
};

/**
 * Checks a live face against the signed-in employee, and finds who it is among all employees.
 * Same result shape as the AWS face match provider, plus identifiedAs: { code, name } or null when nobody matches.
 */
const recognise = async (embedding, template) => {
  const threshold = matchThreshold();
  const scored = (await loadProfiles()).map((p) => ({ ...p, score: similarity(embedding, p.embedding) }));
  const own = scored.find((p) => p.template_id === template.id);
  const best = scored.reduce((top, p) => (!top || p.score > top.score ? p : top), null);
  const identifiedAs = best && best.score >= threshold ? { code: best.code, name: best.name } : null;

  // Enrolled since the last training: compare with the photo itself
  if (!own) return { ...(await localFace.compareFace(embedding, template.s3_key)), identifiedAs };

  // A colleague fits better, unless both profiles look alike (relatives, or one person with two records)
  const isColleague = best !== own && best.score >= threshold && similarity(best.embedding, own.embedding) < threshold;
  const matched = own.score >= threshold && !isColleague;
  return {
    matched,
    matchStatus: matched ? 'FACE_MATCHED' : 'FACE_MISMATCH',
    similarity: +(own.score * 100).toFixed(2),
    threshold: threshold * 100,
    providerName: 'LOCAL_FACE_ENGINE',
    identifiedAs: matched ? { code: own.code, name: own.name } : identifiedAs,
  };
};

module.exports = { train, recognise, learnFromAttendance };
