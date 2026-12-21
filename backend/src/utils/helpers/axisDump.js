/**
 * Axis Bank dump fields: written by the Axis dump upload
 * (crm/bulk-application-upload.controller.js → AXIS_DUMP_FIELDS) and shown in the
 * Admin / Super Admin / Employee application views as `axis_dump`.
 *
 * Kept separate from hdfcDump.js and sbiDump.js so those stay exactly as they are.
 * There is no fixed Axis bank id in the code: Axis is the bank whose short code is
 * AXIS or whose name contains "axis". Columns are read through to_jsonb(row), so the
 * query keeps working even before the dump-column migration has run.
 */

// Output key → applications column(s), first non-empty wins. Same order as the Axis dump file.
const AXIS_DUMP_COLUMNS = {
  application_no: ['bank_application_number', 'bank_ref_number'],
  intro_date: ['intro_date'],
  blaze_output: ['blaze_output'],
  name: ['customer_name'],
  card_type: ['card_type'],
  channel: ['source_channel'],
  ipa_status: ['ipa_stage'],
  decline_reason: ['decline_reason'],
  final_status: ['bank_final_status'],
  existing_c: ['customer_type'],
  vkyc_status: ['vkyc_stage'],
  core_non_core: ['core_non_core'],
  etcc_no: ['etcc_no']
};

/**
 * SQL condition: the application's bank is Axis Bank (short code AXIS, or a name containing "axis").
 * @param {string} bankNameSql e.g. 'b.name'
 * @param {string} [bankCodeSql] e.g. 'b.short_code'
 */
const axisBankConditionSql = (bankNameSql, bankCodeSql = null) => {
  const byName = `COALESCE(${bankNameSql}, '') ILIKE '%axis%'`;
  return bankCodeSql ? `(COALESCE(${bankCodeSql}, '') ILIKE 'axis' OR ${byName})` : `(${byName})`;
};

/**
 * SQL select item producing `axis_dump` (JSON object) for Axis Bank applications, NULL otherwise.
 * @param {string} appAlias      alias of the applications table (e.g. 'a')
 * @param {string} bankNameSql   bank name expression (e.g. 'b.name')
 * @param {string} [bankCodeSql] bank short code expression (e.g. 'b.short_code')
 * @param {string} [rowJsonSql]  expression already holding to_jsonb(<applications row>)
 */
const axisDumpSelectSql = (appAlias, bankNameSql, bankCodeSql = null, rowJsonSql = null) => {
  const rowJson = rowJsonSql || `to_jsonb(${appAlias})`;
  const pairs = Object.entries(AXIS_DUMP_COLUMNS).map(([key, cols]) => {
    const values = cols.map((c) => `NULLIF(TRIM(${rowJson}->>'${c}'), '')`);
    return `'${key}', ${values.length > 1 ? `COALESCE(${values.join(', ')})` : values[0]}`;
  });
  return `CASE WHEN ${axisBankConditionSql(bankNameSql, bankCodeSql)} THEN jsonb_build_object(${pairs.join(', ')}) END AS axis_dump`;
};

// Raw Axis-dump-only columns: never sent to external partners.
const AXIS_DUMP_PRIVATE_COLUMNS = ['intro_date', 'blaze_output', 'core_non_core', 'etcc_no', 'bank_final_status'];

module.exports = { AXIS_DUMP_COLUMNS, AXIS_DUMP_PRIVATE_COLUMNS, axisBankConditionSql, axisDumpSelectSql };
