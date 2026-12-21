/**
 * HDFC bank-dump fields shown in the application "View" dialog.
 *
 * The values are the ones written by the bank dump upload
 * (crm/bulk-application-upload.controller.js → DUMP_FIELDS), read straight
 * from the applications row. Columns are read through to_jsonb(row) so the
 * query keeps working even before the dump-column migration has run.
 */
const HDFC_BANK_ID = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';

// Output key → applications column(s), first non-empty wins.
const HDFC_DUMP_COLUMNS = {
  application_reference_number: ['bank_ref_number', 'bank_application_number'],
  creation_date_time: ['submission_date'],
  customer_type: ['customer_type'],
  customer_name: ['customer_name'],
  state: ['state'],
  pin_code: ['pincode'],
  sm_code: ['sm_code'],
  lc1_code: ['lc1_code'],
  lc2_code: ['lc2_code'],
  lg_code: ['lg_code'],
  variable_value: ['variable_value'],
  ipa_status: ['ipa_stage'],
  dap_final_flag: ['dap_final_flag'],
  idcom_status: ['idcom_status'],
  vkyc_status: ['vkyc_stage'],
  vkyc_consent_date: ['vkyc_consent_date'],
  vkyc_expiry_date: ['vkyc_expiry_date'],
  capture_link: ['vkyc_url', 'vkyc_link'],
  promo_code: ['promo_code'],
  product_code: ['product_code'],
  final_decision: ['final_status'],
  final_decision_date: ['final_decision_date'],
  current_stage: ['current_stage'],
  decline_code: ['decline_code'],
  decline_description: ['decline_reason'],
  company_name: ['company_name'],
  bkyc_status: ['bkyc_status', 'bkyc_status_reason'],
  reason: ['bkyc_reason'],
  kyc_status: ['kyc_status'],
  decision_month: ['decision_month'],
  product_des: ['product_description'],
  card_type: ['card_type'],
  card_activation_status: ['card_activation_stage'],
  application_no: ['application_no'],
  source_channel: ['source_channel'],
  merged_defect_codes: ['merged_defect_codes'],
  final_dap_submission_date: ['final_dap'],
  decision_filler_3: ['decision_filler_3']
};

/**
 * SQL condition: the application belongs to HDFC Bank — the HDFC bank UUID, or
 * (when a bank name expression is given) a bank whose name contains "hdfc", any case.
 * HDFC ERGO (insurance) is a different company, not HDFC Bank, and is excluded.
 */
const hdfcBankConditionSql = (bankIdSql, bankNameSql = null) => {
  const byId = `(${bankIdSql})::text = '${HDFC_BANK_ID}'`;
  if (!bankNameSql) return byId;
  const name = `COALESCE(${bankNameSql}, '')`;
  return `(${byId} OR (${name} ILIKE '%hdfc%' AND ${name} NOT ILIKE '%ergo%'))`;
};

/**
 * SQL select item producing `hdfc_dump` (JSON object) for HDFC applications, NULL otherwise.
 * @param {string} appAlias      alias of the applications table (e.g. 'a')
 * @param {string} bankIdSql     SQL expression for the application's bank id (e.g. 'COALESCE(a.bank_id, p.bank_id)')
 * @param {string} [bankNameSql] SQL expression for the bank name (e.g. 'b.name'); also matches names containing "hdfc"
 * @param {string} [rowJsonSql]  SQL expression already holding to_jsonb(<applications row>), e.g. from a
 *                               LATERAL join, so the row is converted once instead of once per field
 */
const hdfcDumpSelectSql = (appAlias, bankIdSql, bankNameSql = null, rowJsonSql = null) => {
  const rowJson = rowJsonSql || `to_jsonb(${appAlias})`;
  const pairs = Object.entries(HDFC_DUMP_COLUMNS).map(([key, cols]) => {
    const values = cols.map((c) => `NULLIF(TRIM(${rowJson}->>'${c}'), '')`);
    return `'${key}', ${values.length > 1 ? `COALESCE(${values.join(', ')})` : values[0]}`;
  });
  return `CASE WHEN ${hdfcBankConditionSql(bankIdSql, bankNameSql)} THEN jsonb_build_object(${pairs.join(', ')}) END AS hdfc_dump`;
};

module.exports = { HDFC_BANK_ID, HDFC_DUMP_COLUMNS, hdfcBankConditionSql, hdfcDumpSelectSql };
