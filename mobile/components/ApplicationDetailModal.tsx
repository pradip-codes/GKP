import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Share,
  Linking,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { KeyboardModal as Modal } from './KeyboardSpace';
import { Icon } from './Icon';
import { spacing } from '../theme/spacing';
import apiClient from '../services/api';
import { maskMobile, maskPAN } from '../services/operations.service';
import { useAuth } from '../contexts/AuthContext';
import { isLockedEmployeeStageLabel } from '../utils/subAdminUtils';
import { HDFC_DECLINE_CODES, HDFC_SPECIAL_DECLINE_OPTIONS, getHdfcCuringDesignation } from '../utils/hdfcDeclineCodes';
import { HDFC_DUMP_FIELDS, resolveDumpValues, formatDumpDateTime } from '../utils/hdfcDump';
import { SBI_DUMP_FIELDS, isSbiBankApplication, resolveSbiDumpValues, formatBankDumpValue } from '../utils/sbiDump';
import { AXIS_DUMP_FIELDS, isAxisBankApplication, resolveAxisDumpValues } from '../utils/axisDump';
import { useTheme } from '../contexts/ThemeContext';

export type DetailModalTab = 'overview' | 'timeline' | 'documents' | 'remark' | 'notes';

interface Props {
  visible: boolean;
  app: any;
  detail: any;
  timeline: any[];
  docs: any[];
  loading: boolean;
  initialTab?: DetailModalTab;
  themeColor: string;
  isEmployeeRole: boolean;
  isDark: boolean;
  onClose: () => void;
  onShare: (app: any) => void;
  onRefresh?: () => void;
}

const HDFC_BANK_ID = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';

const PROCESS_STAGES: Record<string, { id: string; label: string }[]> = {
  lead_punching: [
    { id: 'pending', label: 'Application Created' },
    { id: 'details_submitted', label: 'Details Submitted' },
    { id: 'operational_verified', label: 'Operational Verified' },
    { id: 'approved', label: 'Approved' },
    { id: 'commission_released', label: 'Commission Released' },
    { id: 'commission_received', label: 'Commission Received' },
  ],
  linked_share: [
    { id: 'pending', label: 'Application Created' },
    { id: 'details_submitted', label: 'Details Submitted' },
    { id: 'operational_verified', label: 'Operational Verified' },
    { id: 'approved', label: 'Approved' },
    { id: 'commission_released', label: 'Commission Released' },
    { id: 'commission_received', label: 'Commission Received' },
  ],
  direct_bank: [
    { id: 'pending', label: 'Application Created' },
    { id: 'details_submitted', label: 'Details Submitted' },
    { id: 'operational_verified', label: 'Operational Verified' },
    { id: 'approved', label: 'Approved' },
    { id: 'commission_released', label: 'Commission Released' },
    { id: 'commission_received', label: 'Commission Received' },
  ],
  physical_process: [
    { id: 'pending', label: 'Application Created' },
    { id: 'details_submitted', label: 'Details Submitted' },
    { id: 'operational_verified', label: 'Operational Verified' },
    { id: 'approved', label: 'Approved' },
    { id: 'commission_released', label: 'Commission Released' },
    { id: 'commission_received', label: 'Commission Received' },
  ],
};

const statusBadge = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'commission_received') return { label: 'Commission Received', color: '#059669' };
  if (s === 'commission_released') return { label: 'Commission Released', color: '#06B6D4' };
  if (s === 'approved' || s === 'disbursed') return { label: 'Approved', color: '#10B981' };
  if (s === 'operational_verified') return { label: 'Operational Verified', color: '#8B5CF6' };
  if (s === 'details_submitted' || s === 'submitted' || s === 'under_review') return { label: 'Details Submitted', color: '#10B981' };
  if (s === 'rejected' || s === 'cancelled' || s === 'declined') return { label: 'Rejected', color: '#EF4444' };
  return { label: 'Pending', color: '#6366F1' };
};

const processBadge = (processBy: any, processType: any) => {
  const p = String(processBy || processType || '').toLowerCase();
  if (p.includes('physical')) return { label: 'Physical Process', color: '#D97706' };
  if (p.includes('cobrowsing') || p.includes('co_browsing') || p.includes('co-browsing') || p.includes('assist')) {
    return { label: 'Card Assist (Co-Browsing)', color: '#EC4899' };
  }
  if (p.includes('share') || p.includes('linked_share') || p.includes('customer_self')) {
    return { label: 'Linked share', color: '#14B8A6' };
  }
  if (p.includes('direct') || p.includes('bank') || p.includes('partner_self')) {
    return { label: 'Direct Bank Process', color: '#10B981' };
  }
  return { label: 'Lead punching', color: '#8B5CF6' };
};

const pickRemark = (val: any): string => {
  const clean = String(val ?? '').trim();
  return clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A' ? clean : '';
};

const inrOrNA = (val: any): string => {
  if (val === null || val === undefined || val === '' || Number.isNaN(Number(val))) return 'N/A';
  return `₹${Number(val).toLocaleString('en-IN')}`;
};

export function ApplicationDetailModal({
  visible,
  app,
  detail,
  timeline,
  docs,
  loading,
  initialTab = 'overview',
  themeColor,
  isEmployeeRole,
  isDark,
  onClose,
  onShare,
  onRefresh,
}: Props) {
  const { user } = useAuth();
  const { colors: C } = useTheme();
  const { width, height } = useWindowDimensions();
  const isTablet = width >= 768;

  const [tab, setTab] = useState<DetailModalTab>(initialTab);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [savingRemark, setSavingRemark] = useState(false);
  const [declineCodePickerOpen, setDeclineCodePickerOpen] = useState(false);
  const [declineCodeSearch, setDeclineCodeSearch] = useState('');
  const [remarkForm, setRemarkForm] = useState({
    bank_ref_number: '',
    appcode_status: '',
    soft_approval_status: '',
    iqa_stage: '',
    ipa_stage: '',
    kyc_stage: '',
    vkyc_stage: '',
    vkyc_url: '',
    dispatch_status: '',
    card_approval_stage: '',
    digital_card_issued: '',
    final_status: '',
    user_remark: '',
    bank_remark: '',
    decline_code: '',
    decline_reason: '',
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, visible, app?.id]);

  useEffect(() => {
    const d = detail || app || {};
    const pd = d.physical_details || {};
    setRemarkForm({
      bank_ref_number: String(d.bank_application_number || d.bank_ref_number || pd.bank_application_number || ''),
      appcode_status: String(d.appcode_status || pd.appcode_status || ''),
      soft_approval_status: String(d.soft_approval_status || pd.soft_approval_status || ''),
      iqa_stage: String(d.iqa_stage || pd.iqa_stage || ''),
      ipa_stage: String(d.ipa_stage || pd.ipa_stage || ''),
      kyc_stage: String(d.kyc_stage || pd.kyc_stage || ''),
      vkyc_stage: String(d.vkyc_stage || d.vkyc_status || pd.vkyc_stage || ''),
      vkyc_url: String(d.vkyc_url || pd.vkyc_url || ''),
      dispatch_status: String(d.dispatch_status || pd.dispatch_status || ''),
      card_approval_stage: String(d.card_approval_stage || pd.card_approval_stage || ''),
      digital_card_issued: String(d.digital_card_issued || pd.digital_card_issued || ''),
      final_status: String(d.final_status || pd.final_status || ''),
      user_remark: String(d.user_remark || d.notes || d.operational_remarks || ''),
      bank_remark: String(d.bank_remark || pd.bank_remark || ''),
      decline_code: String(d.decline_code || pd.decline_code || ''),
      decline_reason: String(d.decline_reason || d.rejection_reason || pd.decline_reason || ''),
    });
  }, [detail, app]);

  if (!visible || !app) return null;

  const d = detail || app || {};
  const pd = d.physical_details || {};

  const bankId = d.bank_id || app.bank_id || '';
  const bankName = d.bank_name || app.bank_name || d.bank_code || 'Bank';
  const productName = d.product_name || app.product_name || 'Application';
  const appNumber = d.app_number || app.app_number || d.application_no || app.application_no || d.id || '—';

  const isHdfcBank =
    bankId === HDFC_BANK_ID ||
    (String(bankName).toLowerCase().includes('hdfc') && !String(productName).toLowerCase().includes('tata'));

  // SBI / Axis bank dump fields: internal employees and admins only, never external partners
  // (the server also leaves sbi_dump / axis_dump out for partners).
  const dumpSource = { ...pd, ...d, bank_id: bankId, bank_name: d.bank_name || app.bank_name, bank_code: d.bank_code || app.bank_code };
  const showSbiDump = isEmployeeRole && !isHdfcBank && (!!d.sbi_dump || isSbiBankApplication(dumpSource));
  const showAxisDump = isEmployeeRole && !isHdfcBank && !showSbiDump && (!!d.axis_dump || isAxisBankApplication(dumpSource));

  const categoryStr = `${d.category || app.category || ''} ${d.sub_category || app.sub_category || ''} ${d.product_type || app.product_type || ''} ${d.product_category || app.product_category || ''} ${d.lead_type || app.lead_type || ''} ${d.card_name || app.card_name || ''} ${d.product_name || app.product_name || ''} ${productName}`.toLowerCase();

  // What the customer asked for on a card loan or Smart EMI lead
  const requestedAmount = d.metadata?.loan_required_amount || d.metadata?.smart_emi_amount;
  const requestedTenure = d.metadata?.requested_tenure;
  const isSmartEmi =
    categoryStr.includes('smart_emi') ||
    categoryStr.includes('smart emi') ||
    categoryStr.includes('eoc') ||
    categoryStr.includes('emi_on_credit_card') ||
    categoryStr.includes('emi on credit card');

  const isLoanOnCreditCard =
    !isSmartEmi &&
    (categoryStr.includes('loan_on_credit_card') ||
      categoryStr.includes('loan on credit card') ||
      categoryStr.includes('card_loan') ||
      categoryStr.includes('card loan') ||
      categoryStr.includes('loan_on_card') ||
      categoryStr.includes('loan on card') ||
      categoryStr.includes('loc_eoc') ||
      categoryStr.includes('loc/eoc') ||
      /\bloc\b/.test(categoryStr));

  const rawProcess = String(d.process_type || d.process_by || app.process_type || app.process_by || 'lead_punching')
    .trim()
    .toLowerCase();
  const procBadge = processBadge(d.process_by || app.process_by, d.process_type || app.process_type);
  const stBadge = statusBadge(d.status || app.status);

  // Customer Details (exact Website extraction + Employee PII masking parity)
  const customerName = d.customer_name || d.full_name || pd.full_name || app.customer_name || 'N/A';
  const rawMobile = d.customer_mobile || d.mobile || pd.mobile || app.customer_mobile || app.mobile || '';
  const customerMobile = rawMobile ? (isEmployeeRole ? maskMobile(rawMobile) : String(rawMobile)) : 'N/A';
  const customerEmail = d.customer_email || d.email || pd.email || 'N/A';
  const dob = d.dob || pd.dob || 'N/A';
  const rawPan = d.pan_number || d.pan || pd.pan_number || app.pan_number || '';
  const panNumber = rawPan ? (isEmployeeRole ? maskPAN(rawPan) : String(rawPan)) : 'N/A';
  const motherName = d.mother_name || pd.mother_name || 'N/A';
  const companyName = d.company_name || pd.company_name || d.employer || 'N/A';
  const designation = d.designation || pd.designation || 'N/A';
  const currentAddress = d.address || pd.address || pd.residence_address || 'N/A';
  const addressLine1 = pd.address_line1 || d.address_line1 || 'N/A';
  const addressLine2 = pd.address_line2 || d.address_line2 || 'N/A';
  const landmark = pd.landmark || d.landmark || 'N/A';
  const pincode = d.pincode || pd.pincode || 'N/A';
  const city = d.city || pd.city || 'N/A';
  const state = d.state || pd.state || 'N/A';
  const companyAddress = pd.company_address || d.company_address || pd.office_address || d.office_address || 'N/A';
  const employmentType = d.employment_type || d.occupation || pd.employment_type || 'N/A';
  const monthlyIncome = d.monthly_income || pd.monthly_income || null;

  // Remarks & Stages
  const userRemarkVal =
    pickRemark(d.user_remark) ||
    pickRemark(d.notes) ||
    pickRemark(pd.user_remark) ||
    pickRemark(pd.notes) ||
    pickRemark(d.operational_remarks) ||
    pickRemark(d.remarks) ||
    pickRemark(app.user_remark) ||
    pickRemark(app.notes) ||
    'NA';
  const bankRemarkVal =
    (userRemarkVal !== 'NA' ? userRemarkVal : '') ||
    pickRemark(d.bank_remark) ||
    pickRemark(pd.bank_remark) ||
    pickRemark(app.bank_remark) ||
    'NA';
  const declineReasonVal = d.decline_reason || d.rejection_reason || pd.decline_reason || '';

  const rawNum = d.bank_application_number || d.bank_ref_number || pd.bank_application_number || app.bank_ref_number || '';
  const sysNum = d.app_number || app.app_number || '';
  const displayBankAppNum =
    !rawNum ||
    rawNum === sysNum ||
    String(rawNum).toUpperCase() === 'NA' ||
    String(rawNum).toUpperCase() === 'N/A' ||
    rawNum === 'Pending'
      ? 'NA'
      : String(rawNum);
  const hasValidBankNum = displayBankAppNum !== 'NA';

  const finalStatusVal = d.final_status || pd.final_status || d.status || app.status || 'In Process';
  const lowerFinalSt = String(finalStatusVal).toLowerCase();
  let finalStatusColor = '#10B981';
  if (lowerFinalSt.includes('decline') || lowerFinalSt.includes('reject')) finalStatusColor = '#EF4444';
  else if (lowerFinalSt.includes('etq') || lowerFinalSt.includes('error') || lowerFinalSt.includes('pending')) finalStatusColor = '#F59E0B';

  // Assignment card details
  const assignedToName = app.assigned_to_name || d.assigned_to_name;
  const assignedToCode = app.assigned_to_code || d.assigned_to_code;
  const assignedByName = app.assigned_by_name || d.assigned_by_name || 'Staff User';
  const assignedByCode = app.assigned_by_code || d.assigned_by_code;
  const assignedAt = app.assigned_at || d.assigned_at;
  const assignmentNotes = app.assignment_notes || d.assignment_notes;

  // Track Lifecycle computation
  const processKey = rawProcess.includes('physical')
    ? 'physical_process'
    : rawProcess.includes('direct') || rawProcess.includes('bank')
    ? 'direct_bank'
    : rawProcess.includes('share') || rawProcess.includes('linked')
    ? 'linked_share'
    : 'lead_punching';
  const lifecycleStages = PROCESS_STAGES[processKey] || PROCESS_STAGES.lead_punching;
  const processLabel =
    {
      lead_punching: 'Lead Punching Pipeline',
      linked_share: 'Linked Share Pipeline',
      direct_bank: 'Direct Bank Pipeline',
      physical_process: 'Physical Process Pipeline',
    }[processKey] || 'Application Pipeline';

  const currentStatus = String(d.status || app.status || 'submitted').toLowerCase();
  const pipelineStage = String(d.pipeline_stage || app.pipeline_stage || '').toLowerCase();
  const commStatus = String(d.commission_status || app.commission_status || '').toLowerCase();
  const isCommReleased =
    d.commission_released || commStatus === 'released' || commStatus === 'credited' || currentStatus === 'commission_received';
  const isCommOnHold = commStatus === 'on_hold' || commStatus === 'held' || currentStatus === 'commission_released';

  const STATUS_RANK: Record<string, number> = {
    pending: 1, initiated: 1, link_pending: 1, created: 1, lead_created: 1,
    details_submitted: 2, submitted: 2, under_review: 2, link_generated: 2, app_number_added: 2, pan_check: 2,
    operational_verified: 3, operational_approved: 3, link_sent: 3, kyc_pending: 3, qd: 3,
    approved: 4, super_admin_approved: 4, disbursed: 4, bank_application: 4, bank_processing: 4,
    commission_released: 5, commission_processing: 5, released: 5, hold: 5, on_hold: 5,
    commission_received: 6, received: 6,
  };

  const getStageDone = (stageId: string, index: number) => {
    const stageIndex = index + 1;
    let statusRank = Math.max(STATUS_RANK[currentStatus] || 0, STATUS_RANK[pipelineStage] || 0);
    if (isCommReleased) statusRank = Math.max(statusRank, 6);
    else if (isCommOnHold) statusRank = Math.max(statusRank, 5);
    if (statusRank >= stageIndex) return true;
    const ids = lifecycleStages.map((s) => s.id);
    const currIdx = Math.max(ids.indexOf(currentStatus), ids.indexOf(pipelineStage));
    return currIdx >= index && currIdx !== -1;
  };

  const handleSaveRemark = async () => {
    const id = app.id || app._id;
    if (!id || savingRemark) return;
    setSavingRemark(true);
    try {
      const u = remarkForm.user_remark.trim();
      const b = remarkForm.bank_remark.trim();
      const refNo = remarkForm.bank_ref_number.trim();
      const lockApproval = isLockedEmployeeStageLabel(user, 'CARD APPROVAL');
      const lockDigital = isLockedEmployeeStageLabel(user, 'DIGITAL CARD ISSUED');
      const payload: Record<string, any> = {
        user_remark: u,
        bank_remark: u || b || 'NA',
        notes: u,
        operational_remarks: u,
        bank_ref_number: refNo,
        bank_application_number: refNo,
        los_no: refNo,
        appcode_status: remarkForm.appcode_status || 'None',
        soft_approval_status: remarkForm.soft_approval_status || 'None',
        iqa_stage: remarkForm.iqa_stage || 'None',
        ipa_stage: remarkForm.ipa_stage || 'None',
        kyc_stage: remarkForm.kyc_stage || 'None',
        vkyc_stage: remarkForm.vkyc_stage || 'None',
        vkyc_status: remarkForm.vkyc_stage || 'None',
        vkyc_url: remarkForm.vkyc_url.trim(),
        dispatch_status: remarkForm.dispatch_status || 'None',
        ...(!lockApproval ? { card_approval_stage: remarkForm.card_approval_stage || 'None' } : {}),
        ...(!lockDigital ? { digital_card_issued: remarkForm.digital_card_issued || 'None' } : {}),
        final_status: remarkForm.final_status || undefined,
        decline_code: remarkForm.decline_code.trim() || undefined,
        curing_designation: remarkForm.decline_code.trim()
          ? getHdfcCuringDesignation(remarkForm.decline_code.trim()) || undefined
          : undefined,
        decline_reason: remarkForm.decline_reason.trim() || undefined,
      };
      const res = await apiClient.put(`/applications/${id}/verification`, payload);
      if (res.data?.success) {
        Alert.alert('Saved', 'Application remarks & operational stages updated!');
        onRefresh?.();
        onClose();
      } else {
        Alert.alert('Error', res.data?.message || 'Failed to update remark.');
      }
    } catch (e: any) {
      Alert.alert('Save Failed', e?.response?.data?.message || 'Could not save remark.');
    } finally {
      setSavingRemark(false);
    }
  };

  const handleAddNote = async () => {
    if (!noteText.trim()) return;
    const id = app.id || app._id || app.application_no;
    setSavingNote(true);
    try {
      await apiClient.post(`/applications/${encodeURIComponent(String(id))}/notes`, {
        note: noteText,
        visibility: 'public',
      });
      setNoteText('');
      Alert.alert('Success', 'Note added');
      onRefresh?.();
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to add note');
    } finally {
      setSavingNote(false);
    }
  };

  const FieldCell = ({ label, value, full = false, valueColor, mono = false }: { label: string; value: any; full?: boolean; valueColor?: string; mono?: boolean }) => (
    <View style={{ width: full ? '100%' : '48%', marginBottom: 10 }}>
      <Text style={{ fontSize: 9.5, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</Text>
      <Text
        selectable
        style={{
          fontSize: 12.5,
          fontWeight: '700',
          color: valueColor || C.text,
          marginTop: 2,
          fontFamily: mono ? (Platform.OS === 'ios' ? 'Menlo' : 'monospace') : undefined,
        }}
      >
        {String(value ?? 'N/A')}
      </Text>
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' }}>
        <KeyboardAvoidingView behavior="padding" style={{ flexShrink: 1 }}>
          <View
            style={{
              backgroundColor: C.card,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              maxHeight: height * 0.9,
              flexShrink: 1,
              padding: spacing.md,
              maxWidth: isTablet ? 680 : undefined,
              alignSelf: isTablet ? 'center' : undefined,
              width: isTablet ? '94%' : undefined,
            }}
          >
            {/* Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.border, marginBottom: 10 }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={{ fontSize: 15.5, fontWeight: '900', color: C.text }}>
                    {tab === 'timeline' ? processLabel : 'APPLICATION DETAILS'}
                  </Text>
                  {isHdfcBank && (
                    <View style={{ backgroundColor: '#14532D20', borderWidth: 1, borderColor: '#05966940', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}>
                      <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#059669' }}>HDFC BANK</Text>
                    </View>
                  )}
                </View>
                <Text style={{ fontSize: 11, color: C.textLight, marginTop: 2 }} numberOfLines={2}>
                  <Text style={{ fontWeight: '800', color: themeColor }}>App #{appNumber}</Text> • Bank: {bankName} • Product: {productName}
                </Text>
              </View>
              <TouchableOpacity onPress={onClose} hitSlop={8}>
                <Icon name="x" size={20} color={C.text} />
              </TouchableOpacity>
            </View>

            {/* Tabs */}
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['overview', 'timeline', 'documents', 'remark', 'notes'] as DetailModalTab[]).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setTab(t)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 7,
                    backgroundColor: tab === t ? themeColor : isDark ? '#1E293B' : '#E2E8F0',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: tab === t ? '#fff' : C.text, textTransform: 'capitalize' }}>
                    {t === 'overview' ? 'View' : t === 'timeline' ? 'Track' : t}
                  </Text>
                </TouchableOpacity>
              ))}
              <View style={{ flex: 1 }} />
              <TouchableOpacity
                onPress={() => onShare(app)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#10B98118', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7, borderWidth: 1, borderColor: '#10B98140' }}
              >
                <Icon name="share-2" size={12} color="#10B981" />
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#10B981' }}>Share</Text>
              </TouchableOpacity>
            </View>

            {loading ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator color={themeColor} size="large" />
                <Text style={{ fontSize: 12, color: C.textLight, marginTop: 8 }}>Loading Application Details...</Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: height * 0.64 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {/* ═══ TAB 1: VIEW (APPLICATION DETAILS — Website 100% parity) ═══ */}
                {tab === 'overview' && (
                  <View style={{ gap: 12, paddingBottom: 16 }}>
                    {/* Top Process & Status Banner */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, backgroundColor: isDark ? '#0F172A' : '#F1F5F9', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border }}>
                      <View style={{ backgroundColor: procBadge.color + '18', borderWidth: 1, borderColor: procBadge.color + '40', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: procBadge.color }}>Process: {procBadge.label}</Text>
                      </View>
                      <View style={{ backgroundColor: stBadge.color + '18', borderWidth: 1, borderColor: stBadge.color + '40', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: stBadge.color }}>Status: {stBadge.label}</Text>
                      </View>
                      {d.commission_amount != null && (
                        <View style={{ backgroundColor: '#05966918', borderWidth: 1, borderColor: '#05966940', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>
                            Commission: ₹{Number(d.commission_amount || 0).toLocaleString('en-IN')}
                            {d.commission_status ? ` (${d.commission_status})` : ''}
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* Employee Assignment Card */}
                    {!!assignedToName && (
                      <View style={{ backgroundColor: isDark ? '#1E1B4B40' : '#F5F3FF', borderRadius: 14, padding: 12, borderWidth: 1.5, borderColor: '#818CF860' }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#6366F1', textTransform: 'uppercase' }}>
                            Employee Assignment Details
                          </Text>
                          <View style={{ backgroundColor: '#E0E7FF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: '#4338CA' }}>Assigned Application</Text>
                          </View>
                        </View>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                          <FieldCell label="Assigned To Employee" value={`${assignedToName}${assignedToCode ? ` (${assignedToCode})` : ''}`} />
                          <FieldCell label="Assigned By" value={`${assignedByName}${assignedByCode ? ` (${assignedByCode})` : ''}`} />
                          {!!assignedAt && (
                            <FieldCell
                              full
                              label="Assigned Date & Time"
                              value={new Date(assignedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            />
                          )}
                          {!!assignmentNotes && <FieldCell full label="Handover Remarks / Notes" value={assignmentNotes} />}
                        </View>
                      </View>
                    )}

                    {/* Section 1: Customer & Application Form Details */}
                    <View style={{ backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: C.border }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 4 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: themeColor, textTransform: 'uppercase' }}>
                          {isHdfcBank ? 'HDFC Customer Details (Adobe / QD Form)' : 'Customer & Application Form Details'}
                        </Text>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: C.textLight }}>Bank: {bankName}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                        <FieldCell label="Aadhaar Link Contact Number" value={customerMobile} />
                        <FieldCell label="Name as per PAN Card" value={customerName} />
                        <FieldCell label="DOB as per PAN Card" value={dob} />
                        <FieldCell label="Personal Email ID" value={customerEmail} />
                        <FieldCell label="PAN Card Number" value={panNumber} mono />
                        <FieldCell label="Mother Name" value={motherName} />
                        <FieldCell label="As per Salary Slip Company Name" value={companyName} />
                        <FieldCell label="Designation" value={designation} />
                        <FieldCell full label="Current Home Address / Residence" value={currentAddress} />
                        {addressLine1 !== 'N/A' && <FieldCell label="Address Line 1" value={addressLine1} />}
                        {addressLine2 !== 'N/A' && <FieldCell label="Address Line 2" value={addressLine2} />}
                        <FieldCell label="Landmark" value={landmark} />
                        <FieldCell label="Pincode" value={pincode} />
                        <FieldCell label="City" value={city} />
                        <FieldCell label="State" value={state} />
                        <FieldCell full label="Full Company Address" value={companyAddress} />
                        {!isHdfcBank && (
                          <>
                            <FieldCell label="Employment Type" value={employmentType} />
                            <FieldCell label="Monthly Income" value={monthlyIncome ? inrOrNA(monthlyIncome) : 'N/A'} />
                          </>
                        )}
                      </View>
                    </View>

                    {/* Section 2: Operational Stage & Remarks */}
                    <View style={{ backgroundColor: isDark ? '#0B2420' : '#ECFDF5', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#10B98140' }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#059669', textTransform: 'uppercase', marginBottom: 10 }}>
                        {isSmartEmi
                          ? 'Smart EMI Operational Stage & Remarks'
                          : isLoanOnCreditCard
                          ? 'Loan on Credit Card Operational Stage & Remarks'
                          : 'Operational Stage & Remarks'}
                      </Text>

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                        {(isSmartEmi || isLoanOnCreditCard || !isHdfcBank) && (
                        <>
                        <TouchableOpacity
                          style={{ width: '48%', marginBottom: 10 }}
                          disabled={!hasValidBankNum}
                          onPress={() => hasValidBankNum && Share.share({ message: displayBankAppNum })}
                        >
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: C.textLight, textTransform: 'uppercase' }}>
                            {isSmartEmi || isLoanOnCreditCard ? 'Bank Application Number / LOS No.' : 'Bank Application Number'}
                          </Text>
                          <Text style={{ fontSize: 12.5, fontWeight: '800', color: hasValidBankNum ? '#059669' : C.text, marginTop: 2, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>
                            {displayBankAppNum} {hasValidBankNum ? '📋' : ''}
                          </Text>
                        </TouchableOpacity>
                        <FieldCell label="Final Status From Bank" value={String(finalStatusVal).replace(/_/g, ' ')} valueColor={finalStatusColor} />
                        </>
                        )}

                        {!!requestedAmount && <FieldCell label="Requested Amount" value={inrOrNA(requestedAmount)} />}
                        {!!requestedTenure && <FieldCell label="Requested Tenure" value={requestedTenure} />}

                        {isSmartEmi ? (
                          <>
                            <FieldCell label="Bank Smart EMI Offer" value={d.bank_smart_emi_offer || pd.bank_smart_emi_offer || 'N/A'} />
                            <FieldCell label="Bank Smart EMI Tenure" value={d.bank_smart_emi_tenure || pd.bank_smart_emi_tenure || 'N/A'} />
                            <FieldCell label="Disbursed Smart EMI" value={inrOrNA(d.disbursed_smart_emi || pd.disbursed_smart_emi)} valueColor="#10B981" />
                            <FieldCell label="Disbursed Smart EMI Tenure" value={d.disbursed_smart_emi_tenure || pd.disbursed_smart_emi_tenure || 'N/A'} />
                            <FieldCell label="Smart EMI Offer Status" value={d.smart_emi_offer_status || pd.smart_emi_offer_status || 'N/A'} />
                            <FieldCell label="Final Smart EMI Disburse" value={inrOrNA(d.final_smart_emi_disburse || pd.final_smart_emi_disburse)} valueColor="#10B981" />
                            <FieldCell label="Final Tenure" value={d.final_tenure || pd.final_tenure || 'N/A'} />
                            <FieldCell label="Eligible for Incentive" value={d.eligible_for_incentive || pd.eligible_for_incentive || 'N/A'} />
                          </>
                        ) : isLoanOnCreditCard ? (
                          <>
                            <FieldCell label="Insta / Jumbo Offer" value={d.insta_jumbo_offer || pd.insta_jumbo_offer || 'N/A'} />
                            <FieldCell label="Customer Loan Offer" value={d.customer_loan_offer || pd.customer_loan_offer || 'N/A'} />
                            <FieldCell label="Offer Tenure" value={d.offer_tenure || pd.offer_tenure || 'N/A'} />
                            <FieldCell label="Disbursed Amount" value={inrOrNA(d.disbursed_amount || pd.disbursed_amount)} valueColor="#10B981" />
                            <FieldCell label="Disbursed Tenure" value={d.disbursed_tenure || pd.disbursed_tenure || 'N/A'} />
                            <FieldCell label="Final Loan Disbursed" value={inrOrNA(d.final_loan_disbursed || pd.final_loan_disbursed)} valueColor="#10B981" />
                            <FieldCell full label="Final Loan Tenure" value={d.final_loan_tenure || pd.final_loan_tenure || 'N/A'} />
                          </>
                        ) : !isHdfcBank ? (
                          <>
                            {(showSbiDump || showAxisDump) && (() => {
                              const isSbi = showSbiDump;
                              const fields = isSbi ? SBI_DUMP_FIELDS : AXIS_DUMP_FIELDS;
                              const values = isSbi ? resolveSbiDumpValues(dumpSource) : resolveAxisDumpValues(dumpSource);
                              const monoKey = isSbi ? 'application_number' : 'application_no';
                              const accent = isSbi ? '#0284C7' : '#BE185D';
                              return (
                                <View
                                  style={{
                                    width: '100%',
                                    marginBottom: 10,
                                    borderRadius: 10,
                                    padding: 10,
                                    borderWidth: 1,
                                    backgroundColor: isSbi ? (isDark ? '#0C2A3F' : '#F0F9FF') : (isDark ? '#3B0A24' : '#FDF2F8'),
                                    borderColor: isSbi ? (isDark ? '#075985' : '#BAE6FD') : (isDark ? '#9D174D' : '#FBCFE8'),
                                  }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '800', color: accent, letterSpacing: 0.4, marginBottom: 8 }}>
                                    {isSbi ? 'SBI BANK DUMP DETAILS' : 'AXIS BANK DUMP DETAILS'}
                                  </Text>
                                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                                    {fields.map(([key, label, type]) => {
                                      const value = formatBankDumpValue(values[key], type) || 'NA';
                                      return (
                                        <FieldCell
                                          key={key}
                                          label={label}
                                          value={value}
                                          full={key === 'decline_reason'}
                                          mono={key === monoKey}
                                          valueColor={value === 'NA' ? C.textLight : undefined}
                                        />
                                      );
                                    })}
                                  </View>
                                </View>
                              );
                            })()}
                            <FieldCell label="IPA Stage" value={d.ipa_stage || pd.ipa_stage || 'None'} />
                            <FieldCell label="KYC Stage" value={d.kyc_stage || pd.kyc_stage || 'None'} />
                            <FieldCell label="Soft Approval Stage" value={d.soft_approval_status || pd.soft_approval_status || 'N/A'} />
                            <FieldCell label="VKYC Stage" value={d.vkyc_stage || d.vkyc_status || pd.vkyc_stage || 'Pending'} />
                            <FieldCell label="IQA Stage" value={d.iqa_stage || pd.iqa_stage || 'N/A'} />
                            <FieldCell label="Dispatch Status" value={d.dispatch_status || pd.dispatch_status || 'N/A'} />
                          </>
                        ) : (
                          <>
                            {/* HDFC bank dump fields, same order and names as the dump file */}
                            {(() => {
                              const dump = resolveDumpValues({ ...pd, ...d });
                              return HDFC_DUMP_FIELDS.map(([key, label, type]) => {
                                const raw = dump[key];
                                const empty = raw == null || String(raw).trim() === '';
                                const value = empty ? 'NA' : type === 'datetime' ? formatDumpDateTime(raw) : String(raw);
                                const isLong = key === 'decline_description' || key === 'merged_defect_codes' || key === 'reason' || key === 'capture_link';
                                if (!empty && type === 'url' && /^https?:\/\//i.test(value)) {
                                  return (
                                    <TouchableOpacity key={key} style={{ width: '100%', marginBottom: 10 }} onPress={() => Linking.openURL(value)}>
                                      <Text style={{ fontSize: 9.5, fontWeight: '800', color: C.textLight, letterSpacing: 0.4 }}>{label}</Text>
                                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#2563EB', marginTop: 2 }}>Open link ↗</Text>
                                    </TouchableOpacity>
                                  );
                                }
                                return (
                                  <FieldCell
                                    key={key}
                                    label={label}
                                    value={value}
                                    full={isLong}
                                    mono={key === 'application_reference_number'}
                                    valueColor={empty ? C.textLight : undefined}
                                  />
                                );
                              });
                            })()}
                          </>
                        )}
                      </View>

                      <View style={{ marginTop: 4, gap: 8 }}>
                        <View style={{ backgroundColor: isDark ? '#1E293B' : '#FFFFFF', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#10B98130' }}>
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: C.textLight }}>OPERATION / USER REMARK</Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#A7F3D0' : '#14532D', marginTop: 2 }}>{userRemarkVal}</Text>
                        </View>
                        <View style={{ paddingHorizontal: 2 }}>
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: C.textLight }}>BANK REMARK</Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginTop: 2 }}>{bankRemarkVal}</Text>
                        </View>
                        {(() => {
                          const hdfcMis =
                            isHdfcBank && d.hdfc_mis_details && typeof d.hdfc_mis_details === 'object'
                              ? d.hdfc_mis_details
                              : null;
                          if (!hdfcMis) return null;
                          const MIS_LABELS: [string, string][] = [
                            ['arn_number', 'ARN No'],
                            ['final_decision_status', 'Final Decision'],
                            ['current_lead_status_update_at', 'Last Status Update'],
                            ['current_lead_stage', 'Current Lead Stage'],
                            ['ipa_status', 'IPA Status'],
                            ['vkyc_status', 'VKYC Status'],
                            ['bkyc_status', 'BKYC Status'],
                            ['ekyc_status', 'EKYC Status'],
                            ['idcom_status', 'IDCOM Status'],
                            ['final_dap_status', 'Final DAP Status'],
                            ['auth_type', 'Auth Type'],
                            ['customer_type', 'Customer Type'],
                            ['customer_name', 'Customer Name (MIS)'],
                            ['card_name', 'Card Name'],
                            ['promo_code', 'Promo Code'],
                            ['journey_type', 'Journey Type'],
                            ['lead_type', 'Lead Type'],
                            ['decline_category', 'Decline Category'],
                            ['communication_text', 'Communication / Bank Text'],
                            ['dsa_name', 'DSA Name'],
                            ['dsa_code', 'DSA Code'],
                            ['office_name', 'Office Name'],
                            ['office_code', 'Office Code'],
                            ['sales_manager_name', 'Sales Manager'],
                            ['cluster_head_name', 'Cluster Head'],
                            ['channel_source', 'Channel Source'],
                            ['source_code', 'Source Code'],
                            ['co_brand_name', 'Co-Brand Name'],
                            ['is_offer_available', 'Offer Available'],
                            ['add_on_card', 'Add-on Card'],
                            ['ltf_selected', 'LTF Selected'],
                          ];
                          const misRows = MIS_LABELS.map(([k, label]) => {
                            const raw = hdfcMis[k];
                            const val = raw === null || raw === undefined ? '' : String(raw).trim();
                            return val ? { label, value: val } : null;
                          }).filter(Boolean) as { label: string; value: string }[];
                          if (!misRows.length) return null;
                          return (
                            <View>
                              <Text style={{ fontSize: 10, fontWeight: '800', color: C.textLight, marginBottom: 6 }}>
                                HDFC BANK STATUS & MIS DETAILS
                              </Text>
                              <View
                                style={{
                                  backgroundColor: isDark ? '#172554' : '#EFF6FF',
                                  borderWidth: 1,
                                  borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
                                  borderRadius: 10,
                                  padding: 10,
                                  flexDirection: 'row',
                                  flexWrap: 'wrap',
                                  justifyContent: 'space-between',
                                }}
                              >
                                {misRows.map((row) => (
                                  <View key={row.label} style={{ width: '48%', marginBottom: 8 }}>
                                    <Text style={{ fontSize: 9.5, fontWeight: '700', color: C.textLight, textTransform: 'uppercase' }}>
                                      {row.label}
                                    </Text>
                                    <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginTop: 2 }}>
                                      {row.value}
                                    </Text>
                                  </View>
                                ))}
                              </View>
                            </View>
                          );
                        })()}
                        {!!(d.offer_decline_reason || pd.offer_decline_reason || declineReasonVal) && (
                          <View style={{ backgroundColor: isDark ? '#3F1218' : '#FEF2F2', padding: 8, borderRadius: 8 }}>
                            <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#EF4444' }}>
                              {isSmartEmi ? 'OFFER / DECLINE REASON' : 'DECLINE REASON'}
                            </Text>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#EF4444', marginTop: 2 }}>
                              {d.offer_decline_reason || pd.offer_decline_reason || declineReasonVal}
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Process Actions & Direct Redirect Links */}
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#10B98130' }}>
                        {isHdfcBank && (rawProcess.includes('cobrowsing') || rawProcess.includes('co-browsing')) && (
                          <TouchableOpacity
                            onPress={() => Linking.openURL('https://agentapp.ddp.hdfcbank.com/dsa-agent-portal/welcome').catch(() => {})}
                            style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#05966940', backgroundColor: '#05966915', flexDirection: 'row', alignItems: 'center', gap: 5 }}
                          >
                            <Icon name="open-outline" size={12} color="#059669" />
                            <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>Open HDFC Co-Browsing Portal</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => {
                            const shareUrl = d.vkyc_url || pd.vkyc_url || (appNumber !== '—' ? `https://gharkapaisa.in/track/${appNumber}` : 'https://gharkapaisa.in');
                            Share.share({ message: `VKYC Link for Application #${appNumber}:\n${shareUrl}` }).catch(() => {});
                          }}
                          style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#05966940', backgroundColor: '#05966915', flexDirection: 'row', alignItems: 'center', gap: 5 }}
                        >
                          <Icon name="share-2" size={12} color="#059669" />
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>VKYC Share Link</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            const lower = `${bankName} ${productName}`.toLowerCase();
                            let targetUrl = 'https://www.sbicard.com/en/eapply/track-credit-card-application.page';
                            if (lower.includes('hdfc')) targetUrl = 'https://track.hdfcbank.com/';
                            else if (lower.includes('icici')) targetUrl = 'https://www.icicibank.com/Personal-Banking/cards/credit-card/track-application.page';
                            else if (lower.includes('axis')) targetUrl = 'https://www.axisbank.com/retail/cards/credit-card/track-your-application';
                            Linking.openURL(targetUrl).catch(() => Alert.alert('Error', 'Unable to open bank tracking URL'));
                          }}
                          style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#EA580C40', backgroundColor: '#EA580C15', flexDirection: 'row', alignItems: 'center', gap: 5 }}
                        >
                          <Icon name="open-outline" size={12} color="#EA580C" />
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#EA580C' }}>Digital Track / Restart</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )}

                {/* ═══ TAB 2: TRACK (LIFECYCLE STEPPER + ACTIVITY HISTORY — Website parity) ═══ */}
                {tab === 'timeline' && (
                  <View style={{ gap: 14, paddingBottom: 16 }}>
                    {(hasValidBankNum || (d.vkyc_status && d.vkyc_status !== 'Pending') || d.vkyc_url || pd.vkyc_url) && (
                      <View style={{ backgroundColor: isDark ? '#0B2420' : '#ECFDF5', borderWidth: 1, borderColor: '#10B98140', borderRadius: 12, padding: 12 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#059669', textTransform: 'uppercase', marginBottom: 6 }}>
                          Current Application Information
                        </Text>
                        {hasValidBankNum && (
                          <Text style={{ fontSize: 12, color: C.text, marginBottom: 3 }}>
                            Bank Application Number: <Text style={{ fontWeight: '800' }}>{displayBankAppNum}</Text>
                          </Text>
                        )}
                        {!!(d.vkyc_status && d.vkyc_status !== 'Pending') && (
                          <Text style={{ fontSize: 12, color: C.text, marginBottom: 4 }}>
                            VKYC Status:{' '}
                            <Text style={{ fontWeight: '800', color: d.vkyc_status === 'Completed' ? '#10B981' : '#F59E0B' }}>
                              {d.vkyc_status}
                            </Text>
                          </Text>
                        )}
                        <TouchableOpacity
                          onPress={() => {
                            const link = d.vkyc_url || pd.vkyc_url || d.vkyc_link;
                            if (link && String(link).trim() !== '' && String(link).toUpperCase() !== 'N/A' && String(link).toUpperCase() !== 'NA') {
                              const url = String(link).trim().startsWith('http') ? String(link).trim() : `https://${String(link).trim()}`;
                              Linking.openURL(url).catch(() => Alert.alert('Error', 'Cannot open VKYC link'));
                            } else {
                              Alert.alert('VKYC Link', 'Link not assigned');
                            }
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#059669', textDecorationLine: 'underline' }}>
                            Open VKYC Link
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {/* 6-Step Lifecycle Stepper */}
                    <View style={{ gap: 10, paddingLeft: 4 }}>
                      {lifecycleStages.map((stage, idx) => {
                        const isDone = getStageDone(stage.id, idx);
                        return (
                          <View key={stage.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                            <View style={{ alignItems: 'center' }}>
                              <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: isDone ? '#10B981' : (isDark ? '#262626' : '#E2E8F0'), alignItems: 'center', justifyContent: 'center' }}>
                                <Text style={{ fontSize: 11.5, fontWeight: '900', color: isDone ? '#fff' : C.textLight }}>
                                  {isDone ? '✓' : idx + 1}
                                </Text>
                              </View>
                              {idx < lifecycleStages.length - 1 && (
                                <View style={{ width: 2, height: 18, backgroundColor: isDone ? '#10B981' : C.border, marginTop: 2 }} />
                              )}
                            </View>
                            <View style={{ paddingTop: 2 }}>
                              <Text style={{ fontSize: 13, fontWeight: '800', color: isDone ? C.text : C.textLight }}>{stage.label}</Text>
                              <Text style={{ fontSize: 11, color: C.textLight }}>{isDone ? 'Stage Completed' : 'Pending Step'}</Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>

                    {/* Activity Timeline History */}
                    <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 12 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', marginBottom: 8 }}>
                        Activity Timeline History
                      </Text>
                      {timeline.length === 0 ? (
                        <Text style={{ color: C.textLight, fontSize: 12, textAlign: 'center', paddingVertical: 16 }}>No history logs recorded yet.</Text>
                      ) : (
                        timeline.map((ev: any, i: number) => (
                          <View key={ev.id || i} style={{ backgroundColor: isDark ? '#0F172A' : '#F8FAFC', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: C.border, marginBottom: 8 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
                              <Text style={{ fontSize: 12, fontWeight: '800', color: C.text, flex: 1 }}>
                                {ev.activity || ev.event || ev.title || ev.status || `Event ${i + 1}`}
                              </Text>
                              <Text style={{ fontSize: 10, color: C.textLight }}>
                                {ev.performed_at || ev.created_at ? new Date(ev.performed_at || ev.created_at).toLocaleString('en-IN') : ''}
                              </Text>
                            </View>
                            {!!(ev.remarks || ev.description || ev.note) && (
                              <Text style={{ fontSize: 11, color: C.textMid, marginTop: 3 }}>{ev.remarks || ev.description || ev.note}</Text>
                            )}
                            {!!ev.performed_by_name && (
                              <Text style={{ fontSize: 10, color: themeColor, fontWeight: '700', marginTop: 4 }}>By: {ev.performed_by_name}</Text>
                            )}
                          </View>
                        ))
                      )}
                    </View>
                  </View>
                )}

                {/* ═══ TAB 3: DOCUMENTS ═══ */}
                {tab === 'documents' && (
                  <View style={{ paddingBottom: 16 }}>
                    {docs.length === 0 ? (
                      <Text style={{ color: C.textLight, textAlign: 'center', paddingVertical: 30, fontSize: 12 }}>No documents uploaded</Text>
                    ) : (
                      docs.map((doc: any, i: number) => (
                        <View key={doc.id || i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border, gap: 10 }}>
                          <Text style={{ fontSize: 12.5, color: C.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                            {doc.name || doc.document_type || doc.doc_type || `Document ${i + 1}`}
                          </Text>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: statusBadge(doc.status || doc.verification_status).color }}>
                            {String(doc.status || doc.verification_status || 'PENDING').toUpperCase()}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                )}

                {/* ═══ TAB 4: REMARK (Operational Stage & Bank Remarks) ═══ */}
                {tab === 'remark' && (
                  <View style={{ gap: 10, paddingBottom: 16 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: themeColor }}>Operational Stage & Bank Remarks</Text>
                    {[
                      { label: 'Bank Application / LOS #', key: 'bank_ref_number', placeholder: 'e.g. APP123456' },
                      { label: 'Appcode Status', key: 'appcode_status', placeholder: 'e.g. Generated / Pending' },
                      { label: 'Soft Approval Status', key: 'soft_approval_status', placeholder: 'e.g. Approved / Declined / None' },
                      { label: 'IPA Stage', key: 'ipa_stage', placeholder: 'e.g. Approved / Declined / None' },
                      { label: 'IQA Stage', key: 'iqa_stage', placeholder: 'e.g. Verified / Pending' },
                      { label: 'KYC Stage', key: 'kyc_stage', placeholder: 'e.g. Completed / Pending' },
                      { label: 'VKYC Stage', key: 'vkyc_stage', placeholder: 'e.g. Completed / Pending' },
                      { label: 'VKYC Link', key: 'vkyc_url', placeholder: 'https://...' },
                      { label: 'Dispatch Status', key: 'dispatch_status', placeholder: 'e.g. Dispatched / Delivered' },
                      { label: 'Card Approval Stage', key: 'card_approval_stage', placeholder: 'e.g. Approved / Declined' },
                      { label: 'Digital Card Issued', key: 'digital_card_issued', placeholder: 'e.g. Yes / No / None' },
                      { label: 'Final Status', key: 'final_status', placeholder: 'e.g. Approved / Declined / In Process' },
                      { label: 'User Remark (Employee / Partner)', key: 'user_remark', placeholder: 'Enter operational or user remark...', multi: true },
                      { label: 'Bank Remark', key: 'bank_remark', placeholder: 'Enter bank feedback / remark...', multi: true },
                      { label: 'Decline Reason (if declined)', key: 'decline_reason', placeholder: 'Optional decline reason...' },
                    ].map((f: any) => {
                      const stageLocked = isLockedEmployeeStageLabel(user, f.label);
                      return (
                        <View key={f.key}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight }}>{f.label}</Text>
                            {stageLocked && (
                              <View style={{ backgroundColor: isDark ? '#334155' : '#F1F5F9', borderColor: C.border, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
                                <Text style={{ fontSize: 9.5, fontWeight: '700', color: C.textLight }}>🔒 Locked</Text>
                              </View>
                            )}
                          </View>
                          <TextInput
                            editable={!stageLocked}
                            value={(remarkForm as any)[f.key]}
                            onChangeText={(val) => !stageLocked && setRemarkForm((prev) => ({ ...prev, [f.key]: val }))}
                            placeholder={f.placeholder}
                            placeholderTextColor={C.textLight}
                            multiline={!!f.multi}
                            style={{
                              backgroundColor: stageLocked ? (isDark ? '#1E293B' : '#E2E8F0') : (isDark ? '#0F172A' : '#F8FAFC'),
                              borderWidth: 1,
                              borderColor: C.border,
                              borderRadius: 8,
                              paddingHorizontal: 10,
                              paddingVertical: 8,
                              fontSize: 12.5,
                              color: stageLocked ? C.textLight : C.text,
                              opacity: stageLocked ? 0.78 : 1,
                              minHeight: f.multi ? 56 : 40,
                            }}
                          />
                        </View>
                      );
                    })}

                    {/* HDFC Decline Code Selector (includes 35A - DOB MM WITH EXISTING CARD) */}
                    {isHdfcBank && (
                      <View>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight, marginBottom: 4 }}>
                          HDFC Decline Code (Curable Routing)
                        </Text>
                        <TouchableOpacity
                          onPress={() => { setDeclineCodeSearch(''); setDeclineCodePickerOpen(true); }}
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
                            borderWidth: 1,
                            borderColor: C.border,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            height: 40,
                          }}
                        >
                          <Text style={{ fontSize: 12.5, color: remarkForm.decline_code ? C.text : C.textLight, fontWeight: '600' }} numberOfLines={1}>
                            {remarkForm.decline_code || 'Select HDFC Decline Code (optional)'}
                          </Text>
                          <Icon name="chevron-down" size={15} color={C.textLight} />
                        </TouchableOpacity>
                      </View>
                    )}

                    <TouchableOpacity
                      onPress={handleSaveRemark}
                      disabled={savingRemark}
                      style={{ backgroundColor: themeColor, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 4, opacity: savingRemark ? 0.6 : 1 }}
                    >
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{savingRemark ? 'Saving...' : 'Save Remark & Verification'}</Text>
                    </TouchableOpacity>

                    {/* Decline Code Picker Modal */}
                    <Modal visible={declineCodePickerOpen} transparent animationType="slide" onRequestClose={() => setDeclineCodePickerOpen(false)}>
                      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
                        <View style={{ backgroundColor: C.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, maxHeight: height * 0.72 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                            <Text style={{ fontSize: 15, fontWeight: '800', color: C.text }}>Select HDFC Decline Code</Text>
                            <TouchableOpacity onPress={() => setDeclineCodePickerOpen(false)}>
                              <Icon name="close" size={20} color={C.text} />
                            </TouchableOpacity>
                          </View>
                          <TextInput
                            value={declineCodeSearch}
                            onChangeText={setDeclineCodeSearch}
                            placeholder="Search code (e.g. 35A) or description..."
                            placeholderTextColor={C.textLight}
                            style={{ backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingHorizontal: 10, height: 38, marginBottom: 10, color: C.text, fontSize: 12.5 }}
                          />
                          <ScrollView>
                            {[...HDFC_SPECIAL_DECLINE_OPTIONS, ...HDFC_DECLINE_CODES]
                              .filter((item) => {
                                const q = declineCodeSearch.trim().toLowerCase();
                                if (!q) return true;
                                return item.code.toLowerCase().includes(q) || item.type.toLowerCase().includes(q);
                              })
                              .map((item) => (
                                <TouchableOpacity
                                  key={item.code}
                                  style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border }}
                                  onPress={() => {
                                    setRemarkForm((prev) => ({
                                      ...prev,
                                      decline_code: item.code === 'None' ? '' : item.code,
                                      decline_reason: item.code !== 'None' && !prev.decline_reason ? item.type : prev.decline_reason,
                                    }));
                                    setDeclineCodePickerOpen(false);
                                  }}
                                >
                                  <Text style={{ fontSize: 13, fontWeight: '700', color: C.text }}>
                                    {item.code} {item.type !== item.code ? `— ${item.type}` : ''}
                                  </Text>
                                  {!!item.designation && (
                                    <Text style={{ fontSize: 10.5, color: themeColor, fontWeight: '700', marginTop: 2 }}>
                                      {item.designation.replace(/_/g, ' ')}
                                    </Text>
                                  )}
                                </TouchableOpacity>
                              ))}
                          </ScrollView>
                        </View>
                      </View>
                    </Modal>
                  </View>
                )}

                {/* ═══ TAB 5: NOTES ═══ */}
                {tab === 'notes' && (
                  <View style={{ paddingBottom: 16 }}>
                    <Text style={{ fontSize: 12, color: C.textLight, marginBottom: 8 }}>
                      {d.notes || d.admin_notes || d.remark || 'No notes yet'}
                    </Text>
                    <TextInput
                      value={noteText}
                      onChangeText={setNoteText}
                      placeholder="Add a note / remark..."
                      placeholderTextColor={C.textLight}
                      multiline
                      style={{
                        backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
                        borderWidth: 1,
                        borderColor: C.border,
                        borderRadius: 8,
                        padding: 10,
                        fontSize: 13,
                        color: C.text,
                        minHeight: 64,
                        marginBottom: 8,
                      }}
                    />
                    <TouchableOpacity
                      onPress={handleAddNote}
                      disabled={savingNote}
                      style={{ backgroundColor: themeColor, borderRadius: 8, paddingVertical: 10, alignItems: 'center', opacity: savingNote ? 0.6 : 1 }}
                    >
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{savingNote ? 'Adding...' : 'Add Note'}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}
