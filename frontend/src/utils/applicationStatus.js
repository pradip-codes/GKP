// What an application counts as. The server decides it (backend/src/utils/helpers/applicationDecision.js) and sends
// status_group with every application, so the badges always match the KPI cards and the status filter.
export const STATUS_GROUP_LABELS = {
  pending: 'Pending Review',
  operational_verified: 'Operational Verified',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled'
};

export const APPROVED_STATUSES = [
  'approved', 'super_admin_approved', 'sanctioned', 'disbursed', 'commission_processing', 'commission_released', 'commission_received'
];
const PENDING_STATUSES = ['', 'pending', 'lead_created', 'created', 'new', 'draft', 'initiated', 'link_sent', 'confirmed', 'details_submitted', 'submitted', 'bank_form_submitted'];

// Without status_group (records from another endpoint) only our own status is known
export const getStatusGroup = (app) => {
  if (app?.status_group) return app.status_group;
  const status = String(app?.status || '').toLowerCase();
  if (status.startsWith('cancel')) return 'cancelled';
  if (isBankInProcess(app)) return 'operational_verified';
  if (APPROVED_STATUSES.includes(status)) return 'approved';
  if (/declin|reject/.test(status)) return 'rejected';
  return PENDING_STATUSES.includes(status) ? 'pending' : 'operational_verified';
};

export const isBankInProcess = (app) => app?.bank_decision === 'in_process';

// The server refuses an approval while the bank is In Process, unless App File Generated is Yes
export const isApprovalBlocked = (app) => isBankInProcess(app)
  && ![app?.app_file_generated, app?.physical_details?.app_file_generated].some((v) => String(v || '').trim().toLowerCase() === 'yes');

export const BANK_IN_PROCESS_NOTE = 'The bank decision is still In Process. When the bank has approved it, change the Final Decision in the Final form first.';
