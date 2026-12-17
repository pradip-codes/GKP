import apiClient from './api';

export interface EmployeeProfileData {
  employee: {
    id: string;
    employee_id: string;
    full_name: string;
    email_id?: string;
    mobile_number: string;
    designation: string;
    department?: string;
    employee_status?: string;
    activation_status?: string;
    total_applications: number;
    approved_applications: number;
    leads_count: number;
    team_size: number;
    active_members: number;
  };
  incentives_summary?: {
    total_incentives: number;
    paid_incentives: number;
    pending_incentives: number;
  };
  total_applications: number;
  approved_applications: number;
  leads_count: number;
  team_size: number;
  active_members: number;
}

export interface EmployeeIncentiveStats {
  total_paid: number;
  pending_incentive: number;
  total_leads_converted: number;
}

export interface EmployeeIncentiveTransaction {
  id: string;
  application_id?: string;
  app_number?: string;
  product_name?: string;
  amount: number;
  status: string;
  created_at: string;
}

export interface EmployeeIncentivesResponse {
  success: boolean;
  stats?: EmployeeIncentiveStats;
  transactions?: EmployeeIncentiveTransaction[];
}

export interface EmployeeApplicationItem {
  id: string;
  app_number: string;
  customer_name: string;
  customer_mobile: string;
  product_name: string;
  bank_name?: string;
  status: string;
  created_at: string;
}

export interface EmployeeTeamMember {
  id: string;
  employee_id: string;
  full_name: string;
  designation: string;
  mobile_number?: string;
  hierarchy_level?: string;
  overall_progress?: number;
  manager_name?: string;
  team_leader_name?: string;
}

export interface EmployeeTeamParams {
  date?: string;
  team_leader_id?: string;
  senior_manager_manager_id?: string;
  senior_manager_team_leader_id?: string;
}

export interface EmployeeTeamResponse {
  success: boolean;
  designation?: string;
  hierarchy_level?: string;
  is_tc_view?: boolean;
  is_tl_view?: boolean;
  is_manager_view?: boolean;
  is_manager_tc_view?: boolean;
  is_senior_manager_view?: boolean;
  is_senior_manager_manager_view?: boolean;
  is_senior_manager_tc_view?: boolean;
  is_super_admin_view?: boolean;
  daily_target_configured?: boolean;
  today?: any;
  summary?: any;
  team_leader?: any;
  team_leader_summary?: any;
  tc_summary?: any;
  reporting_manager?: any;
  reporting_branch_head?: any;
  senior_managers?: any[];
  senior_manager_summary?: any;
  managers?: any[];
  manager_summary?: any;
  team_leaders?: any[];
  telecallers?: any[];
  organization_team?: any[];
  team: EmployeeTeamMember[];
}

export interface EmployeeProductLink {
  product_id: string;
  bank_id?: string;
  product_name: string;
  category?: string;
  image_url?: string;
  logo?: string;
  description?: string;
  bank_name?: string;
  bank_logo?: string;
  base_incentive?: number;
  employee_incentive?: number;
  referral_url: string;
  link_status?: string;
  is_bank_assigned?: boolean;
}

export const fetchEmployeeProfile = async (): Promise<EmployeeProfileData | null> => {
  try {
    const res = await apiClient.get('/employee/profile');
    if (res.data?.success && res.data?.data) {
      return res.data.data;
    }
    return null;
  } catch (err) {
    console.error('Failed to fetch employee profile data:', err);
    return null;
  }
};

export const fetchEmployeeIncentives = async (): Promise<EmployeeIncentivesResponse | null> => {
  try {
    const res = await apiClient.get('/employee/incentives');
    if (res.data?.success) {
      return res.data;
    }
    return null;
  } catch (err) {
    console.error('Failed to fetch employee incentives:', err);
    return null;
  }
};

export const fetchEmployeeApplications = async (): Promise<EmployeeApplicationItem[]> => {
  try {
    const res = await apiClient.get('/employee/applications');
    if (res.data?.success && Array.isArray(res.data?.data)) {
      return res.data.data;
    }
    return [];
  } catch (err) {
    console.error('Failed to fetch employee applications:', err);
    return [];
  }
};

export const fetchEmployeeTeam = async (params?: EmployeeTeamParams): Promise<EmployeeTeamResponse | null> => {
  try {
    const res = await apiClient.get('/employee/team', { params: params || {} });
    if (res.data?.success) {
      return res.data;
    }
    return null;
  } catch (err) {
    console.error('Failed to fetch employee team data:', err);
    return null;
  }
};

// ── Checkpoint Tasks & Daily Target Commitments (fbb4315f, ad151767) ──────
const dayStatusRefreshListeners = new Set<() => void>();
export const subscribeDayStatusRefresh = (cb: () => void) => {
  dayStatusRefreshListeners.add(cb);
  return () => {
    dayStatusRefreshListeners.delete(cb);
  };
};
export const triggerDayStatusRefresh = () => {
  dayStatusRefreshListeners.forEach((cb) => {
    try { cb(); } catch (_) {}
  });
};

export interface CheckpointLockPayload {
  locked: boolean;
  checkpoint?: '12PM' | '4PM' | '6PM' | string;
  label?: string;
  graceEndsAt?: string;
  message?: string;
}

export interface EmployeeDayStatusResponse {
  success?: boolean;
  state: 'NOT_CHECKED_IN' | 'NEEDS_COMMITMENTS' | 'UNLOCKED' | 'CHECKED_OUT' | string;
  checkpointLock?: CheckpointLockPayload | null;
  checkInTime?: string;
  [key: string]: any;
}

export const getEmployeeDayStatus = async (): Promise<EmployeeDayStatusResponse> => {
  try {
    const res = await apiClient.get('/employee/day-status');
    return res.data?.data ? { ...res.data, ...res.data.data } : res.data;
  } catch (err: any) {
    if (err.response?.status === 403 && err.response?.data?.code === 'DAY_LOCKED') {
      return {
        state: err.response.data.state || 'NOT_CHECKED_IN',
        checkpointLock: err.response.data.checkpointLock || null,
        ...err.response.data,
      };
    }
    throw err.response?.data || err;
  }
};

export const getEmployeeBanks = async (): Promise<any[]> => {
  const res = await apiClient.get('/banks?limit=1000');
  const d = res.data?.data;
  return Array.isArray(d) ? d : (d?.rows || []);
};

export const getEmployeeTodayTasks = async () => {
  const res = await apiClient.get('/employee/tasks/today');
  return res.data;
};

export const saveDailyTaskCommitments = async (tasks: Array<{
  designation?: string;
  task_category: string;
  bank_name?: string;
  task_description?: string;
  committed_count: number;
}>) => {
  const res = await apiClient.post('/employee/tasks/commitments', { tasks });
  return res.data;
};

export const saveTaskProgress = async (
  checkpoint: string,
  updates: Array<{
    commitment_id: string;
    completed_count: number;
    bank_name: string;
    process_type: string;
    process_detail?: string;
  }>
) => {
  const res = await apiClient.post('/employee/tasks/progress', { checkpoint, updates });
  return res.data;
};

export const submitEmployeeCommitments = async () => {
  const res = await apiClient.post('/employee/tasks/submit');
  return res.data;
};

export const fetchEmployeeCreditCards = async (): Promise<EmployeeProductLink[]> => {
  try {
    const res = await apiClient.get('/employee/credit-cards');
    if (res.data?.success && Array.isArray(res.data?.data)) {
      return res.data.data;
    }
    return [];
  } catch (err) {
    console.error('Failed to fetch employee credit cards / referral links:', err);
    return [];
  }
};

/**
 * Fetch employee verification status and onboarding checklist
 */
export interface VerificationStatus {
  overall_status: string;
  missing_items: Array<{
    type: string;
    status: string;
    description?: string;
  }>;
  video_status?: string;
  branch_code?: string;
  joining_terms_accepted?: boolean;
  joining_terms_branch?: string;
  joining_terms_checked_items?: string[];
}

export const fetchEmployeeVerificationStatus = async (): Promise<VerificationStatus | null> => {
  try {
    const res = await apiClient.get('/employee/verification-status');
    if (res.data?.success && res.data?.data) {
      return res.data.data;
    }
    return null;
  } catch (err) {
    console.error('Failed to fetch employee verification status:', err);
    return null;
  }
};

/**
 * Fetch employee onboarding status checklist
 */
export interface OnboardingChecklist {
  employee_id: string;
  joining_form_completed: boolean;
  terms_completed: boolean;
  kyc_submitted: boolean;
  kyc_verified: boolean;
  documents_completed: boolean;
  hr_verified: boolean;
  links_assigned: boolean;
  activated: boolean;
  overall_progress: number;
  current_stage: string | null;
}

export const fetchEmployeeOnboardingStatus = async (): Promise<OnboardingChecklist | null> => {
  try {
    const res = await apiClient.get('/employee/onboarding-status');
    if (res.data?.success && res.data?.data) {
      return res.data.data;
    }
    return null;
  } catch (err) {
    console.error('Failed to fetch employee onboarding status:', err);
    return null;
  }
};

export const fetchDailySalesReports = async () => {
  try {
    const res = await apiClient.get('/employee/sales-reports');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch sales reports' };
  }
};

export const submitDailySalesReport = async (reportData: {
  report_date: string;
  total_cards: number;
  remark?: string;
  photo_url?: string;
  banks?: Array<{ bank_id: string; bank_name?: string; cards_sold: number }>;
}) => {
  try {
    const res = await apiClient.post('/employee/sales-reports', reportData);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to submit sales report' };
  }
};

export const submitJoiningDetails = async (formData: any) => {
  try {
    const res = await apiClient.post('/employee/joining-form', formData);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to submit joining details' };
  }
};

export const submitEmployeeKYC = async (formData: any) => {
  try {
    const res = await apiClient.post('/employee/kyc', formData);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to submit employee KYC' };
  }
};

/**
 * Map the onboarding screen's camelCase form state to the
 * snake_case payload expected by POST /employee/joining-form.
 */
const mapJoiningFormPayload = (data: any) => ({
  full_name: data.fullName,
  date_of_birth: data.dateOfBirth || null,
  gender: data.gender || null,
  current_address: data.address || null,
  emergency_contact_name: data.emergencyRelation || null,
  emergency_contact_number: data.emergencyContact || null,
  highest_qualification: data.education || null,
  previous_company: data.workExperience || null,
  pan_number: data.panNumber || null,
  aadhaar_number: data.aadhaarNumber || null,
  declaration_accepted: true,
});

/**
 * Submit data for a single onboarding step.
 * Each step maps to its own dedicated backend endpoint.
 */
export const submitOnboardingStep = async (stepData: {
  step: string;
  data: any;
}) => {
  try {
    switch (stepData.step) {
      case 'JOINING_FORM': {
        const res = await apiClient.post('/employee/joining-form', mapJoiningFormPayload(stepData.data));
        return res.data;
      }
      case 'TERMS': {
        const checkedItems = stepData.data?.joiningTermsCheckedItems;
        if (Array.isArray(checkedItems) && checkedItems.length > 0) {
          await apiClient.post('/employee/joining-terms-acceptance', {
            checked_items: checkedItems,
          });
        }
        const res = await apiClient.post('/employee/terms-acceptance', {
          terms_version: '1.0',
          accepted: true,
        });
        return res.data;
      }
      case 'KYC': {
        const formData = new FormData();
        if (stepData.data.panNumber) formData.append('pan_number', stepData.data.panNumber);
        if (stepData.data.aadhaarNumber) formData.append('aadhaar_number', stepData.data.aadhaarNumber);
        if (stepData.data.bankAccountHolderName) formData.append('bank_account_holder_name', stepData.data.bankAccountHolderName);
        if (stepData.data.bankAccountNumber) formData.append('bank_account_number', stepData.data.bankAccountNumber);
        if (stepData.data.ifscCode) formData.append('ifsc_code', stepData.data.ifscCode);
        if (stepData.data.bankDocumentUri) {
          formData.append('bank_document', {
            uri: stepData.data.bankDocumentUri,
            name: stepData.data.bankDocumentName || 'bank_proof.jpg',
            type: stepData.data.bankDocumentType || 'image/jpeg',
          } as any);
        }
        if (stepData.data.panDocumentUri) {
          formData.append('pan_document', {
            uri: stepData.data.panDocumentUri,
            name: stepData.data.panDocumentName || 'pan_card.jpg',
            type: stepData.data.panDocumentType || 'image/jpeg',
          } as any);
        }
        if (stepData.data.aadhaarDocumentUri) {
          formData.append('aadhaar_document', {
            uri: stepData.data.aadhaarDocumentUri,
            name: stepData.data.aadhaarDocumentName || 'aadhaar_card.jpg',
            type: stepData.data.aadhaarDocumentType || 'image/jpeg',
          } as any);
        }
        const res = await apiClient.post('/employee/kyc', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        return res.data;
      }
      default:
        throw new Error(`No onboarding submission endpoint for step "${stepData.step}"`);
    }
  } catch (err: any) {
    throw err.response?.data || { success: false, message: err.message || 'Failed to submit onboarding step' };
  }
};

export const submitJoiningTermsAcceptance = async (checkedItems: string[]) => {
  try {
    const res = await apiClient.post('/employee/joining-terms-acceptance', {
      checked_items: checkedItems,
    });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to submit joining terms' };
  }
};

/**
 * Accept terms and conditions
 */
export const acceptTermsAndConditions = async () => {
  try {
    const res = await apiClient.post('/employee/terms-acceptance');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to accept terms' };
  }
};

/**
 * Employee Settings & Preferences
 */
export interface EmployeeSettings {
  push_notifications_enabled: boolean;
  email_alerts_enabled: boolean;
  sms_alerts_enabled: boolean;
  sound_enabled: boolean;
}

export const fetchEmployeeSettings = async (): Promise<EmployeeSettings | null> => {
  try {
    const res = await apiClient.get('/employee/settings');
    if (res.data?.success && res.data?.data) {
      return res.data.data;
    }
    return null;
  } catch (err) {
    console.error('Failed to fetch employee settings:', err);
    return null;
  }
};

export const updateEmployeeSettings = async (settings: Partial<EmployeeSettings>) => {
  try {
    const res = await apiClient.put('/employee/settings', settings);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update settings' };
  }
};

export const requestAccountDeletion = async (reason?: string) => {
  try {
    const res = await apiClient.post('/employee/request-deletion', { reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to request account deletion' };
  }
};

// ── Employee referrals (candidate tracking) — mirrors website EmployeeReferralManagement ──
export interface EmployeeReferralItem {
  id: string;
  candidate_name: string;
  mobile_number?: string;
  relationship?: string;
  referral_code?: string;
  referring_employee_name?: string;
  preferred_hr_id?: string | null;
  preferred_hr_name?: string | null;
  link_status?: string;
  recruitment_status?: string;
  bonus_status?: string;
  bonus_credited_at?: string | null;
  created_at?: string;
}

export interface EmployeeReferralSummary {
  total?: number;
  verified?: number;
  inPipeline?: number;
  bonusEligible?: number;
  bonusCredited?: number;
}

export interface EmployeeReferralMeta {
  referralCode?: string;
  hrOptions?: { id: string; full_name: string }[];
}

export const fetchEmployeeReferrals = async (search?: string) => {
  try {
    const res = await apiClient.get('/employee-referrals', {
      params: search ? { search } : {},
    });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to load referrals' };
  }
};

export const fetchEmployeeReferralMeta = async () => {
  try {
    const res = await apiClient.get('/employee-referrals/meta');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to load referral details' };
  }
};

export const createEmployeeReferral = async (payload: {
  candidate_name: string;
  mobile_number: string;
  relationship?: string;
  preferred_hr_id?: string;
}) => {
  try {
    const res = await apiClient.post('/employee-referrals', payload);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to save referral' };
  }
};

export const assignEmployeeReferralToHr = async (referralId: string, preferred_hr_id: string) => {
  try {
    const res = await apiClient.post(`/employee-referrals/${referralId}/assign`, { preferred_hr_id });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to assign referral to HR' };
  }
};

export const markReferralBonusCredited = async (referralId: string) => {
  try {
    const res = await apiClient.post(`/employee-referrals/${referralId}/bonus-credit`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to mark referral bonus credited' };
  }
};
