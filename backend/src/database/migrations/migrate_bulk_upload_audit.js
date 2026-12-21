const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Idempotent migration for the bulk application upload audit log
 * (Super Admin → Applications Tracking → Audit Log).
 *
 * application_bulk_uploads       one row per applied file: who, when, which file, totals
 * application_bulk_upload_items  one row per file row: which application, old → new per field
 *
 * The uploader and the application number are also stored as text, so the log
 * stays readable after the user or the application is deleted.
 */
async function migrateBulkUploadAudit() {
  await query(`
    CREATE TABLE IF NOT EXISTS application_bulk_uploads (
      id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      file_name           TEXT,
      match_mode          VARCHAR(30),
      uploaded_by         UUID REFERENCES users(id) ON DELETE SET NULL,
      uploaded_by_name    TEXT,
      uploaded_by_email   TEXT,
      uploaded_by_role    TEXT,
      ip_address          TEXT,
      counts              JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS application_bulk_upload_items (
      id                  BIGSERIAL PRIMARY KEY,
      upload_id           UUID NOT NULL REFERENCES application_bulk_uploads(id) ON DELETE CASCADE,
      application_id      UUID REFERENCES applications(id) ON DELETE SET NULL,
      application_number  TEXT,
      reference_number    TEXT,
      row_number          INTEGER,
      status              VARCHAR(30) NOT NULL,
      changes             JSONB NOT NULL DEFAULT '[]'::jsonb,
      errors              JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    -- Which bank's dump the file was uploaded for (HDFC / SBI); NULL for older uploads.
    ALTER TABLE application_bulk_uploads ADD COLUMN IF NOT EXISTS bank TEXT;

    CREATE INDEX IF NOT EXISTS idx_app_bulk_uploads_created ON application_bulk_uploads(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_app_bulk_items_upload ON application_bulk_upload_items(upload_id, row_number);
    CREATE INDEX IF NOT EXISTS idx_app_bulk_items_app ON application_bulk_upload_items(application_id);
  `);
  logger.info('[MIGRATION] Bulk upload audit tables ensured');
}

module.exports = migrateBulkUploadAudit;
