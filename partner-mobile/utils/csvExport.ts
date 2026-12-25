import { Alert } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getSecureItem } from '../services/storage.service';
import { isSubAdminUser } from './subAdminUtils';
import { HDFC_DECLINE_CODES, CURING_DESIGNATIONS } from './hdfcDeclineCodes';
import { SBI_DUMP_FIELDS, formatBankDumpValue } from './sbiDump';
import { AXIS_DUMP_FIELDS } from './axisDump';

// ── KYC Operator export (website ExportApplicationsModal parity) ──
// Only these CURRENT STAGE values (letters/digits only, lower case):
// "Pending for Bio KYC" / "Pending for Biokyc", "Pending for VKYC/SVKYC" / "Pending for VKYC / SVKYC", "EMAIL_VAL".
const KYC_EXPORT_STAGE_KEYS = ['pendingforbiokyc', 'pendingforvkycsvkyc', 'emailval'];
const stageKey = (v: any) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
// CURRENT STAGE: HDFC dump value first, then the Final form's in_process_stage.
const isKycExportStageApp = (app: any) => {
  const value = [
    app?.hdfc_dump?.CURRENT_STAGE,
    app?.hdfc_dump?.current_stage,
    app?.current_stage,
    app?.in_process_stage,
    app?.physical_details?.in_process_stage,
  ].find((v) => stageKey(v) !== '');
  return KYC_EXPORT_STAGE_KEYS.includes(stageKey(value));
};

// ── Curable Operator export (Physical / Digital; Email Curable codes are Digital) ──
// Code key: upper case, leading zeros removed, so Excel-trimmed "6A" / "08" match "06A" / "8".
const curableCodeKey = (code: any) => String(code ?? '').trim().toUpperCase().replace(/^0+/, '');
type CurableTeamCodes = { codes: Set<string>; types: Set<string> };
const codeKeysFor = (designation: string): CurableTeamCodes => {
  const items = HDFC_DECLINE_CODES.filter((c) => c.designation === designation);
  return {
    codes: new Set(items.map((c) => curableCodeKey(c.code))),
    types: new Set(items.map((c) => String(c.type).trim().toUpperCase())),
  };
};
const PHYSICAL_CODES = codeKeysFor(CURING_DESIGNATIONS.PHYSICAL_CURABLE);
const DIGITAL_CODES = codeKeysFor(CURING_DESIGNATIONS.DIGITAL_CURABLE);
// A stored decline code may be "41", "41 - SALARY CHECK NEGATIVE" (picker label) or
// "SALARY CHECK NEGATIVE" (type text): match the code, its leading token, or the type,
// the same way the on-screen curable list (listApplications) does.
const matchesCurableTeamCode = (code: string, team: CurableTeamCodes) => {
  const upper = code.trim().toUpperCase();
  const leading = upper.replace(/[^A-Z0-9].*$/, '');
  return team.codes.has(curableCodeKey(upper))
    || (leading !== '' && team.codes.has(curableCodeKey(leading)))
    || team.types.has(upper);
};
const CURABLE_EXPORT_APPROVED_STATES = ['approve', 'approved', 'super_admin_approved', 'sanctioned', 'disbursed', 'commission_released', 'commission_received'];
const EMPTY_CODE_VALUES = ['', 'NA', 'N/A', 'NONE', 'NULL'];
// DECLINE_CODE: HDFC dump value, then the application, then the Final form (never primary_decline_code).
const curableExportDeclineCode = (app: any) =>
  [app?.hdfc_dump?.decline_code, app?.decline_code, app?.physical_details?.decline_code]
    .map((v) => String(v ?? '').trim().toUpperCase())
    .find((v) => !EMPTY_CODE_VALUES.includes(v)) || '';
const isCurableExportApproved = (app: any) =>
  [app?.status, app?.final_status, app?.final_card_approve_status, app?.hdfc_dump?.final_decision, app?.physical_details?.final_status]
    .some((v) => CURABLE_EXPORT_APPROVED_STATES.includes(String(v ?? '').trim().toLowerCase().replace(/\s+/g, '_')));
const isCurableExportRow = (app: any, teamCodes: CurableTeamCodes) => {
  if (isCurableExportApproved(app)) return false;
  const code = curableExportDeclineCode(app);
  return code !== '' && matchesCurableTeamCode(code, teamCodes);
};

export const escapeCsvVal = (val: any): string => {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/[\r\n]+/g, ' ').replace(/"/g, '""');
  return `"${str}"`;
};

export const buildCsvString = (headers: string[], rows: any[][]): string => {
  const headerLine = headers.map(escapeCsvVal).join(',');
  const dataLines = rows.map((r) => r.map(escapeCsvVal).join(','));
  return [headerLine, ...dataLines].join('\n');
};

/**
 * Writes UTF-8 BOM + CSV content to cache/document directory and opens native share sheet.
 */
export async function exportCsvFile(
  filename: string,
  csvContent: string,
  dialogTitle = 'Export CSV'
): Promise<string> {
  const activeUser = await getSecureItem<any>('auth_user').catch(() => null);
  if (isSubAdminUser(activeUser)) {
    throw new Error('Download and export actions are restricted for Sub Admin');
  }
  const dir =
    (FileSystem as any).cacheDirectory ||
    (FileSystem as any).documentDirectory ||
    '';
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileUri = `${dir}${safeName}`;
  const encoding = (FileSystem as any).EncodingType?.UTF8 ?? 'utf8';
  const contentWithBom = csvContent.startsWith('\uFEFF')
    ? csvContent
    : `\uFEFF${csvContent}`;

  await FileSystem.writeAsStringAsync(fileUri, contentWithBom, { encoding });

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/csv',
      UTI: 'public.comma-separated-values-text',
      dialogTitle,
    });
  } else {
    Alert.alert('Export Ready', `Saved to:\n${fileUri}`);
  }
  return fileUri;
}

/** Insurance rows are masked for every role, Super Admin included. */
export const isInsuranceRow = (row: any): boolean =>
  row?.is_insurance === true || String(row?.category || row?.product_category || row?.category_slug || '').toLowerCase().includes('insurance');

export const maskMobileLast4 = (mobile: any, isSuperAdmin = false): string => {
  if (isSuperAdmin) return mobile ? String(mobile).trim() : 'N/A';
  if (!mobile) return 'N/A';
  const digits = String(mobile).replace(/\D/g, '');
  if (!digits) return 'N/A';
  return digits.length >= 4 ? `XXXXXX${digits.slice(-4)}` : `XXXXXX${digits}`;
};

export const maskPanLast4 = (pan: any, isSuperAdmin = false): string => {
  if (
    !pan ||
    String(pan).trim() === '' ||
    String(pan).toUpperCase() === 'N/A' ||
    String(pan).toUpperCase() === 'NA'
  ) {
    return 'NA';
  }
  const cleanPan = String(pan)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleanPan) return 'NA';
  if (isSuperAdmin) return cleanPan;
  return cleanPan.length >= 4 ? `XXXXXX${cleanPan.slice(-4)}` : `XXXX${cleanPan}`;
};

const KNOWN_HDFC_UUIDS = [
  'f0b5742d-f04d-4a91-b162-6009ddf6e345',
  '1eacfa67-1187-48c7-adde-8a6edcfe9969',
];

const isHdfcApp = (app: any): boolean => {
  if (!app) return false;
  const bId = String(app.bank_id || '').toLowerCase();
  if (KNOWN_HDFC_UUIDS.includes(bId)) return true;
  const bName = `${app.bank_name || ''} ${app.bank || ''} ${app.bank_code || ''} ${app.product_name || ''} ${app.product || ''}`.toLowerCase();
  return bName.includes('hdfc');
};

const pickCleanDumpVal = (...candidates: any[]): string => {
  for (const val of candidates) {
    if (val !== undefined && val !== null) {
      const clean = String(val).trim();
      if (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') {
        return clean;
      }
    }
  }
  return 'NA';
};

export type ExportPeriodId =
  | 'all'
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | 'this_month'
  | 'custom';

export interface ApplicationsCsvOptions {
  userRole?: string;
  userDesignation?: string;
  user?: any;
  period?: ExportPeriodId;
  fromDate?: string;
  toDate?: string;
  statusFilter?: string;
  bankFilter?: string;
}

/**
 * Client-side CSV generator matching website ExportApplicationsModal.jsx:
 * masks mobile & PAN to last 4 digits for non-SUPER_ADMIN users, selects
 * standard vs SBI vs 33-col HDFC dump format, and applies period/status/bank filters.
 */
export function buildApplicationsExportCsv(
  rawList: any[],
  opts: ApplicationsCsvOptions = {}
): { csv: string; filename: string; filteredCount: number; emptyMessage?: string } {
  const userRole = String(opts.userRole || opts.user?.role || opts.user?.user_role || '').toUpperCase();
  const userDesignation = String(opts.userDesignation || opts.user?.designation || '').toUpperCase();
  const isSuperAdminExport = ['SUPER_ADMIN', 'SUPERADMIN'].includes(userRole);
  const period = opts.period || 'all';
  const statusFilter = opts.statusFilter || 'all';
  const bankFilter = opts.bankFilter || 'all';

  let filtered = Array.isArray(rawList) ? [...rawList] : [];

  if (period !== 'all' && filtered.length > 0 && opts.fromDate && opts.toDate) {
    const from = new Date(`${opts.fromDate}T00:00:00`);
    const to = new Date(`${opts.toDate}T23:59:59`);
    if (!isNaN(from.getTime()) && !isNaN(to.getTime())) {
      filtered = filtered.filter((app) => {
        const d = new Date(app.created_at || app.application_date || app.createdAt);
        return !isNaN(d.getTime()) && d >= from && d <= to;
      });
    }
  }

  if (statusFilter !== 'all' && filtered.length > 0) {
    filtered = filtered.filter((app) => {
      const stat = String(app.status || '').toLowerCase();
      if (statusFilter === 'approved') {
        return ['approved', 'disbursed', 'commission_released', 'commission_received'].includes(stat);
      }
      if (statusFilter === 'pending') {
        return ['pending', 'details_submitted', 'submitted', 'under_review', 'operational_verified'].includes(stat);
      }
      if (statusFilter === 'rejected') {
        return ['rejected', 'cancelled', 'declined'].includes(stat);
      }
      return stat === statusFilter.toLowerCase();
    });
  }

  if (bankFilter !== 'all' && filtered.length > 0) {
    const bf = bankFilter.toLowerCase();
    if (bf === 'hdfc') {
      filtered = filtered.filter(isHdfcApp);
    } else {
      filtered = filtered.filter((app) => {
        const hay = `${app.bank_name || ''} ${app.bank || ''} ${app.bank_code || ''} ${app.product_name || ''}`.toLowerCase();
        return hay.includes(bf);
      });
    }
  }

  // KYC Operator export: only CURRENT STAGE Pending for Bio KYC / Pending for VKYC/SVKYC / EMAIL_VAL
  const isKycOperatorUser = ['KYC OPERATOR', 'KYC_OPERATOR'].includes(userDesignation) || ['KYC OPERATOR', 'KYC_OPERATOR'].includes(userRole);
  if (isKycOperatorUser && filtered.length > 0) {
    filtered = filtered.filter(isKycExportStageApp);
    if (filtered.length === 0) {
      return {
        csv: '', filename: 'applications_report.csv', filteredCount: 0,
        emptyMessage: 'No applications with Current Stage "Pending for Bio KYC", "Pending for VKYC / SVKYC" or "EMAIL_VAL" found for the selected filters.',
      };
    }
  }

  // Curable Operator export: never approved cases, and only rows whose DECLINE_CODE is one of the
  // operator's system curable codes (Physical, else Digital — Email Curable = Digital).
  const curableExportCodes = ['PHYSICAL CURABLE', 'PHYSICAL_CURABLE'].some((r) => userRole.includes(r) || userDesignation.includes(r))
    ? PHYSICAL_CODES
    : ['DIGITAL CURABLE', 'DIGITAL_CURABLE', 'EMAIL CURABLE', 'EMAIL_CURABLE'].some((r) => userRole.includes(r) || userDesignation.includes(r))
    ? DIGITAL_CODES
    : null;
  if (curableExportCodes && filtered.length > 0) {
    filtered = filtered.filter((app) => isCurableExportRow(app, curableExportCodes));
    if (filtered.length === 0) {
      const teamLabel = curableExportCodes === PHYSICAL_CODES ? 'Physical Curable' : 'Digital Curable';
      return {
        csv: '', filename: 'applications_report.csv', filteredCount: 0,
        emptyMessage: `No applications to export: none of the selected applications are open (not approved) with a ${teamLabel} decline code.`,
      };
    }
  }

  if (filtered.length === 0) {
    return { csv: '', filename: 'applications_report.csv', filteredCount: 0 };
  }

  const exportedBankNames = filtered.map((a) =>
    `${a.bank_name || ''} ${a.bank_code || ''} ${a.bank || ''} ${a.product_name || ''}`.toLowerCase()
  );

  const hasSbiData = filtered.some(
    (a) =>
      (a.appcode_status && a.appcode_status !== 'NA') ||
      (a.soft_approval_status && a.soft_approval_status !== 'NA') ||
      (a.iqa_stage && a.iqa_stage !== 'NA') ||
      (a.dispatch_status && a.dispatch_status !== 'NA') ||
      (a.app_file_generated && a.app_file_generated !== 'NA') ||
      a.physical_details?.appcode_status ||
      a.physical_details?.soft_approval_status ||
      a.physical_details?.iqa_stage ||
      a.physical_details?.dispatch_status ||
      a.physical_details?.app_file_generated
  );

  const hasHdfcData = filtered.some(
    (a) =>
      (a.bank_current_lead_status && a.bank_current_lead_status !== 'NA') ||
      (a.eligible_reqd && a.eligible_reqd !== 'NA') ||
      a.physical_details?.bank_current_lead_status ||
      a.physical_details?.eligible_reqd
  );

  const hasSbi = hasSbiData || isSuperAdminExport || exportedBankNames.some((b) => b.includes('sbi') || b.includes('state bank'));
  const hasHdfc = hasHdfcData || isSuperAdminExport || exportedBankNames.some((b) => b.includes('hdfc') || b.includes('tata'));

  const isAuthorizedForOpCodesAndReQd =
    ['SUPER_ADMIN', 'ADMIN', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'ADMINISTRATIVE_OPERATOR'].includes(userRole) ||
    ['ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_OPERATOR', 'OPERATIONAL HEAD', 'OPERATIONAL_HEAD'].includes(userDesignation);

  const colDefs: Array<{ header: string; getVal: (a: any) => any }> = [
    { header: 'Application No', getVal: (a) => a.app_number || a.application_no || a.id || '' },
    { header: 'Customer Name', getVal: (a) => a.customer_name || a.full_name || 'N/A' },
    { header: 'Mobile Number', getVal: (a) => maskMobileLast4(a.customer_mobile || a.mobile || a.phone || '', isSuperAdminExport && !isInsuranceRow(a)) },
    { header: 'Email', getVal: (a) => a.customer_email || a.email || 'N/A' },
    { header: 'PAN Number', getVal: (a) => maskPanLast4(a.pan_number || a.pan || '', isSuperAdminExport && !isInsuranceRow(a)) },
    { header: 'City', getVal: (a) => a.city || 'N/A' },
    { header: 'State', getVal: (a) => a.state || 'N/A' },
    { header: 'Pincode', getVal: (a) => a.pincode || 'N/A' },
    { header: 'Product Name', getVal: (a) => a.product_name || 'N/A' },
    { header: 'Bank Name', getVal: (a) => a.bank_name || 'N/A' },
    { header: 'Process Type', getVal: (a) => String(a.process_type || a.process_by || 'Direct Link').replace(/_/g, ' ') },
    { header: 'Referrer / Code', getVal: (a) => a.emp_code || a.Partner_code || a.partner_code || a.referrer_code || 'N/A' },
    { header: 'Status', getVal: (a) => String(a.status || 'pending').replace(/_/g, ' ') },
    { header: 'Commission Amount', getVal: (a) => a.commission_amount || 0 },
  ];

  if (hasSbi) {
    colDefs.push(
      { header: 'APPCODE Status', getVal: (a) => a.appcode_status || a.physical_details?.appcode_status || 'NA' },
      { header: 'Soft Approval Status', getVal: (a) => a.soft_approval_status || a.physical_details?.soft_approval_status || 'NA' },
      { header: 'IQA Stage', getVal: (a) => a.iqa_stage || a.physical_details?.iqa_stage || 'NA' }
    );
  }

  colDefs.push(
    {
      header: 'Bank Application Number',
      getVal: (a) => {
        const raw = a.bank_application_number || a.bank_ref_number || a.physical_details?.bank_application_number || '';
        const sysAppNo = a.app_number || '';
        return !raw || String(raw).trim() === '' || String(raw).trim() === String(sysAppNo).trim() || String(raw).toUpperCase() === 'N/A' || String(raw).toUpperCase() === 'NA'
          ? 'NA'
          : String(raw).trim();
      },
    },
    { header: 'VKYC Stage', getVal: (a) => a.vkyc_stage || a.kyc_stage || a.vkyc_status || a.physical_details?.vkyc_stage || 'NA' },
    { header: 'VKYC Link', getVal: (a) => pickCleanDumpVal(a.vkyc_url, a.physical_details?.vkyc_url) }
  );

  if (hasSbi) {
    colDefs.push({ header: 'Dispatch Status', getVal: (a) => a.dispatch_status || a.physical_details?.dispatch_status || 'NA' });
  }
  if (hasHdfc) {
    colDefs.push({ header: 'Bank Current Lead Status', getVal: (a) => a.bank_current_lead_status || a.physical_details?.bank_current_lead_status || 'NA' });
  }

  colDefs.push({ header: 'Final Status', getVal: (a) => pickCleanDumpVal(a.final_status, a.physical_details?.final_status) });
  if (hasSbi) {
    colDefs.push({ header: 'App File Generated', getVal: (a) => a.app_file_generated || a.appfile_generated || a.physical_details?.app_file_generated || 'NA' });
  }
  colDefs.push(
    {
      header: 'Bank Remark',
      getVal: (a) =>
        pickCleanDumpVal(
          a.user_remark,
          a.notes,
          a.user_notes,
          a.operational_remarks,
          a.physical_details?.user_remark,
          a.physical_details?.notes,
          a.bank_remark,
          a.physical_details?.bank_remark
        ),
    },
    { header: 'Decline Reason', getVal: (a) => pickCleanDumpVal(a.decline_reason, a.physical_details?.decline_reason) }
  );

  if (hasHdfc) {
    colDefs.push({ header: 'Eligible Re-QD', getVal: (a) => pickCleanDumpVal(a.eligible_reqd, a.physical_details?.eligible_reqd) });
  }
  if (isAuthorizedForOpCodesAndReQd) {
    colDefs.push(
      { header: 'Re-QD Date', getVal: (a) => a.requery_date || a.re_query_date || a.physical_details?.requery_date || 'NA' },
      { header: 'Sales Operator Code', getVal: (a) => a.sales_operator_code || a.physical_details?.sales_operator_code || 'NA' },
      { header: 'PAN Checker Code', getVal: (a) => a.pan_checker_code || a.physical_details?.pan_checker_code || 'NA' },
      { header: 'Remark Operator Code', getVal: (a) => a.remark_operator_code || a.physical_details?.remark_operator_code || 'NA' }
    );
  }
  colDefs.push(
    { header: 'Approved Amount', getVal: (a) => a.approved_amount || a.physical_details?.approved_amount || 0 },
    { header: 'Created Date', getVal: (a) => (a.created_at ? new Date(a.created_at).toLocaleDateString('en-IN') : 'N/A') }
  );

  // SBI / Axis bank dump columns (internal users only; the server never sends sbi_dump / axis_dump to partners)
  if (userRole !== 'PARTNER') {
    if (filtered.some((a) => a?.sbi_dump && typeof a.sbi_dump === 'object')) {
      SBI_DUMP_FIELDS.forEach(([key, label, type]) =>
        colDefs.push({ header: `SBI ${label}`, getVal: (a) => formatBankDumpValue(a?.sbi_dump?.[key], type) || 'NA' })
      );
    }
    if (filtered.some((a) => a?.axis_dump && typeof a.axis_dump === 'object')) {
      AXIS_DUMP_FIELDS.forEach(([key, label, type]) =>
        colDefs.push({ header: `AXIS ${label}`, getVal: (a) => formatBankDumpValue(a?.axis_dump?.[key], type) || 'NA' })
      );
    }
  }

  const HDFC_COL_DEFS: Array<{ header: string; getVal: (a: any) => any }> = [
    { header: 'Application no', getVal: (a) => a.app_number || a.application_no || a.id || '' },
    { header: 'Customer name', getVal: (a) => a.customer_name || a.full_name || a.pan_name || 'N/A' },
    { header: 'Mobile number', getVal: (a) => maskMobileLast4(a.customer_mobile || a.mobile || a.phone || '', isSuperAdminExport && !isInsuranceRow(a)) },
    { header: 'Email ID', getVal: (a) => a.customer_email || a.email || a.personal_email || 'N/A' },
    { header: 'Pan no', getVal: (a) => maskPanLast4(a.pan_number || a.pan || '', isSuperAdminExport && !isInsuranceRow(a)) },
    { header: 'City', getVal: (a) => a.city || a.physical_details?.city || 'N/A' },
    { header: 'State', getVal: (a) => a.state || a.physical_details?.state || 'N/A' },
    { header: 'Pincode', getVal: (a) => a.pincode || a.physical_details?.pincode || 'N/A' },
    { header: 'Product name', getVal: (a) => a.product_name || a.product || 'N/A' },
    { header: 'Bank name', getVal: (a) => a.bank_name || a.bank || 'HDFC Bank' },
    { header: 'Process type', getVal: (a) => String(a.process_type || a.process_by || 'Direct Link').replace(/_/g, ' ') },
    { header: 'Reference/ code', getVal: (a) => a.emp_code || a.Partner_code || a.partner_code || a.referrer_code || a.submitted_by_name || 'N/A' },
    { header: 'Status', getVal: (a) => String(a.status || 'pending').replace(/_/g, ' ') },
    { header: 'Incentive amount', getVal: (a) => a.incentive_amount ?? a.commission_amount ?? 0 },
    {
      header: 'Bank application no',
      getVal: (a) => {
        const raw = a.bank_application_number || a.bank_ref_number || a.physical_details?.bank_application_number || '';
        const sysAppNo = a.app_number || '';
        return !raw || String(raw).trim() === '' || String(raw).trim() === String(sysAppNo).trim() || String(raw).toUpperCase() === 'N/A' || String(raw).toUpperCase() === 'NA'
          ? 'NA'
          : String(raw).trim();
      },
    },
    { header: 'IPA STAGE', getVal: (a) => a.ipa_stage || a.physical_details?.ipa_stage || a.iqa_stage || a.physical_details?.iqa_stage || 'NA' },
    { header: 'Soft approval stage', getVal: (a) => a.soft_approval_stage || a.soft_approval_status || a.physical_details?.soft_approval_status || 'NA' },
    { header: 'KYC stage', getVal: (a) => a.kyc_stage || a.vkyc_stage || a.vkyc_status || a.physical_details?.vkyc_stage || 'NA' },
    { header: 'KYC link', getVal: (a) => pickCleanDumpVal(a.vkyc_url, a.physical_details?.vkyc_url, a.kyc_link) },
    { header: 'Dispatch status', getVal: (a) => a.dispatch_status || a.physical_details?.dispatch_status || 'NA' },
    { header: 'Final status form bank', getVal: (a) => a.final_status || a.physical_details?.final_status || a.bank_current_lead_status || 'NA' },
    { header: 'Final card approval', getVal: (a) => { const s = String(a.card_approval_stage ?? '').trim(); return !s || ['none', 'na', 'n/a', 'null'].includes(s.toLowerCase()) ? 'None' : s; } },
    { header: 'User remark', getVal: (a) => pickCleanDumpVal(a.user_remark, a.notes, a.user_notes, a.operational_remarks, a.physical_details?.user_remark) },
    { header: 'Bank remark', getVal: (a) => pickCleanDumpVal(a.user_remark, a.notes, a.bank_remark, a.physical_details?.bank_remark) },
    { header: 'Curable Remark', getVal: (a) => pickCleanDumpVal(a.queryable_remark, a.curable_remark, a.physical_details?.queryable_remark, a.curable_stage) },
    { header: 'Primary code', getVal: (a) => a.primary_code || a.decline_code || a.physical_details?.primary_code || 'NA' },
    { header: 'Secondary code', getVal: (a) => a.secondary_code || a.physical_details?.secondary_code || 'NA' },
    { header: 'Cureble type', getVal: (a) => a.cureble_type || a.curable_type || a.digital_remark || 'NA' },
    { header: 'Cureble operator code', getVal: (a) => a.cureble_operator_code || a.curable_operator_code || 'NA' },
    { header: 'Curable Sales Remark', getVal: (a) => pickCleanDumpVal(a.queryable_sales_remark, a.curable_sales_remark) },
    { header: 'Remark opretor code', getVal: (a) => a.remark_opretor_code || a.remark_operator_code || a.last_operator_code || 'NA' },
    { header: 'Decline reason', getVal: (a) => pickCleanDumpVal(a.decline_reason, a.decline_remark, a.offer_decline_reason) },
    { header: 'Created date', getVal: (a) => (a.created_at ? new Date(a.created_at).toLocaleDateString('en-IN') : 'N/A') },
  ];

  const isFinalHdfcDump =
    bankFilter.toLowerCase() === 'hdfc' ||
    (filtered.length > 0 && filtered.every(isHdfcApp));
  const activeColDefs = isFinalHdfcDump ? HDFC_COL_DEFS : colDefs;

  const datePart =
    period === 'all'
      ? 'all_time'
      : period === 'custom' && opts.fromDate && opts.toDate
      ? `${opts.fromDate}_to_${opts.toDate}`
      : period;
  const filename = `${isFinalHdfcDump ? 'hdfc_gharkapaisa_dump' : 'applications_report'}_${datePart}.csv`;

  const csv = buildCsvString(
    activeColDefs.map((c) => c.header),
    filtered.map((a) => activeColDefs.map((c) => c.getVal(a)))
  );

  return { csv, filename, filteredCount: filtered.length };
}
