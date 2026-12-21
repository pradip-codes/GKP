/**
 * SBI bank-dump fields: written by the SBI dump upload
 * (crm/bulk-application-upload.controller.js → SBI_DUMP_FIELDS) and shown in the
 * Admin / Super Admin / Employee application views as `sbi_dump`.
 *
 * Kept separate from hdfcDump.js so the HDFC dump stays exactly as it is.
 * Columns are read through to_jsonb(row), so the query keeps working even
 * before the dump-column migration has run.
 */
const SBI_BANK_ID = 'e7c2c604-139d-4fcf-a87c-695633535a02';

// Output key → applications column(s), first non-empty wins. Same order as the SBI dump file.
const SBI_DUMP_COLUMNS = {
  application_number: ['bank_application_number', 'bank_ref_number'],
  promo_code: ['promo_code'],
  card_type: ['card_type'],
  source_code: ['source_code'],
  application_status: ['bank_application_status'],
  resi_city: ['city'],
  emp_designation: ['designation'],
  appl_file_sent_date: ['appl_file_sent_date'],
  sub_channel_name: ['sub_channel_name']
};

// SBI group companies that are not SBI Card / SBI bank (their names contain "SBI" too).
const SBI_NON_CARD_NAME_PATTERNS = ['%life%', '%general%', '%insurance%', '%mutual%', '%securities%', '%caps%'];

/**
 * SQL condition: the application belongs to SBI — the SBI bank UUID, or (when a bank
 * name expression is given) a bank named "...SBI..." / "...State Bank..." that is not
 * one of the non-card SBI companies (SBI Life, SBI General, SBI Mutual Fund, ...).
 */
const sbiBankConditionSql = (bankIdSql, bankNameSql = null) => {
  const byId = `(${bankIdSql})::text = '${SBI_BANK_ID}'`;
  if (!bankNameSql) return byId;
  const name = `COALESCE(${bankNameSql}, '')`;
  const excluded = SBI_NON_CARD_NAME_PATTERNS.map((p) => `${name} NOT ILIKE '${p}'`).join(' AND ');
  return `(${byId} OR ((${name} ILIKE '%sbi%' OR ${name} ILIKE '%state bank%') AND ${excluded}))`;
};

/**
 * SQL select item producing `sbi_dump` (JSON object) for SBI applications, NULL otherwise.
 * Same arguments as hdfcDumpSelectSql.
 */
const sbiDumpSelectSql = (appAlias, bankIdSql, bankNameSql = null, rowJsonSql = null) => {
  const rowJson = rowJsonSql || `to_jsonb(${appAlias})`;
  const pairs = Object.entries(SBI_DUMP_COLUMNS).map(([key, cols]) => {
    const values = cols.map((c) => `NULLIF(TRIM(${rowJson}->>'${c}'), '')`);
    return `'${key}', ${values.length > 1 ? `COALESCE(${values.join(', ')})` : values[0]}`;
  });
  return `CASE WHEN ${sbiBankConditionSql(bankIdSql, bankNameSql)} THEN jsonb_build_object(${pairs.join(', ')}) END AS sbi_dump`;
};

// Raw SBI-dump-only columns: never sent to external partners.
const SBI_DUMP_PRIVATE_COLUMNS = ['source_code', 'bank_application_status', 'appl_file_sent_date', 'sub_channel_name'];

module.exports = { SBI_BANK_ID, SBI_DUMP_COLUMNS, SBI_DUMP_PRIVATE_COLUMNS, sbiBankConditionSql, sbiDumpSelectSql };
