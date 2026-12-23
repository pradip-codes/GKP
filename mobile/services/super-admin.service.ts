import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import apiClient from './api';

// ============================================================================
// TYPES
// ============================================================================

export interface SuperAdminMetrics {
  totalPartners: number;
  pendingKYC: number;
  totalApplications: number;
  pendingPayouts: number;
  totalLeads: number;
  approvedApplications: number;
  rejectedApplications: number;
  totalRevenue: number;
}

export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: string;
  designation: string;
  status: string;
  bank_ids: string[];
  created_at: string;
}

export interface BusinessStats {
  dailyApplications: number;
  weeklyApplications: number;
  monthlyApplications: number;
  dailyRevenue: number;
  weeklyRevenue: number;
  monthlyRevenue: number;
  activePartners: number;
  pendingKYC: number;
}

// ============================================================================
// SUPER ADMIN ENDPOINTS
// ============================================================================

/**
 * Fetch Super Admin Dashboard Metrics
 */
export const fetchSuperAdminDashboard = async (): Promise<SuperAdminMetrics> => {
  try {
    const res = await apiClient.get('/superadmin/reports/dashboard-stats');
    return res.data?.data || res.data;
  } catch (err: any) {
    try {
      const fallback = await apiClient.get('/superadmin/admins');
      return {
        totalPartners: 0,
        pendingKYC: 0,
        totalApplications: 0,
        pendingPayouts: 0,
        totalLeads: 0,
        approvedApplications: 0,
        rejectedApplications: 0,
        totalRevenue: 0,
      };
    } catch {
      throw err.response?.data || { success: false, message: 'Failed to fetch dashboard metrics' };
    }
  }
};

/**
 * Fetch Business Statistics
 */
export const fetchBusinessStats = async (): Promise<BusinessStats> => {
  try {
    const res = await apiClient.get('/superadmin/referral-analytics');
    return res.data?.data || res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch business stats' };
  }
};

/**
 * Fetch All Admin Users
 */
export const fetchAdminUsers = async (params: { page?: number; limit?: number; search?: string } = {}): Promise<{ admins: AdminUser[]; total: number }> => {
  try {
    const res = await apiClient.get('/superadmin/admins', { params });
    const payload = res.data?.data ?? res.data;
    const list = Array.isArray(payload) ? payload : (payload?.admins || payload?.data || []);
    return { admins: Array.isArray(list) ? list : [], total: payload?.total ?? (Array.isArray(list) ? list.length : 0) };
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch admin users' };
  }
};

/**
 * Create New Admin User
 */
export const createAdminUser = async (adminData: {
  fullName: string;
  email: string;
  mobile: string;
  role: string;
  designation: string;
  password: string;
  bank_ids?: string[];
}): Promise<AdminUser> => {
  try {
    const res = await apiClient.post('/superadmin/create-admin', adminData);
    return res.data?.data || res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create admin user' };
  }
};

/**
 * Update Admin User
 */
export const updateAdminUser = async (adminId: string, adminData: {
  fullName?: string;
  email?: string;
  mobile?: string;
  designation?: string;
  status?: string;
  bank_ids?: string[];
  password?: string;
}): Promise<AdminUser> => {
  try {
    const res = await apiClient.put(`/superadmin/admins/${adminId}`, adminData);
    return res.data?.data || res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update admin user' };
  }
};

/**
 * Delete Admin User
 */
export const deleteAdminUser = async (adminId: string): Promise<{ success: boolean }> => {
  try {
    const res = await apiClient.delete(`/superadmin/admins/${adminId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete admin user' };
  }
};

/**
 * Fetch Partner KYC Applications (Pending Approval)
 */
export const fetchPendingKYCApplications = async (params: { page?: number; limit?: number } = {}): Promise<{ applications: any[]; total: number }> => {
  try {
    const res = await apiClient.get('/kyc/applications/pending', { params });
    return res.data?.data || res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch pending KYC applications' };
  }
};

/**
 * Approve Partner KYC
 */
export const approvePartnerKYC = async (partnerId: string): Promise<{ success: boolean }> => {
  try {
    const res = await apiClient.post(`/superadmin/kyc/approve`, { partnerId });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to approve partner KYC' };
  }
};

/**
 * Reject Partner KYC
 */
export const rejectPartnerKYC = async (partnerId: string, reason: string): Promise<{ success: boolean }> => {
  try {
    const res = await apiClient.post(`/superadmin/kyc/reject`, { partnerId, reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reject partner KYC' };
  }
};

/**
 * Verify a single KYC document (approve/reject) — mirrors website ManagePartners
 */
export const verifyKycDocument = async (partnerId: string, docType: string, status: 'approved' | 'rejected', rejectionReason?: string): Promise<{ success: boolean }> => {
  try {
    const res = await apiClient.post(`/superadmin/kyc/verify-document`, { partnerId, docType, status, rejectionReason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to verify document' };
  }
};

/**
 * Request KYC corrections — mark specific docs rejected, rest approved
 */
export const requestKycChanges = async (partnerId: string, rejection_reason: string, rejected_documents: string[]): Promise<{ success: boolean }> => {
  try {
    const res = await apiClient.post(`/superadmin/kyc/request-changes`, { partnerId, rejection_reason, rejected_documents });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to request KYC changes' };
  }
};

/**
 * Manual wallet credit/debit — mirrors website ManageWallet manual adjustment
 */
export const manualWalletAdjust = async (partner_id: string, amount: number, txn_type: 'credit' | 'debit', description?: string): Promise<{ success: boolean }> => {
  try {
    const endpoint = txn_type === 'credit' ? '/superadmin/wallet/manual-credit' : '/superadmin/wallet/manual-debit';
    const res = await apiClient.post(endpoint, { partner_id, amount, description });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to adjust wallet' };
  }
};

/**
 * RazorpayX live balance — mirrors website wallet overview card
 */
export const fetchRazorpayBalance = async (): Promise<any> => {
  try {
    const res = await apiClient.get('/wallet/admin/razorpay/balance');
    return res.data?.data ?? res.data;
  } catch {
    return null;
  }
};

/**
 * Fetch Commission Reports
 */
export const fetchCommissionReports = async (params: { startDate?: string; endDate?: string; partnerId?: string } = {}): Promise<any> => {
  try {
    const res = await apiClient.get('/superadmin/partners-commission-overview', { params });
    return res.data?.data || res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch commission reports' };
  }
};

/**
 * Fetch Employees and Candidates Directory
 */
export const fetchEmployeesList = async (params: { search?: string; designation?: string; status?: string; activation_status?: string; action_required?: string; department?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/employees', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch employees list' };
  }
};

export const fetchEmployeeStats = async () => {
  try {
    const res = await apiClient.get('/employees/stats');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch employee stats' };
  }
};

export const activateEmployee = async (employeeId: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/activate`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to activate employee' };
  }
};

export const fetchCandidatesList = async (params: { search?: string; status?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/hr/candidates', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch candidates' };
  }
};

export const convertCandidateToEmployee = async (candidateId: string, payload: any) => {
  try {
    const res = await apiClient.post(`/hr/candidates/${candidateId}/select`, payload);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to convert candidate' };
  }
};

export const rejectCandidate = async (candidateId: string, reason: string) => {
  try {
    const res = await apiClient.post(`/hr/candidates/${candidateId}/reject`, { rejection_reason: reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reject candidate' };
  }
};

export const assignEmployeeHierarchy = async (employeeId: string, data: { hierarchy_level: string; branch_head_id?: string | null; senior_manager_id?: string | null; manager_id?: string | null; team_leader_id?: string | null }) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/hierarchy`, data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to assign hierarchy' };
  }
};

export const unassignEmployeeHierarchy = async (employeeId: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/unassign-hierarchy`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to unassign hierarchy' };
  }
};

/**
 * Fetch Partners List
 */
export const fetchPartnersList = async (params: { search?: string; status?: string; kyc_status?: string; kyc_filter?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/admin/partners', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch partners' };
  }
};

export const updatePartnerStatus = async (partnerId: string, status: string, reason?: string) => {
  try {
    const res = await apiClient.post('/superadmin/update-partner-status', { partnerId, status, reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update partner status' };
  }
};

/**
 * Super Admin Wallet & Settlement Endpoints
 */
export const fetchSuperAdminWalletOverview = async () => {
  try {
    const res = await apiClient.get('/superadmin/wallet/overview');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch wallet overview' };
  }
};

export const fetchWithdrawalRequests = async (params: { status?: string; page?: number; limit?: number; search?: string } = {}) => {
  try {
    const res = await apiClient.get('/superadmin/wallet/withdrawals', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch withdrawal requests' };
  }
};

export const approveWithdrawalRequest = async (withdrawalId: string, notes?: string) => {
  try {
    const res = await apiClient.post('/superadmin/wallet/approve', { id: withdrawalId, admin_note: notes });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to approve withdrawal' };
  }
};

export const rejectWithdrawalRequest = async (withdrawalId: string, reason: string) => {
  try {
    const res = await apiClient.post('/superadmin/wallet/reject', { id: withdrawalId, rejection_reason: reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reject withdrawal' };
  }
};

/**
 * Announcements & Broadcasts
 */
export const fetchAnnouncements = async (params: { status?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/superadmin/announcements', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch announcements' };
  }
};

export const createAnnouncement = async (data: { title: string; message: string; target_audience?: string; priority?: string }) => {
  try {
    const res = await apiClient.post('/superadmin/announcement', data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create announcement' };
  }
};

export const deleteAnnouncement = async (id: string) => {
  try {
    const res = await apiClient.delete(`/superadmin/announcement/${id}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete announcement' };
  }
};

/**
 * Audit Logs
 */
export const fetchAuditLogs = async (
  params: {
    search?: string;
    admin_user?: string;
    action?: string;
    start_date?: string;
    end_date?: string;
    page?: number;
    limit?: number;
  } = {}
) => {
  try {
    const res = await apiClient.get('/superadmin/audit-logs', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch audit logs' };
  }
};

/**
 * Contests
 */
export const fetchContestsList = async () => {
  try {
    const res = await apiClient.get('/contests');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch contests' };
  }
};

export const createContest = async (data: any) => {
  try {
    const res = await apiClient.post('/contests', data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create contest' };
  }
};

/**
 * Super Admin Leads & CRM
 */
export const fetchSuperAdminLeads = async (params: { search?: string; status?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/leads', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch leads' };
  }
};

export const fetchDirectLeads = async (params: { search?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/leads/direct', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch direct leads' };
  }
};

export const updateLeadStatus = async (leadId: string, status: string, notes?: string) => {
  try {
    const res = await apiClient.put(`/leads/${leadId}/status`, { status, notes });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update lead status' };
  }
};

/**
 * Super Admin Applications
 */
export const fetchSuperAdminApplications = async (params: { search?: string; status?: string; bank_id?: string; date_range?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/applications', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch applications' };
  }
};

export const approveApplication = async (applicationId: string, remarks?: string) => {
  try {
    const res = await apiClient.post('/superadmin/application/approve', { applicationId, remarks });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to approve application' };
  }
};

export const rejectApplication = async (applicationId: string, reason: string) => {
  try {
    const res = await apiClient.post('/superadmin/application/reject', { applicationId, reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reject application' };
  }
};

export const reassignApplication = async (applicationId: string, targetUserId: string) => {
  try {
    const res = await apiClient.post('/superadmin/application/reassign', { applicationId, targetUserId });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reassign application' };
  }
};

/**
 * Commission Rules
 */
export const fetchCommissionRules = async () => {
  try {
    const res = await apiClient.get('/superadmin/commission-rules');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch commission rules' };
  }
};

export const updateCommissionRule = async (ruleId: string, payload: any) => {
  try {
    const res = await apiClient.put(`/superadmin/commission-rules/${ruleId}`, payload);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update commission rule' };
  }
};

export const deleteCommissionRule = async (ruleId: string) => {
  try {
    const res = await apiClient.delete(`/superadmin/commission-rules/${ruleId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete commission rule' };
  }
};

export const createCommissionRule = async (payload: any) => {
  try {
    const res = await apiClient.post('/superadmin/commission-rules', payload);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create commission rule' };
  }
};

/**
 * Bank Partner Master
 */
export const fetchBanksList = async () => {
  try {
    const res = await apiClient.get('/banks');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch banks' };
  }
};

export const createBank = async (data: { name: string; short_code: string; is_active?: boolean; display_order?: number }) => {
  try {
    const res = await apiClient.post('/banks', data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create bank' };
  }
};

export const updateBank = async (bankId: string, data: { name?: string; short_code?: string; is_active?: boolean; display_order?: number }) => {
  try {
    const res = await apiClient.put(`/banks/${bankId}`, data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update bank' };
  }
};

export const deleteBank = async (bankId: string) => {
  try {
    const res = await apiClient.delete(`/banks/${bankId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete bank' };
  }
};

export const assignBankOperationHead = async (bankId: string, operationHeadId: string) => {
  try {
    const res = await apiClient.put('/superadmin/assign-bank-operation-head', { bankId, operationHeadId });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to assign bank operation head' };
  }
};

/**
 * Working Hours & Holiday Settings
 */
export const fetchWorkingHoursConfig = async () => {
  try {
    const res = await apiClient.get('/superadmin/working-hours');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch working hours' };
  }
};

export const updateWorkingHoursConfig = async (config: any) => {
  try {
    const res = await apiClient.put('/superadmin/working-hours', config);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update working hours' };
  }
};

export const fetchHolidaysList = async () => {
  try {
    const res = await apiClient.get('/superadmin/working-hours/holidays');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch holidays' };
  }
};

export const createHolidayItem = async (data: { name: string; date: string; description?: string }) => {
  try {
    const res = await apiClient.post('/superadmin/working-hours/holiday', data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create holiday' };
  }
};

export const deleteHolidayItem = async (holidayId: string) => {
  try {
    const res = await apiClient.delete(`/superadmin/working-hours/holiday/${holidayId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete holiday' };
  }
};

/**
 * Support Tickets
 */
export const fetchSupportTicketsList = async (params: { status?: string; page?: number; limit?: number } = {}) => {
  try {
    const res = await apiClient.get('/support/tickets', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch support tickets' };
  }
};

export const updateTicketStatus = async (ticketId: string, status: string) => {
  try {
    const res = await apiClient.patch(`/support/tickets/${ticketId}/status`, { status });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update ticket status' };
  }
};

/**
 * Employee 360 Details
 */
export const fetchEmployeeDetails = async (employeeId: string) => {
  try {
    const res = await apiClient.get(`/employees/${employeeId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch employee details' };
  }
};

export const updateEmployeeInfo = async (employeeId: string, data: { full_name?: string; mobile_number?: string; email_id?: string; designation?: string; department?: string }) => {
  try {
    const res = await apiClient.put(`/employees/${employeeId}`, data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update employee information' };
  }
};

/**
 * Document Verification
 */
export const approveDocument = async (employeeId: string, documentType: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/documents/${documentType}/approve`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to approve document' };
  }
};

export const rejectDocument = async (employeeId: string, documentType: string, reason: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/documents/${documentType}/reject`, { reason });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reject document' };
  }
};

export const deleteEmployeeDocument = async (employeeId: string, documentType: string) => {
  try {
    const res = await apiClient.delete(`/employees/${employeeId}/documents/${encodeURIComponent(documentType)}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete document' };
  }
};

export const createEmployee = async (data: any) => {
  try {
    const res = await apiClient.post('/employees/create', data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create employee' };
  }
};

export const bulkAssignHierarchy = async (assignments: any[]) => {
  try {
    const res = await apiClient.post('/employees/bulk-hierarchy', { assignments });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to assign hierarchy' };
  }
};

/**
 * Employee Attendance
 */
export const fetchEmployeeAttendance = async (employeeId: string, month: number, year: number) => {
  try {
    const res = await apiClient.get(`/attendance/admin/employee/${employeeId}`, { params: { month, year } });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch employee attendance' };
  }
};

/**
 * KYC Verification
 */
export const verifyEmployeeKYC = async (employeeId: string, status: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/kyc-verify`, { status });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to verify KYC' };
  }
};

export const updateEmployeeIdentityDetails = async (employeeId: string, data: {
  aadhaar_number?: string;
  pan_number?: string;
  bank_account?: string;
  ifsc_code?: string;
  review_notes?: string;
}) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/kyc-verify`, data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update identity details' };
  }
};

/**
 * Employee Actions
 */
export const sendReminder = async (employeeId: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/reminder`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to send reminder' };
  }
};

export const sendKYCReverificationLink = async (employeeId: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/kyc-link`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to send KYC link' };
  }
};

export const resetLoginCredentials = async (employeeId: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/reset-credentials`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reset credentials' };
  }
};

export const toggleEmployeeStatus = async (employeeId: string) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/toggle-status`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to toggle status' };
  }
};

/** Generates the appointment letter PDF on the server, saves it to the phone and opens the share sheet. */
export const generateAppointmentLetter = async (employeeId: string) => {
  const res = await apiClient.post(`/hr/employees/${employeeId}/generate-appointment-letter`, {}, { timeout: 90000 });
  const { file_name, pdf_base64 } = res.data?.data || {};
  if (!pdf_base64) throw new Error('The server did not return the letter.');
  const name = String(file_name || 'Appointment_Letter.pdf').replace(/[^\w.\-]+/g, '_');
  const uri = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(uri, String(pdf_base64).replace(/^data:[^,]*,/, ''), { encoding: FileSystem.EncodingType.Base64 });
  if (!(await Sharing.isAvailableAsync())) throw new Error('The letter was generated, but this phone cannot share files.');
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Appointment letter' });
};

export const downloadProfileSummary = async (employeeId: string) => {
  try {
    const res = await apiClient.get(`/employees/${employeeId}/profile-summary`, { responseType: 'blob' });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to download profile summary' };
  }
};

/**
 * Department & Bank Access
 */
export const fetchEmployeeDepartments = async (employeeId: string) => {
  try {
    const res = await apiClient.get(`/employees/${employeeId}/departments`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch employee departments' };
  }
};

export const saveEmployeeDepartments = async (employeeId: string, bankIds: string[]) => {
  try {
    const res = await apiClient.post(`/employees/${employeeId}/departments`, { bank_ids: bankIds });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to save employee departments' };
  }
};

/**
 * Bonus Rules
 */
export const fetchBonusRules = async () => {
  try {
    const res = await apiClient.get('/employees/bonus-rules/all');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch bonus rules' };
  }
};

export const createBonusRule = async (data: {
  employee_id: string;
  bank_id: string;
  start_date: string;
  end_date: string;
  target_count: string | number;
  bonus_per_card: string | number;
}) => {
  try {
    const res = await apiClient.post('/employees/bonus-rules', data);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to create bonus rule' };
  }
};

export const deleteBonusRule = async (ruleId: string) => {
  try {
    const res = await apiClient.delete(`/employees/bonus-rules/${ruleId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete bonus rule' };
  }
};

/**
 * Delete Employee Account
 */
export const deleteEmployee = async (employeeId: string) => {
  try {
    const res = await apiClient.delete(`/employees/${employeeId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete employee' };
  }
};

/**
 * Delete Partner Account
 */
export const deletePartner = async (partnerId: string, mode: 'temporary' | 'permanent' = 'temporary') => {
  try {
    const res = await apiClient.delete(`/superadmin/users/${partnerId}?mode=${mode}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to delete partner' };
  }
};

/**
 * Restore Deleted Account
 */
export const restoreAccount = async (accountId: string) => {
  try {
    const res = await apiClient.post(`/superadmin/users/${accountId}/restore`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to restore account' };
  }
};

/**
 * Global System Settings (admin_privacy_mode, maintenance_mode, etc.)
 */
export const fetchSystemSettings = async (): Promise<Record<string, string>> => {
  try {
    const res = await apiClient.get('/settings');
    return res.data?.data || {};
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch system settings' };
  }
};

export const updateSystemSetting = async (key: string, value: string) => {
  try {
    const res = await apiClient.put('/settings', { key, value });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update system setting' };
  }
};

