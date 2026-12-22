// SBI bank dump fields, in the same order and with the same names as the bank's dump file.
// Mirrors frontend/src/components/Admin/SbiBankDumpDetails.jsx and backend/src/utils/helpers/sbiDump.js.

export type BankDumpFieldType = 'text' | 'date';

export const SBI_BANK_ID = 'e7c2c604-139d-4fcf-a87c-695633535a02';

export const SBI_DUMP_FIELDS: [string, string, BankDumpFieldType?][] = [
  ['application_number', 'APPLICATION_NUMBER'],
  ['promo_code', 'PROMO_CODE'],
  ['card_type', 'CARD_TYPE'],
  ['source_code', 'SOURCE_CODE'],
  ['application_status', 'APPLICATION_STATUS'],
  ['resi_city', 'RESI_CITY'],
  ['emp_designation', 'EMP_DESIGNATION'],
  ['appl_file_sent_date', 'APPL_FILE_SENT_DATE', 'date'],
  ['sub_channel_name', 'Sub CHANNEL_NAME'],
];

// Dump key → application column(s), first non-empty wins. Used when the server did not send `sbi_dump`.
const SBI_DUMP_SOURCE_COLUMNS: Record<string, string[]> = {
  application_number: ['bank_application_number', 'bank_ref_number'],
  promo_code: ['promo_code'],
  card_type: ['card_type'],
  source_code: ['source_code'],
  application_status: ['bank_application_status'],
  resi_city: ['city'],
  emp_designation: ['designation'],
  appl_file_sent_date: ['appl_file_sent_date'],
  sub_channel_name: ['sub_channel_name'],
};

export const isBlankDumpValue = (v: any) => v == null || (typeof v !== 'object' && String(v).trim() === '');

// SBI group companies whose names contain "SBI" but that are not SBI Card / SBI bank.
const NON_CARD_SBI = /life|general|insurance|mutual|securities|caps/i;

/** True for SBI (card) applications: the SBI bank id, or a bank named SBI / State Bank. */
export const isSbiBankApplication = (app: any): boolean => {
  if (!app) return false;
  if (String(app.bank_id || app.bank?.id || '').toLowerCase() === SBI_BANK_ID) return true;
  const bank = String(app.bank_name || app.bank?.name || app.bank_code || '');
  return /sbi|state bank/i.test(bank) && !NON_CARD_SBI.test(bank);
};

/** SBI dump values: the server's `sbi_dump` when sent, else read from the application row. */
export const resolveSbiDumpValues = (app: any): Record<string, any> => {
  if (!app || typeof app !== 'object') return {};
  const sent = app.sbi_dump && typeof app.sbi_dump === 'object' ? app.sbi_dump : {};
  const out: Record<string, any> = {};
  Object.entries(SBI_DUMP_SOURCE_COLUMNS).forEach(([key, cols]) => {
    if (!isBlankDumpValue(sent[key])) { out[key] = sent[key]; return; }
    const col = cols.find((c) => !isBlankDumpValue(app[c]));
    out[key] = col ? app[col] : null;
  });
  return out;
};

/** A DATE value as "01 Dec 2026" (India time), from "2026-12-01" or an ISO timestamp. */
export const formatBankDumpDate = (v: any): string => {
  const s = String(v ?? '').trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:30`) : new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
};

/** Display text for one SBI / Axis dump field ('' when empty). */
export const formatBankDumpValue = (raw: any, type?: BankDumpFieldType): string => {
  if (isBlankDumpValue(raw)) return '';
  return type === 'date' ? formatBankDumpDate(raw) : String(raw).trim();
};
