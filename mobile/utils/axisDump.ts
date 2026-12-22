// Axis Bank dump fields, in the same order and with the same names as the bank's dump file.
// Mirrors frontend/src/components/Admin/AxisBankDumpDetails.jsx and backend/src/utils/helpers/axisDump.js.
import { BankDumpFieldType, isBlankDumpValue } from './sbiDump';

export const AXIS_DUMP_FIELDS: [string, string, BankDumpFieldType?][] = [
  ['application_no', 'APPLICATION_NO'],
  ['intro_date', 'INTRO DATE', 'date'],
  ['blaze_output', 'BLAZE_OUTPUT'],
  ['name', 'NAME'],
  ['card_type', 'CARDTYPE'],
  ['channel', 'CHANNEL'],
  ['ipa_status', 'IPA STATUS'],
  ['decline_reason', 'DECLINE REASON'],
  ['final_status', 'FINAL STATUS'],
  ['existing_c', 'EXISTING_C'],
  ['vkyc_status', 'VKYC STATUS'],
  ['core_non_core', 'CORE/NON-CORE'],
  ['etcc_no', 'ETCC NO'],
];

// Dump key → application column(s), first non-empty wins. Used when the server did not send `axis_dump`.
const AXIS_DUMP_SOURCE_COLUMNS: Record<string, string[]> = {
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
  etcc_no: ['etcc_no'],
};

/** True for Axis Bank applications: bank short code AXIS, or a bank named "...Axis...". */
export const isAxisBankApplication = (app: any): boolean => {
  if (!app) return false;
  const code = String(app.bank_code || app.bank?.short_code || '').trim();
  const bank = String(app.bank_name || app.bank?.name || '');
  return /^axis$/i.test(code) || /axis/i.test(bank);
};

/** Axis dump values: the server's `axis_dump` when sent, else read from the application row. */
export const resolveAxisDumpValues = (app: any): Record<string, any> => {
  if (!app || typeof app !== 'object') return {};
  const sent = app.axis_dump && typeof app.axis_dump === 'object' ? app.axis_dump : {};
  const out: Record<string, any> = {};
  Object.entries(AXIS_DUMP_SOURCE_COLUMNS).forEach(([key, cols]) => {
    if (!isBlankDumpValue(sent[key])) { out[key] = sent[key]; return; }
    const col = cols.find((c) => !isBlankDumpValue(app[c]));
    out[key] = col ? app[col] : null;
  });
  return out;
};
