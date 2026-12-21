const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Idempotent boot migration for the bank application DUMP upload
 * (Super Admin → Application Tracking → Upload Bulk Application).
 *
 * Adds the dump columns that had no existing home on `applications`.
 * Columns that already existed are reused by the upload (see
 * crm/bulk-application-upload.controller.js → DUMP_FIELDS):
 *   CUSTOMER_NAME → customer_name, STATE → state, PIN_CODE → pincode,
 *   IPA_STATUS → ipa_stage, VKYC_STATUS → vkyc_stage, CAPTURE_LINK → vkyc_link,
 *   FINAL_DECISION → final_status, DECLINE_CODE → decline_code,
 *   DECLINE_DESCRIPTION → decline_reason, COMPANY_NAME → company_name,
 *   KYC Status → kyc_status, Card Activation Status → card_activation_stage,
 *   CREATION_DATE_TIME → submission_date, Final DAP Submission Date → final_dap.
 */
async function migrateApplicationDumpColumns() {
  await query(`
    ALTER TABLE applications
      ADD COLUMN IF NOT EXISTS customer_type        TEXT,
      ADD COLUMN IF NOT EXISTS sm_code              TEXT,
      ADD COLUMN IF NOT EXISTS lc1_code             TEXT,
      ADD COLUMN IF NOT EXISTS lc2_code             TEXT,
      ADD COLUMN IF NOT EXISTS lg_code              TEXT,
      ADD COLUMN IF NOT EXISTS variable_value       TEXT,
      ADD COLUMN IF NOT EXISTS dap_final_flag       TEXT,
      ADD COLUMN IF NOT EXISTS idcom_status         TEXT,
      ADD COLUMN IF NOT EXISTS vkyc_consent_date    TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS vkyc_expiry_date     TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS promo_code           TEXT,
      ADD COLUMN IF NOT EXISTS product_code         TEXT,
      ADD COLUMN IF NOT EXISTS final_decision_date  TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS current_stage        TEXT,
      ADD COLUMN IF NOT EXISTS bkyc_status_reason   TEXT,
      ADD COLUMN IF NOT EXISTS bkyc_status          TEXT,
      ADD COLUMN IF NOT EXISTS bkyc_reason          TEXT,
      ADD COLUMN IF NOT EXISTS decision_month       TEXT,
      ADD COLUMN IF NOT EXISTS product_description  TEXT,
      ADD COLUMN IF NOT EXISTS card_type            TEXT,
      ADD COLUMN IF NOT EXISTS application_no       TEXT,
      ADD COLUMN IF NOT EXISTS source_channel       TEXT,
      ADD COLUMN IF NOT EXISTS merged_defect_codes  TEXT,
      ADD COLUMN IF NOT EXISTS final_dap            TEXT,
      ADD COLUMN IF NOT EXISTS submission_date      TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS decision_filler_3    TEXT,
      -- columns the dump writes to that older databases may still lack
      ADD COLUMN IF NOT EXISTS bank_application_number VARCHAR(100),
      ADD COLUMN IF NOT EXISTS bank_ref_number      VARCHAR(100),
      ADD COLUMN IF NOT EXISTS customer_name        VARCHAR(255),
      ADD COLUMN IF NOT EXISTS state                VARCHAR(100),
      ADD COLUMN IF NOT EXISTS pincode              VARCHAR(20),
      ADD COLUMN IF NOT EXISTS company_name         VARCHAR(255),
      ADD COLUMN IF NOT EXISTS ipa_stage            VARCHAR(100),
      ADD COLUMN IF NOT EXISTS vkyc_stage           VARCHAR(100),
      ADD COLUMN IF NOT EXISTS vkyc_link            TEXT,
      ADD COLUMN IF NOT EXISTS vkyc_url             TEXT,
      ADD COLUMN IF NOT EXISTS final_status         VARCHAR(50),
      ADD COLUMN IF NOT EXISTS decline_code         VARCHAR(100),
      ADD COLUMN IF NOT EXISTS decline_reason       TEXT,
      ADD COLUMN IF NOT EXISTS kyc_status           VARCHAR(50),
      ADD COLUMN IF NOT EXISTS card_activation_stage VARCHAR(100),
      -- SBI dump (APPLICATION_NUMBER file): columns with no existing home.
      -- PROMO_CODE → promo_code, CARD_TYPE → card_type, RESI_CITY → city and
      -- EMP_DESIGNATION → designation reuse existing columns.
      ADD COLUMN IF NOT EXISTS source_code          TEXT,
      ADD COLUMN IF NOT EXISTS bank_application_status TEXT,
      ADD COLUMN IF NOT EXISTS appl_file_sent_date  DATE,
      ADD COLUMN IF NOT EXISTS sub_channel_name     TEXT,
      -- the SBI dump also writes these; older databases may lack them
      ADD COLUMN IF NOT EXISTS city                 VARCHAR(100),
      ADD COLUMN IF NOT EXISTS designation          VARCHAR(255),
      ADD COLUMN IF NOT EXISTS app_file_generated   VARCHAR(50),
      -- Axis Bank dump (APPLICATION_NO file): columns with no existing home.
      -- NAME → customer_name, CARDTYPE → card_type, CHANNEL → source_channel,
      -- IPA STATUS → ipa_stage, DECLINE REASON → decline_reason, EXISTING_C →
      -- customer_type and VKYC STATUS → vkyc_stage reuse existing columns.
      ADD COLUMN IF NOT EXISTS intro_date           DATE,
      ADD COLUMN IF NOT EXISTS blaze_output         TEXT,
      ADD COLUMN IF NOT EXISTS core_non_core        TEXT,
      ADD COLUMN IF NOT EXISTS etcc_no              TEXT,
      ADD COLUMN IF NOT EXISTS bank_final_status    TEXT
  `);

  // Dump rows are matched by the bank reference number.
  await query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_applications_bank_app_no_lower
      ON applications (LOWER(TRIM(bank_application_number)))
  `).catch(() => {});
  await query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_applications_bank_ref_no_lower
      ON applications (LOWER(TRIM(bank_ref_number)))
  `).catch(() => {});

  logger.info('[MIGRATION] Application dump columns ensured on applications');
}

module.exports = migrateApplicationDumpColumns;
