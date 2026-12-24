/**
 * Migration: tables for the daily face training (see backend/docs/FACE_ENGINE.md).
 * They hold face numbers (embeddings), never photos. Rows follow the enrolment they came from,
 * so a revoked or replaced enrolment takes its learned faces with it.
 */
const { query } = require('../../config/database');
const logger = require('../../config/logger');

const migrateFaceProfiles = async () => {
  await query(`
    CREATE TABLE IF NOT EXISTS face_training_samples (
      template_id UUID NOT NULL REFERENCES employee_biometric_templates(id) ON DELETE CASCADE,
      source VARCHAR(20) NOT NULL CHECK (source IN ('ENROLLED', 'ATTENDANCE')),
      captured_on DATE NOT NULL DEFAULT CURRENT_DATE,
      embedding REAL[] NOT NULL,
      PRIMARY KEY (template_id, source, captured_on)
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS face_profiles (
      template_id UUID PRIMARY KEY REFERENCES employee_biometric_templates(id) ON DELETE CASCADE,
      embedding REAL[] NOT NULL,
      sample_count INT NOT NULL,
      trained_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS face_training_runs (
      id BIGSERIAL PRIMARY KEY,
      finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      summary JSONB NOT NULL
    )
  `);
  logger.info('[MIGRATION COMPLETE] Face profile tables are ready.');
};

module.exports = { migrateFaceProfiles };
