import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import apiClient from '../services/api';
import { MetaBadge, MetaSetupCard, TemplateActions } from './WhatsAppTemplateTools';

// ─────────────────────────────────────────────────────────────────────────────
// Super Admin palette — mirrors the website Super Admin WhatsApp page
// (frontend/src/modules/super-admin/whatsapp/SuperAdminWhatsApp.jsx). The web
// page uses a light surface (#F8FAFC / #FFFFFF) with the WhatsApp green accent
// (#1D4ED8) and a dark gradient banner (#0F172A → #1E293B). Dark-mode values
// follow the Super Admin panel dark tokens for consistency on mobile.
// ─────────────────────────────────────────────────────────────────────────────
const getSAWAColors = (isDark: boolean) => ({
  bg: isDark ? '#0A0F0D' : '#F8FAFC',
  card: isDark ? '#0F1A17' : '#FFFFFF',
  cardAlt: isDark ? '#0D1411' : '#F8FAFC',
  text: isDark ? '#F1F5F9' : '#0F172A',
  textMid: isDark ? '#CBD5E1' : '#334155',
  textLight: isDark ? '#94A3B8' : '#64748B',
  border: isDark ? '#1E293B' : '#E2E8F0',
  borderLight: isDark ? '#334155' : '#F1F5F9',
  green: isDark ? '#10B981' : '#1D4ED8',
  greenDark: isDark ? '#1D4ED8' : '#1D4ED8',
  greenText: isDark ? '#34D399' : '#15803D',
  greenBg: isDark ? 'rgba(5,150,105,0.16)' : '#DCFCE7',
  bannerFrom: '#0F172A',
  bannerTo: '#1E293B',
  blue: isDark ? '#1D4ED8' : '#1D4ED8',
  blueBg: isDark ? 'rgba(37,99,235,0.16)' : '#EFF6FF',
  blueBorder: isDark ? '#1E40AF' : '#BFDBFE',
  amber: isDark ? '#FBBF24' : '#92400E',
  amberBg: isDark ? 'rgba(217,119,6,0.16)' : '#FEF3C7',
  red: isDark ? '#F87171' : '#DC2626',
  redBg: isDark ? 'rgba(220,38,38,0.16)' : '#FEF2F2',
  terminal: '#0F172A',
  terminalText: '#E2E8F0',
  inputBg: isDark ? '#0B1310' : '#FFFFFF',
  chipBg: isDark ? '#1E293B' : '#F1F5F9',
  overlay: 'rgba(15,23,42,0.7)',
  purple: '#C084FC',
});

type SAWAColors = ReturnType<typeof getSAWAColors>;

interface Option {
  value: string;
  label: string;
}

const IDENTITY_RULES = [
  { category: 'KYC / Application', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Application Status', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Payment & Wallet', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Document Required', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Approval / Decline', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Marketing', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Product Promotion', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
  { category: 'Staff Communication', sender: 'GharKaPaisa Official', header: 'GharKaPaisa' },
];

const COMPLIANCE_ITEMS = [
  { title: 'Recipient Opt-In', status: '✓ Verified Active', desc: 'Customer phone number opted-in for WhatsApp' },
  { title: 'Marketing Category', status: '✓ Category Permitted', desc: 'Marketing messages restricted to opted-in users' },
  { title: 'Approved Template', status: '✓ Meta Template Checked', desc: 'Only approved Meta templates dispatched' },
  { title: 'Opt-Out Mechanism', status: '✓ STOP Mechanism Available', desc: 'Instant unsubscribe option provided' },
];

const FALLBACK_CONSENTS = [
  { id: 's1', mobile: '9370470692', customer_name: 'Rahul Sharma', marketing_opt_in: true, consent_source: 'APPLICATION_FORM', consent_at: '2026-09-28' },
  { id: 's2', mobile: '9822019283', customer_name: 'Pooja Verma', marketing_opt_in: true, consent_source: 'WEBSITE_OPTIN', consent_at: '2026-09-27' },
  { id: 's3', mobile: '9158203948', customer_name: 'Suresh Raina', marketing_opt_in: false, consent_source: 'SUPPORT_CHAT', consent_at: '2026-09-25' },
];

const REPORT_TYPE_OPTIONS: Option[] = [
  { value: 'APPROVED_CARDS', label: 'Approved Cards & Dispatched Report' },
  { value: 'EMPLOYEE_PERFORMANCE', label: 'Employee Operations & Performance' },
  { value: 'KYC_OPERATOR_SUMMARY', label: 'KYC & Verification Queue Summary' },
  { value: 'PAN_CHECKER_SUMMARY', label: 'PAN Checker & Verification Summary' },
  { value: 'QD_FINAL_STATUS_SUMMARY', label: 'QD & Final Status Approval Report' },
  { value: 'APPLICATIONS_OVERVIEW', label: 'Overall Applications Overview' },
];

const PERIOD_OPTIONS: Option[] = [
  { value: 'TODAY', label: 'Today' },
  { value: 'YESTERDAY', label: 'Yesterday' },
  { value: 'THIS_WEEK', label: 'This Week' },
  { value: 'THIS_MONTH', label: 'This Month' },
];

const DESIGNATION_OPTIONS: Option[] = [
  { value: 'ALL', label: 'All Admin & Operations Staff' },
  { value: 'KYC Operator', label: 'KYC Operator' },
  { value: 'PAN Checker', label: 'PAN Checker' },
  { value: 'Remark Operator', label: 'Remark Operator' },
  { value: 'QD Operator', label: 'QD Operator' },
  { value: 'Final Status Operator', label: 'Final Status Operator' },
  { value: 'Card Activation Operator', label: 'Card Activation Operator' },
  { value: 'Operational Head', label: 'Operational Head' },
  { value: 'Administrative Operator', label: 'Administrative Operator' },
  { value: 'Administrative Sales Executive', label: 'Administrative Sales Executive' },
  { value: 'Verification Officer', label: 'Verification Officer' },
  { value: 'Super Admin', label: 'Super Admin' },
  { value: 'Backend Operator', label: 'Backend Operator' },
];

const TEMPLATE_CATEGORY_FILTERS: Option[] = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'payment', label: 'Payment & Wallet' },
  { value: 'utility', label: 'Utility' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'kyc', label: 'KYC' },
  { value: 'qd', label: 'Quick Decision (QD)' },
  { value: 'lead', label: 'Lead' },
  { value: 'partner', label: 'Partner' },
  { value: 'application', label: 'Application' },
  { value: 'final_status', label: 'Final Status' },
];

const CREATE_TEMPLATE_CATEGORIES: Option[] = [
  { value: 'kyc', label: 'KYC Verification' },
  { value: 'application', label: 'Application Lifecycle' },
  { value: 'lead', label: 'Lead & Outreach' },
  { value: 'qd', label: 'Quick Decision (QD)' },
  { value: 'final_status', label: 'Final Status (Approval/Rejection)' },
  { value: 'payment', label: 'Payment & Wallet' },
];

const STATUS_FILTERS: Option[] = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'SENT', label: 'Sent' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'READ', label: 'Read' },
  { value: 'FAILED', label: 'Failed' },
];

// ── Generic picker modal (replaces the web <select> dropdowns) ──────────────
function PickerModal({
  visible,
  title,
  options,
  value,
  onSelect,
  onClose,
  C,
  styles,
}: {
  visible: boolean;
  title: string;
  options: Option[];
  value: string;
  onSelect: (v: string) => void;
  onClose: () => void;
  C: SAWAColors;
  styles: any;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={onClose}>
        <View style={styles.pickerSheet}>
          <Text style={styles.pickerTitle}>{title}</Text>
          <ScrollView style={{ maxHeight: 420 }}>
            {options.map((o) => {
              const selected = o.value === value;
              return (
                <TouchableOpacity
                  key={o.value}
                  style={styles.pickerOption}
                  onPress={() => {
                    onSelect(o.value);
                    onClose();
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.pickerOptionText,
                      { color: selected ? C.green : C.text, fontWeight: selected ? '800' : '500' },
                    ]}
                  >
                    {o.label}
                  </Text>
                  {selected ? <Ionicons name="checkmark" size={18} color={C.green} /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

export default function SuperAdminWhatsApp() {
  const { isDark } = useTheme();
  const C = React.useMemo(() => getSAWAColors(isDark), [isDark]);
  const styles = React.useMemo(() => createStyles(C), [C]);

  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ show: boolean; type: 'success' | 'error'; msg: string }>({
    show: false,
    type: 'success',
    msg: '',
  });
  const showToast = useCallback((type: 'success' | 'error', msg: string) => {
    setToast({ show: true, type, msg });
    setTimeout(() => setToast((t) => ({ ...t, show: false })), 4000);
  }, []);

  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'sender_policy' | 'templates' | 'consents' | 'messages' | 'reports' | 'webhooks' | 'settings'
  >('dashboard');

  // Dashboard
  const [metrics, setMetrics] = useState<any>(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  // Messages / Audit Log
  const [messages, setMessages] = useState<any[]>([]);
  const [messagesPagination, setMessagesPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [msgSearch, setMsgSearch] = useState('');
  const [msgStatusFilter, setMsgStatusFilter] = useState('ALL');
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedMessageDetails, setSelectedMessageDetails] = useState<any>(null);
  const [statusFilterVisible, setStatusFilterVisible] = useState(false);

  // Templates
  const [templates, setTemplates] = useState<any[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [showCreateTemplateModal, setShowCreateTemplateModal] = useState(false);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [newTemplateForm, setNewTemplateForm] = useState({
    template_name: '',
    template_category: 'kyc',
    body: '',
    variables: '',
    footer: 'GharKaPaisa',
  });
  const [selectedTemplateInspection, setSelectedTemplateInspection] = useState<any>(null);
  const [templateSearchFilter, setTemplateSearchFilter] = useState('');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState('ALL');
  const [templateCategoryVisible, setTemplateCategoryVisible] = useState(false);
  const [createCategoryVisible, setCreateCategoryVisible] = useState(false);

  // Sender configs / policies
  const [messagePolicies, setMessagePolicies] = useState<any[]>([]);
  const [loadingPolicies, setLoadingPolicies] = useState(false);

  // Consents
  const [consents, setConsents] = useState<any[]>([]);
  const [loadingConsents, setLoadingConsents] = useState(false);

  // Reports
  const [reportType, setReportType] = useState('APPROVED_CARDS');
  const [reportPeriod, setReportPeriod] = useState('THIS_MONTH');
  const [reportDesignation, setReportDesignation] = useState('ALL');
  const [reportData, setReportData] = useState<any>(null);
  const [loadingReportData, setLoadingReportData] = useState(false);
  const [dispatchingReport, setDispatchingReport] = useState(false);
  const [reportTypeVisible, setReportTypeVisible] = useState(false);
  const [periodVisible, setPeriodVisible] = useState(false);
  const [designationVisible, setDesignationVisible] = useState(false);

  // Webhooks
  const [webhookLogs, setWebhookLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Settings
  const [settings, setSettings] = useState<any>(null);
  const viaMsg91 = settings?.provider === 'msg91';
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    business_name: 'GharKaPaisa',
    phone_number: '+91 92703 19438',
    phone_number_id: '1431699100036968',
    waba_id: '1188738597238565',
    meta_app_id: '38773576468924779',
    webhook_verify_token: 'gharkapaisa_meta_webhook_secret_2026',
    mock_mode: false,
    access_token: '',
    app_secret: '',
    api_version: 'v19.0',
  });

  // ── Loaders ────────────────────────────────────────────────────────────────
  const fetchDashboardMetrics = useCallback(async () => {
    setLoadingMetrics(true);
    try {
      const res = await apiClient.get('/whatsapp/dashboard');
      if (res.data?.success) setMetrics(res.data.data);
    } catch (err) {
      console.error('Failed to load WhatsApp metrics:', err);
    } finally {
      setLoadingMetrics(false);
    }
  }, []);

  const fetchMessages = useCallback(
    async (page = 1) => {
      setLoadingMessages(true);
      try {
        const res = await apiClient.get('/whatsapp/messages', {
          params: { page, limit: 25, search: msgSearch, status: msgStatusFilter },
        });
        if (res.data?.success) {
          setMessages(res.data.data?.messages || []);
          setMessagesPagination(res.data.data?.pagination || { page: 1, pages: 1, total: 0 });
        }
      } catch (err) {
        console.error('Failed to load messages:', err);
      } finally {
        setLoadingMessages(false);
      }
    },
    [msgSearch, msgStatusFilter]
  );

  const fetchTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      const res = await apiClient.get('/whatsapp/templates');
      if (res.data?.success) setTemplates(res.data.data || []);
    } catch (err) {
      console.error('Failed to load templates:', err);
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const fetchMessagePolicies = useCallback(async () => {
    setLoadingPolicies(true);
    try {
      const res = await apiClient.get('/whatsapp/message-policies');
      if (res.data?.success) setMessagePolicies(res.data.data || []);
    } catch (err) {
      console.error('Failed to load message policies:', err);
    } finally {
      setLoadingPolicies(false);
    }
  }, []);

  const fetchConsents = useCallback(async () => {
    setLoadingConsents(true);
    try {
      const res = await apiClient.get('/whatsapp/consents');
      if (res.data?.success) setConsents(res.data.data || []);
    } catch (err) {
      console.error('Failed to load consents:', err);
    } finally {
      setLoadingConsents(false);
    }
  }, []);

  const fetchDesignationReport = useCallback(async () => {
    setLoadingReportData(true);
    try {
      const res = await apiClient.get('/whatsapp/designation-report', {
        params: {
          report_type: reportType,
          period: reportPeriod,
          designation: reportDesignation,
        },
      });
      if (res.data?.success) setReportData(res.data.data);
    } catch (err) {
      console.error('Failed to load designation report:', err);
    } finally {
      setLoadingReportData(false);
    }
  }, [reportType, reportPeriod, reportDesignation]);

  const fetchWebhookLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await apiClient.get('/whatsapp/webhook-logs');
      if (res.data?.success) setWebhookLogs(res.data.data || []);
    } catch (err) {
      console.error('Failed to load webhook logs:', err);
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const res = await apiClient.get('/whatsapp/settings');
      if (res.data?.success) {
        const d = res.data.data;
        setSettings(d);
        setSettingsForm({
          business_name: d.businessName || 'GharKaPaisa',
          phone_number: d.phoneNumber || '+91 99999 99999',
          phone_number_id: d.phoneNumberId || '',
          waba_id: d.wabaId || '',
          meta_app_id: d.appId || '',
          webhook_verify_token: d.verifyToken || 'gharkapaisa_meta_webhook_secret_2026',
          mock_mode: d.mockMode ?? true,
          api_version: d.apiVersion || 'v19.0',
          access_token: '',
          app_secret: '',
        });
      }
    } catch (err) {
      console.error('Failed to load WhatsApp settings:', err);
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  // Initial + per-tab loading (mirrors the web useEffect dependencies)
  useEffect(() => {
    fetchDashboardMetrics();
  }, [fetchDashboardMetrics]);

  useEffect(() => {
    if (activeTab === 'messages') fetchMessages(1);
    else if (activeTab === 'sender_policy') fetchMessagePolicies();
    else if (activeTab === 'templates') fetchTemplates();
    else if (activeTab === 'consents') fetchConsents();
    else if (activeTab === 'reports') fetchDesignationReport();
    else if (activeTab === 'settings') fetchSettings();
    else if (activeTab === 'webhooks') fetchWebhookLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'reports') fetchDesignationReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, reportPeriod, reportDesignation]);

  const onRefresh = async () => {
    setRefreshing(true);
    if (activeTab === 'dashboard') await fetchDashboardMetrics();
    else if (activeTab === 'messages') await fetchMessages(messagesPagination.page || 1);
    else if (activeTab === 'templates') await fetchTemplates();
    else if (activeTab === 'consents') await fetchConsents();
    else if (activeTab === 'sender_policy') await fetchMessagePolicies();
    else if (activeTab === 'reports') await fetchDesignationReport();
    else if (activeTab === 'settings') await fetchSettings();
    else if (activeTab === 'webhooks') await fetchWebhookLogs();
    setRefreshing(false);
  };

  // ── Actions ────────────────────────────────────────────────────────────────
  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await apiClient.put('/whatsapp/settings', settingsForm);
      if (res.data?.success) {
        showToast('success', 'WhatsApp settings saved successfully!');
        fetchSettings();
        fetchDashboardMetrics();
      }
    } catch (err: any) {
      showToast('error', err.response?.data?.message || 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateTemplate = async () => {
    if (!newTemplateForm.template_name || !newTemplateForm.body) {
      showToast('error', 'Please fill in template name and body text.');
      return;
    }
    setCreatingTemplate(true);
    try {
      const varsArray = newTemplateForm.variables
        ? newTemplateForm.variables.split(',').map((v) => v.trim()).filter(Boolean)
        : [];
      const res = await apiClient.post('/whatsapp/templates', {
        template_name: newTemplateForm.template_name,
        template_category: newTemplateForm.template_category,
        body: newTemplateForm.body,
        variables: varsArray,
        footer: newTemplateForm.footer,
      });
      if (res.data?.success) {
        showToast('success', 'Template created successfully!');
        setShowCreateTemplateModal(false);
        setNewTemplateForm({ template_name: '', template_category: 'kyc', body: '', variables: '', footer: 'GharKaPaisa' });
        fetchTemplates();
      }
    } catch (err: any) {
      showToast('error', err.response?.data?.message || 'Failed to create template');
    } finally {
      setCreatingTemplate(false);
    }
  };

  const handleDispatchDesignationReport = async () => {
    if (!reportData) return;
    setDispatchingReport(true);
    try {
      const res = await apiClient.post('/whatsapp/send-designation-report', {
        report_type: reportType,
        period: reportPeriod,
        designation: reportDesignation,
        summary_text: reportData.summaryText,
        document_url: 'https://gharkapaisa.in/api/v1/whatsapp/delivery-report-download',
      });
      if (res.data?.success) {
        showToast('success', res.data.message || 'Report successfully sent via WhatsApp!');
        fetchDashboardMetrics();
      }
    } catch (err: any) {
      showToast('error', err.response?.data?.message || 'Failed to dispatch report via WhatsApp.');
    } finally {
      setDispatchingReport(false);
    }
  };

  const statusColor = (st: string) => {
    const s = (st || '').toUpperCase();
    if (s === 'SENT') return { color: isDark ? '#1D4ED8' : '#1D4ED8', bg: isDark ? 'rgba(29,78,216,0.2)' : '#EFF6FF', label: '✓ Sent' };
    if (s === 'DELIVERED') return { color: isDark ? '#34D399' : '#1D4ED8', bg: isDark ? 'rgba(4,120,87,0.2)' : '#ECFDF5', label: '✓✓ Delivered' };
    if (s === 'READ') return { color: isDark ? '#4ADE80' : '#15803D', bg: isDark ? 'rgba(21,128,61,0.2)' : '#F0FDF4', label: '✓✓ Read' };
    if (s === 'FAILED') return { color: isDark ? '#F87171' : '#B91C1C', bg: isDark ? 'rgba(185,28,28,0.2)' : '#FEF2F2', label: '✕ Failed' };
    return { color: C.textLight, bg: C.chipBg, label: s };
  };

  const StatusBadge = ({ status }: { status: string }) => {
    const s = statusColor(status);
    return (
      <View style={[styles.badge, { backgroundColor: s.bg }]}>
        <Text style={[styles.badgeText, { color: s.color }]}>{s.label}</Text>
      </View>
    );
  };

  const filteredTemplates = (Array.isArray(templates) ? templates : []).filter((t) => {
    const name = (t.template_name || '').toLowerCase();
    const cat = (t.template_category || '').toLowerCase();
    const matchSearch = name.includes(templateSearchFilter.toLowerCase());
    const matchCat = templateCategoryFilter === 'ALL' || cat === templateCategoryFilter.toLowerCase();
    return matchSearch && matchCat;
  });

  const consentsList = consents.length > 0 ? consents : FALLBACK_CONSENTS;

  const TABS: { key: typeof activeTab; label: string; icon: any }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'stats-chart' },
    { key: 'sender_policy', label: 'Sender & Policy', icon: 'shield-checkmark' },
    { key: 'templates', label: 'Templates', icon: 'document-text' },
    { key: 'consents', label: 'Consents', icon: 'person-circle' },
    { key: 'messages', label: 'Audit Log', icon: 'mail-open' },
    { key: 'reports', label: 'Delivery Reports', icon: 'checkmark-done-circle' },
    { key: 'webhooks', label: 'Webhooks', icon: 'server' },
    { key: 'settings', label: 'Settings', icon: 'settings' },
  ];

  const reportMetrics = reportData?.metrics || {};

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      {toast.show && (
        <View
          style={[
            styles.toast,
            { backgroundColor: toast.type === 'success' ? C.greenBg : C.redBg, borderColor: toast.type === 'success' ? C.green : C.red },
          ]}
        >
          <Ionicons
            name={toast.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color={toast.type === 'success' ? C.green : C.red}
          />
          <Text style={[styles.toastText, { color: toast.type === 'success' ? C.greenDark : C.red }]}>{toast.msg}</Text>
        </View>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.contentContainer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[C.green]} tintColor={C.green} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top banner header */}
        <View style={styles.banner}>
          <View style={styles.bannerTopRow}>
            <View style={styles.bannerIcon}>
              <Ionicons name="logo-whatsapp" size={24} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle}>WhatsApp Business Management</Text>
              <Text style={styles.bannerSubtitle}>
                Centralized GharKaPaisa official number communication, role-based dispatch &amp; Meta Cloud API audit logs
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.bannerBtn}
            onPress={() => setActiveTab('messages')}
            activeOpacity={0.85}
          >
            <Ionicons name="send" size={13} color="#FFFFFF" />
            <Text style={styles.bannerBtnText}>Open Audit Log</Text>
          </TouchableOpacity>
        </View>

        {/* Tab bar */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.85}
              >
                <Ionicons name={tab.icon} size={14} color={active ? C.green : C.textLight} />
                <Text style={[styles.tabBtnText, active && styles.tabBtnTextActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* ── DASHBOARD ── */}
        {activeTab === 'dashboard' && (
          <View style={styles.tabBody}>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Today's Total</Text>
                <Text style={styles.kpiValue}>{metrics?.today?.total || 0}</Text>
                <Text style={[styles.kpiSub, { color: C.green }]}>{metrics?.lifetime?.total || 0} Lifetime Total</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: C.greenDark }]}>Delivered Today</Text>
                <Text style={[styles.kpiValue, { color: C.greenDark }]}>{metrics?.today?.delivered || 0}</Text>
                <Text style={styles.kpiSub}>{metrics?.lifetime?.delivered || 0} Total Delivered</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: C.greenText }]}>Read Today</Text>
                <Text style={[styles.kpiValue, { color: C.greenText }]}>{metrics?.today?.read || 0}</Text>
                <Text style={styles.kpiSub}>{metrics?.lifetime?.read || 0} Total Read</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: C.red }]}>Failed Messages</Text>
                <Text style={[styles.kpiValue, { color: C.red }]}>{metrics?.today?.failed || 0}</Text>
                <Text style={styles.kpiSub}>{metrics?.lifetime?.failed || 0} Total Failed</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: C.blue }]}>Documents Sent</Text>
                <Text style={[styles.kpiValue, { color: C.blue }]}>{metrics?.today?.documents || 0}</Text>
                <Text style={styles.kpiSub}>{metrics?.lifetime?.documents || 0} Total Documents</Text>
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <View style={styles.rowCenterGap}>
                    <Text style={styles.cardTitle}>Official WhatsApp Business Channel Status</Text>
                    <View style={[styles.chip, { backgroundColor: metrics?.config?.isLive ? C.greenBg : C.amberBg }]}>
                      <Text style={[styles.chipText, { color: metrics?.config?.isLive ? C.greenText : C.amber }]}>
                        {metrics?.config?.isLive ? '● Live Meta Gateway' : '● Simulated / Mock Mode'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.mutedText}>
                    Business Number: <Text style={styles.strong}>{metrics?.config?.phoneNumber || '+91 99999 99999'}</Text>
                    {' • '}Name: <Text style={styles.strong}>{metrics?.config?.businessName || 'GharKaPaisa'}</Text>
                  </Text>
                </View>
              </View>
              <TouchableOpacity style={styles.outlineBtn} onPress={fetchDashboardMetrics} activeOpacity={0.85}>
                <Ionicons name="sync" size={13} color={C.textMid} />
                <Text style={styles.outlineBtnText}>Refresh Stats</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ── SENDER & POLICY ── */}
        {activeTab === 'sender_policy' && (
          <View style={styles.tabBody}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>WhatsApp Sender Configuration</Text>
              <Text style={styles.cardSubtitle}>
                Authoritative business channel identity tied to WhatsApp Business API setup
              </Text>
              <View style={styles.kpiGrid}>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Official Business Name</Text>
                  <Text style={styles.statValue}>GharKaPaisa</Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Official WhatsApp Number</Text>
                  <Text style={[styles.statValue, styles.mono]}>+91 92703 19438</Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Phone Number ID</Text>
                  <Text style={[styles.statValueSm, styles.mono]}>1431699100036968</Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>WABA Account ID</Text>
                  <Text style={[styles.statValueSm, styles.mono]}>1188738597238565</Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Gateway Status</Text>
                  <View style={[styles.chip, { backgroundColor: C.greenBg, alignSelf: 'flex-start', marginTop: 6 }]}>
                    <Text style={[styles.chipText, { color: C.greenText }]}>● LIVE Meta Gateway</Text>
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Message Identity Rules &amp; Presentation Policy</Text>
                  <Text style={styles.cardSubtitle}>
                    Super Admin defined mapping for WhatsApp message presentation headers across categories
                  </Text>
                </View>
                <View style={[styles.chip, { backgroundColor: C.greenBg }]}>
                  <Text style={[styles.chipText, { color: C.greenDark }]}>✓ Official Channel Active</Text>
                </View>
              </View>

              <View style={styles.tableHead}>
                <Text style={[styles.thText, { flex: 1.2 }]}>Category</Text>
                <Text style={[styles.thText, { flex: 1.1 }]}>Sender</Text>
                <Text style={[styles.thText, { flex: 1 }]}>Header</Text>
              </View>
              {(messagePolicies.length > 0
                ? messagePolicies.map((p) => ({
                    category: p.category,
                    sender: p.sender_presentation || 'GharKaPaisa Official',
                    header: p.template_header || 'GharKaPaisa',
                    enabled: p.is_enabled !== false,
                  }))
                : IDENTITY_RULES.map((r) => ({ ...r, enabled: true }))
              ).map((row, idx) => (
                <View key={idx} style={styles.tableRow}>
                  <Text style={[styles.tdText, { flex: 1.2, fontWeight: '800' }]}>{row.category}</Text>
                  <Text style={[styles.tdText, { flex: 1.1, color: C.blue, fontWeight: '700' }]}>{row.sender}</Text>
                  <View style={{ flex: 1 }}>
                    <View style={[styles.codeChip, { alignSelf: 'flex-start' }]}>
                      <Text style={styles.codeChipText}>{row.header}</Text>
                    </View>
                  </View>
                </View>
              ))}

              {loadingPolicies && <ActivityIndicator color={C.green} style={{ marginTop: 12 }} />}

              <View style={styles.infoBox}>
                <Text style={styles.infoBoxText}>
                  <Text style={{ fontWeight: '800' }}>Note on WhatsApp Business Architecture:</Text> The sender identity is tied
                  to the official WhatsApp Business phone number (+91 92703 19438). The template header ("GharKaPaisa")
                  represents the visually rendered header element inside Meta-approved templates.
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* ── TEMPLATES ── */}
        {activeTab === 'templates' && (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>WhatsApp Templates Manager</Text>
                <Text style={styles.cardSubtitle}>
                  Manage approved Meta Cloud API templates, header parameters, and category policies
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => setShowCreateTemplateModal(true)}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={15} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Create Template</Text>
            </TouchableOpacity>

            <MetaSetupCard onChanged={fetchTemplates} C={C} styles={styles} />

            {/* Search + category filter */}
            <View style={styles.filterBar}>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={15} color={C.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search templates by name..."
                  placeholderTextColor={C.textLight}
                  value={templateSearchFilter}
                  onChangeText={setTemplateSearchFilter}
                  autoCapitalize="none"
                />
              </View>
              <TouchableOpacity
                style={styles.selectField}
                onPress={() => setTemplateCategoryVisible(true)}
                activeOpacity={0.85}
              >
                <Text style={styles.selectFieldText}>
                  {TEMPLATE_CATEGORY_FILTERS.find((o) => o.value === templateCategoryFilter)?.label || 'All Categories'}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>
            </View>

            {loadingTemplates && !templates.length ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator color={C.green} />
                <Text style={styles.mutedText}>Loading templates...</Text>
              </View>
            ) : filteredTemplates.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.mutedText}>No templates found.</Text>
              </View>
            ) : (
              filteredTemplates.map((tpl) => {
                const isMarketing = (tpl.template_category || '').toLowerCase() === 'marketing';
                return (
                  <TouchableOpacity
                    key={tpl.id || tpl.template_name}
                    style={styles.templateCard}
                    onPress={() => setSelectedTemplateInspection(tpl)}
                    activeOpacity={0.85}
                  >
                    <View style={styles.rowBetween}>
                      <View style={[styles.chip, { backgroundColor: isMarketing ? C.purple : C.green }]}>
                        <Text style={[styles.chipText, { color: '#FFFFFF', textTransform: 'uppercase' }]}>
                          {tpl.template_category}
                        </Text>
                      </View>
                      <MetaBadge template={tpl} C={C} styles={styles} />
                    </View>
                    <Text style={styles.templateName}>{tpl.template_name}</Text>
                    <Text style={styles.templateBody} numberOfLines={4}>
                      {tpl.body}
                    </Text>
                    <View style={styles.rowBetween}>
                      <Text style={styles.tinyText}>
                        Header: <Text style={styles.strong}>{tpl.header_content || 'GharKaPaisa'}</Text>
                      </Text>
                      <Text style={[styles.tinyText, { color: C.blue, fontWeight: '700' }]}>Inspect Details →</Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        {/* ── CONSENTS ── */}
        {activeTab === 'consents' && (
          <View style={styles.tabBody}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>WhatsApp Marketing Consent &amp; Compliance</Text>
              <Text style={styles.cardSubtitle}>
                Meta policy enforced opt-in verification and consent ledger tracking
              </Text>
              <View style={styles.kpiGrid}>
                {COMPLIANCE_ITEMS.map((item, idx) => (
                  <View key={idx} style={styles.complianceCard}>
                    <Text style={styles.complianceStatus}>{item.status}</Text>
                    <Text style={styles.complianceTitle}>{item.title}</Text>
                    <Text style={styles.mutedText}>{item.desc}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Customer Marketing Consent Audit Table</Text>
              {loadingConsents ? (
                <ActivityIndicator color={C.green} style={{ marginTop: 12 }} />
              ) : (
                consentsList.map((c: any) => (
                  <View key={c.id} style={styles.consentRow}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.strong, styles.mono]}>{c.mobile}</Text>
                      <View style={[styles.chip, { backgroundColor: c.marketing_opt_in ? C.greenBg : C.redBg }]}>
                        <Text style={[styles.chipText, { color: c.marketing_opt_in ? C.greenText : C.red }]}>
                          {c.marketing_opt_in ? '✓ Granted' : '✕ Opted Out'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.strong}>{c.customer_name || 'Customer'}</Text>
                    <Text style={styles.tinyText}>
                      {c.consent_source || 'APPLICATION_FORM'} •{' '}
                      {c.consent_at || c.created_at ? new Date(c.consent_at || c.created_at).toLocaleDateString() : '—'}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </View>
        )}

        {/* ── AUDIT LOG / MESSAGES ── */}
        {activeTab === 'messages' && (
          <View style={styles.card}>
            <View style={styles.filterBar}>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={15} color={C.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search by ID, recipient, phone, template..."
                  placeholderTextColor={C.textLight}
                  value={msgSearch}
                  onChangeText={setMsgSearch}
                  onSubmitEditing={() => fetchMessages(1)}
                  returnKeyType="search"
                />
              </View>
              <TouchableOpacity style={styles.smallPrimaryBtn} onPress={() => fetchMessages(1)} activeOpacity={0.85}>
                <Text style={styles.smallPrimaryBtnText}>Search</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.rowCenterGap}>
              <Text style={styles.tinyText}>Status:</Text>
              <TouchableOpacity style={styles.selectField} onPress={() => setStatusFilterVisible(true)} activeOpacity={0.85}>
                <Text style={styles.selectFieldText}>
                  {STATUS_FILTERS.find((o) => o.value === msgStatusFilter)?.label || 'All Statuses'}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>
            </View>

            {loadingMessages ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator color={C.green} />
                <Text style={styles.mutedText}>Loading WhatsApp audit messages...</Text>
              </View>
            ) : messages.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.mutedText}>No WhatsApp messages found matching your criteria.</Text>
              </View>
            ) : (
              messages.map((m) => (
                <View key={m.id} style={styles.messageCard}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.strong, { flex: 1 }]} numberOfLines={1}>
                      {m.message_uuid}
                    </Text>
                    <StatusBadge status={m.status} />
                  </View>
                  <Text style={styles.tinyText}>
                    By <Text style={styles.strong}>{m.sender_name || 'System Staff'}</Text>
                    {m.sender_designation || m.sender_role ? ` • ${m.sender_designation || m.sender_role}` : ''}
                  </Text>
                  <Text style={styles.tinyText}>
                    To <Text style={styles.strong}>{m.recipient_name}</Text> •{' '}
                    <Text style={styles.mono}>{m.recipient_mobile}</Text>
                  </Text>

                  <View style={styles.rowWrapGap}>
                    <View style={styles.codeChip}>
                      <Text style={styles.codeChipText}>{m.template_name || 'custom'}</Text>
                    </View>
                    {m.application_number ? (
                      <Text style={[styles.tinyText, { color: C.blue, fontWeight: '700' }]}>#{m.application_number}</Text>
                    ) : null}
                  </View>

                  <View style={styles.rowBetween}>
                    <Text style={styles.tinyText}>
                      {m.created_at ? new Date(m.created_at).toLocaleString() : '—'}
                    </Text>
                    <TouchableOpacity style={styles.viewBtn} onPress={() => setSelectedMessageDetails(m)} activeOpacity={0.85}>
                      <Ionicons name="eye" size={12} color={C.blue} />
                      <Text style={[styles.tinyText, { color: C.blue, fontWeight: '700' }]}>View</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}

            {messagesPagination.pages > 1 && (
              <View style={styles.rowBetween}>
                <Text style={styles.tinyText}>
                  Page {messagesPagination.page}/{messagesPagination.pages} ({messagesPagination.total} total)
                </Text>
                <View style={styles.rowCenterGap}>
                  <TouchableOpacity
                    style={[styles.pageBtn, messagesPagination.page <= 1 && styles.pageBtnDisabled]}
                    disabled={messagesPagination.page <= 1}
                    onPress={() => fetchMessages(messagesPagination.page - 1)}
                  >
                    <Text style={styles.pageBtnText}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.pageBtn, messagesPagination.page >= messagesPagination.pages && styles.pageBtnDisabled]}
                    disabled={messagesPagination.page >= messagesPagination.pages}
                    onPress={() => fetchMessages(messagesPagination.page + 1)}
                  >
                    <Text style={styles.pageBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        )}

        {/* ── DELIVERY REPORTS ── */}
        {activeTab === 'reports' && (
          <View style={styles.tabBody}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Admin Designation Reports &amp; WhatsApp Broadcast Hub</Text>
              <Text style={styles.cardSubtitle}>
                Generate periodic reports (Approved Cards, KYC Queue, Operator Summaries) and share directly with target admin
                staff via WhatsApp
              </Text>

              <TouchableOpacity
                style={[styles.primaryBtn, (dispatchingReport || !reportData) && { opacity: 0.6 }]}
                disabled={dispatchingReport || !reportData}
                onPress={handleDispatchDesignationReport}
                activeOpacity={0.85}
              >
                <Ionicons name="logo-whatsapp" size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {dispatchingReport
                    ? 'Sending WhatsApp Broadcast...'
                    : `Send Report via WhatsApp to ${reportData?.targetStaff?.length || 0} Staff`}
                </Text>
              </TouchableOpacity>

              {/* Controls */}
              <Text style={styles.controlLabel}>Report Category</Text>
              <TouchableOpacity style={styles.selectField} onPress={() => setReportTypeVisible(true)} activeOpacity={0.85}>
                <Text style={styles.selectFieldText}>
                  {REPORT_TYPE_OPTIONS.find((o) => o.value === reportType)?.label}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>

              <Text style={styles.controlLabel}>Time Period</Text>
              <TouchableOpacity style={styles.selectField} onPress={() => setPeriodVisible(true)} activeOpacity={0.85}>
                <Text style={styles.selectFieldText}>{PERIOD_OPTIONS.find((o) => o.value === reportPeriod)?.label}</Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>

              <Text style={styles.controlLabel}>Target Admin Designation</Text>
              <TouchableOpacity style={styles.selectField} onPress={() => setDesignationVisible(true)} activeOpacity={0.85}>
                <Text style={styles.selectFieldText}>
                  {DESIGNATION_OPTIONS.find((o) => o.value === reportDesignation)?.label}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>

              {loadingReportData ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator color={C.green} />
                  <Text style={styles.mutedText}>Computing real-time analytics for {reportType}...</Text>
                </View>
              ) : reportData ? (
                <View style={{ gap: 16, marginTop: 8 }}>
                  <View style={styles.kpiGrid}>
                    <View style={[styles.kpiCard, { backgroundColor: C.greenBg, borderColor: C.greenBg }]}>
                      <Text style={[styles.kpiLabel, { color: C.greenText }]}>Total Volume</Text>
                      <Text style={[styles.kpiValue, { color: C.greenText }]}>
                        {reportMetrics.total_applications ||
                          reportMetrics.total_processed ||
                          reportMetrics.total_checked ||
                          0}
                      </Text>
                    </View>
                    <View style={[styles.kpiCard, { backgroundColor: C.blueBg, borderColor: C.blueBg }]}>
                      <Text style={[styles.kpiLabel, { color: C.blue }]}>Approved / Cleared</Text>
                      <Text style={[styles.kpiValue, { color: C.blue }]}>
                        {reportMetrics.approved_cards ||
                          reportMetrics.final_approved ||
                          reportMetrics.approved_count ||
                          reportMetrics.pan_verified ||
                          0}
                      </Text>
                    </View>
                    <View style={[styles.kpiCard, { backgroundColor: C.amberBg, borderColor: C.amberBg }]}>
                      <Text style={[styles.kpiLabel, { color: C.amber }]}>Approved Amount</Text>
                      <Text style={[styles.kpiValue, { color: C.amber }]}>
                        ₹{Number(reportMetrics.approved_amount_sum || reportMetrics.total_loan_amount || 0).toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>Target Staff Recipients</Text>
                      <Text style={styles.kpiValue}>{reportData.targetStaff?.length || 0} Staff</Text>
                    </View>
                  </View>

                  {reportData.targetStaff?.length > 0 && (
                    <View style={styles.chipsBox}>
                      <Text style={styles.strong}>
                        Target Designation Staff Members ({reportData.targetStaff.length}):
                      </Text>
                      <View style={styles.rowWrapGap}>
                        {reportData.targetStaff.map((st: any) => (
                          <View key={st.id} style={styles.staffChip}>
                            <Text style={styles.tinyText}>
                              ● {st.full_name || st.email}{' '}
                              <Text style={{ color: C.green }}>({st.designation || st.role})</Text>
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}

                  <View style={styles.terminalBox}>
                    <Text style={styles.terminalLabel}>WhatsApp Broadcast Message Preview</Text>
                    <Text style={styles.terminalText}>{reportData.summaryText}</Text>
                  </View>
                </View>
              ) : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>WhatsApp Delivery Performance</Text>
              <View style={{ gap: 12, marginTop: 8 }}>
                <View>
                  <View style={styles.rowBetween}>
                    <Text style={styles.tinyText}>Delivered ({metrics?.lifetime?.delivered || 0})</Text>
                    <Text style={styles.tinyText}>
                      {metrics?.lifetime?.total
                        ? Math.round(((metrics?.lifetime?.delivered || 0) / metrics.lifetime.total) * 100)
                        : 100}
                      %
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${
                            metrics?.lifetime?.total
                              ? Math.round(((metrics?.lifetime?.delivered || 0) / metrics.lifetime.total) * 100)
                              : 100
                          }%`,
                          backgroundColor: C.green,
                        },
                      ]}
                    />
                  </View>
                </View>
                <View>
                  <View style={styles.rowBetween}>
                    <Text style={styles.tinyText}>Read ({metrics?.lifetime?.read || 0})</Text>
                    <Text style={styles.tinyText}>
                      {metrics?.lifetime?.total
                        ? Math.round(((metrics?.lifetime?.read || 0) / metrics.lifetime.total) * 100)
                        : 80}
                      %
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${
                            metrics?.lifetime?.total
                              ? Math.round(((metrics?.lifetime?.read || 0) / metrics.lifetime.total) * 100)
                              : 80
                          }%`,
                          backgroundColor: '#10B981',
                        },
                      ]}
                    />
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Meta WhatsApp Compliance &amp; Verification</Text>
              <Text style={styles.mutedText}>
                All periodic designation reports and operational summaries are dispatched via official Meta WhatsApp Business
                API channels. Comprehensive delivery logs and audit records are maintained centrally for compliance and
                administrative tracking.
              </Text>
            </View>
          </View>
        )}

        {/* ── WEBHOOKS ── */}
        {activeTab === 'webhooks' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Meta Webhook Connectivity &amp; Inbound Event Stream</Text>
            <Text style={styles.cardSubtitle}>
              Real-time delivery status notifications from Meta WhatsApp Cloud API
            </Text>

            <View style={styles.terminalBox}>
              <Text style={styles.terminalGood}>✓ Webhook Endpoint Configuration</Text>
              <Text style={styles.terminalText}>Webhook URL: https://api.gharkapaisa.in/api/v1/whatsapp/webhook</Text>
              <Text style={styles.terminalText}>Verify Token: {settingsForm.webhook_verify_token}</Text>
              <Text style={styles.terminalText}>
                Last Inbound:{' '}
                {metrics?.config?.lastWebhookAt ? new Date(metrics.config.lastWebhookAt).toLocaleString() : 'Ready / Listening'}
              </Text>
            </View>

            <Text style={[styles.cardTitle, { marginTop: 16 }]}>Recent Webhook Delivery Events</Text>
            {loadingLogs ? (
              <Text style={styles.mutedText}>Loading webhook events...</Text>
            ) : webhookLogs.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.mutedText}>
                  No delivery events recorded yet. Send a test WhatsApp message to observe live webhook events.
                </Text>
              </View>
            ) : (
              webhookLogs.map((log) => (
                <View key={log.id} style={styles.webhookRow}>
                  <StatusBadge status={log.event_type} />
                  <Text style={[styles.tinyText, { flex: 1 }]}>
                    {log.recipient_name || 'Customer'} ({log.recipient_mobile || '-'}) • {log.template_name}
                  </Text>
                  <Text style={styles.tinyText}>
                    {log.created_at ? new Date(log.created_at).toLocaleTimeString() : ''}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* ── SETTINGS ── */}
        {activeTab === 'settings' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>WhatsApp Business API Configuration</Text>
            <Text style={styles.cardSubtitle}>
              {viaMsg91 ? 'Business name, number and MSG91 connection' : 'Configure Meta Cloud API credentials and official business identifiers'}
            </Text>

            {loadingSettings ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator color={C.green} />
                <Text style={styles.mutedText}>Loading settings...</Text>
              </View>
            ) : (
              <>
                <Text style={styles.label}>Business Display Name</Text>
                <TextInput
                  style={styles.input}
                  value={settingsForm.business_name}
                  onChangeText={(t) => setSettingsForm({ ...settingsForm, business_name: t })}
                  placeholderTextColor={C.textLight}
                />

                <Text style={styles.label}>Official Phone Number</Text>
                <TextInput
                  style={styles.input}
                  value={settingsForm.phone_number}
                  onChangeText={(t) => setSettingsForm({ ...settingsForm, phone_number: t })}
                  placeholderTextColor={C.textLight}
                />

                {viaMsg91 && (
                  <View style={styles.credBox}>
                    <Text style={styles.credTitle}>MSG91 Connection</Text>
                    <Text style={styles.credSub}>Messages are sent through MSG91, so no Meta IDs or tokens are needed here.</Text>
                    <Text style={styles.tinyText}>Auth key: {settings.has_msg91_key ? '✓ Set on the server' : '✕ Missing. Add MSG91_AUTH_KEY to the server .env'}</Text>
                    <Text style={styles.tinyText}>Webhook secret: {settings.has_msg91_webhook_secret ? '✓ Set on the server' : '✕ Missing. Add MSG91_WEBHOOK_SECRET to the server .env'}</Text>
                    <Text style={styles.tinyText}>Sending: {settings.isLive ? '● Live' : '● Not live'}</Text>
                  </View>
                )}

                {!viaMsg91 && <>
                <Text style={styles.label}>Phone Number ID</Text>
                <TextInput
                  style={styles.input}
                  value={settingsForm.phone_number_id}
                  onChangeText={(t) => setSettingsForm({ ...settingsForm, phone_number_id: t })}
                  placeholder="e.g. 109283746592817"
                  placeholderTextColor={C.textLight}
                />

                <Text style={styles.label}>WhatsApp Business Account (WABA) ID</Text>
                <TextInput
                  style={styles.input}
                  value={settingsForm.waba_id}
                  onChangeText={(t) => setSettingsForm({ ...settingsForm, waba_id: t })}
                  placeholder="e.g. 293847561029384"
                  placeholderTextColor={C.textLight}
                />

                <Text style={styles.label}>Meta App ID</Text>
                <TextInput
                  style={styles.input}
                  value={settingsForm.meta_app_id}
                  onChangeText={(t) => setSettingsForm({ ...settingsForm, meta_app_id: t })}
                  placeholder="e.g. 987654321098765"
                  placeholderTextColor={C.textLight}
                />

                {/* Meta credentials block */}
                <View style={styles.credBox}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.credTitle}>Meta Access Credentials</Text>
                      <Text style={styles.credSub}>
                        Paste your Meta access token to switch from Mock Mode to the live WhatsApp Business API.
                        {settings?.has_access_token
                          ? ` Saved token ends in ••••${settings.access_token_last4} — leave blank to keep it.`
                          : ''}
                      </Text>
                    </View>
                    <View style={[styles.chip, { backgroundColor: settings?.isLive ? C.greenBg : C.amberBg }]}>
                      <Text style={[styles.chipText, { color: settings?.isLive ? C.greenText : C.amber }]}>
                        {settings?.isLive ? '● Live' : '● Mock Mode'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.label}>Access Token (Meta System User / Permanent Token)</Text>
                  <TextInput
                    style={styles.input}
                    value={settingsForm.access_token}
                    onChangeText={(t) => setSettingsForm({ ...settingsForm, access_token: t })}
                    secureTextEntry
                    placeholder={settings?.has_access_token ? `Saved ••••${settings.access_token_last4} — enter new to replace` : 'EAAxxxxx...'}
                    placeholderTextColor={C.textLight}
                  />

                  <Text style={styles.label}>
                    App Secret {settings?.has_app_secret ? `(saved ••••${settings.app_secret_last4})` : ''}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={settingsForm.app_secret}
                    onChangeText={(t) => setSettingsForm({ ...settingsForm, app_secret: t })}
                    secureTextEntry
                    placeholder="Used to verify webhook signatures"
                    placeholderTextColor={C.textLight}
                  />

                  <Text style={styles.label}>Graph API Version</Text>
                  <TextInput
                    style={styles.input}
                    value={settingsForm.api_version}
                    onChangeText={(t) => setSettingsForm({ ...settingsForm, api_version: t })}
                    placeholder="e.g. v19.0"
                    placeholderTextColor={C.textLight}
                  />
                </View>

                <Text style={styles.label}>Webhook Verify Token</Text>
                <TextInput
                  style={styles.input}
                  value={settingsForm.webhook_verify_token}
                  onChangeText={(t) => setSettingsForm({ ...settingsForm, webhook_verify_token: t })}
                  placeholderTextColor={C.textLight}
                />
                </>}

                <TouchableOpacity
                  style={styles.mockRow}
                  onPress={() => setSettingsForm({ ...settingsForm, mock_mode: !settingsForm.mock_mode })}
                  activeOpacity={0.85}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.strong}>Mock Mode (Simulation Engine)</Text>
                    <Text style={styles.tinyText}>
                      When enabled, WhatsApp messages and webhook events are simulated safely without requiring live Meta Cloud
                      API billing.
                    </Text>
                  </View>
                  <View style={[styles.checkbox, settingsForm.mock_mode && styles.checkboxOn]}>
                    {settingsForm.mock_mode && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryBtn, savingSettings && { opacity: 0.7 }]}
                  onPress={handleSaveSettings}
                  disabled={savingSettings}
                  activeOpacity={0.85}
                >
                  {savingSettings ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Save WhatsApp Settings</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Status filter picker */}
      <PickerModal
        visible={statusFilterVisible}
        title="Filter by Status"
        options={STATUS_FILTERS}
        value={msgStatusFilter}
        onSelect={(v) => {
          setMsgStatusFilter(v);
          setTimeout(() => fetchMessages(1), 50);
        }}
        onClose={() => setStatusFilterVisible(false)}
        C={C}
        styles={styles}
      />

      <PickerModal
        visible={templateCategoryVisible}
        title="Filter by Category"
        options={TEMPLATE_CATEGORY_FILTERS}
        value={templateCategoryFilter}
        onSelect={setTemplateCategoryFilter}
        onClose={() => setTemplateCategoryVisible(false)}
        C={C}
        styles={styles}
      />

      <PickerModal
        visible={reportTypeVisible}
        title="Report Category"
        options={REPORT_TYPE_OPTIONS}
        value={reportType}
        onSelect={setReportType}
        onClose={() => setReportTypeVisible(false)}
        C={C}
        styles={styles}
      />

      <PickerModal
        visible={periodVisible}
        title="Time Period"
        options={PERIOD_OPTIONS}
        value={reportPeriod}
        onSelect={setReportPeriod}
        onClose={() => setPeriodVisible(false)}
        C={C}
        styles={styles}
      />

      <PickerModal
        visible={designationVisible}
        title="Target Admin Designation"
        options={DESIGNATION_OPTIONS}
        value={reportDesignation}
        onSelect={setReportDesignation}
        onClose={() => setDesignationVisible(false)}
        C={C}
        styles={styles}
      />

      <PickerModal
        visible={createCategoryVisible}
        title="Template Category"
        options={CREATE_TEMPLATE_CATEGORIES}
        value={newTemplateForm.template_category}
        onSelect={(v) => setNewTemplateForm({ ...newTemplateForm, template_category: v })}
        onClose={() => setCreateCategoryVisible(false)}
        C={C}
        styles={styles}
      />

      {/* Template Inspector Modal */}
      <Modal
        visible={!!selectedTemplateInspection}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedTemplateInspection(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <View style={[styles.chip, { backgroundColor: C.blueBg, alignSelf: 'flex-start' }]}>
                  <Text style={[styles.chipText, { color: C.blue, textTransform: 'uppercase' }]}>
                    {selectedTemplateInspection?.template_category}
                  </Text>
                </View>
                <Text style={styles.modalTitle}>Template: {selectedTemplateInspection?.template_name}</Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedTemplateInspection(null)}>
                <Ionicons name="close" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: '80%' }}>
              <View style={styles.inspectGrid}>
                <View style={styles.inspectItem}>
                  <Text style={styles.kpiLabel}>Meta Template Name</Text>
                  <Text style={styles.strong}>{selectedTemplateInspection?.meta_template_name || 'Not linked'}</Text>
                </View>
                <View style={styles.inspectItem}>
                  <Text style={styles.kpiLabel}>Language</Text>
                  <Text style={styles.strong}>{selectedTemplateInspection?.language || 'en'}</Text>
                </View>
                <View style={styles.inspectItem}>
                  <Text style={styles.kpiLabel}>Header Type</Text>
                  <Text style={[styles.strong, { color: C.green }]}>● {selectedTemplateInspection?.header_type === 'DOCUMENT' ? 'PDF Header' : 'Text Header'}</Text>
                </View>
                <View style={styles.inspectItem}>
                  <Text style={styles.kpiLabel}>Header Text</Text>
                  <Text style={styles.strong}>{selectedTemplateInspection?.header_content || 'GharKaPaisa'}</Text>
                </View>
              </View>

              {selectedTemplateInspection ? (
                <TemplateActions
                  key={selectedTemplateInspection.id}
                  template={selectedTemplateInspection}
                  onSaved={(updated) => {
                    setSelectedTemplateInspection(updated);
                    fetchTemplates();
                  }}
                  C={C}
                  styles={styles}
                />
              ) : null}

              <Text style={styles.label}>Message Body Text</Text>
              <View style={styles.bodyBox}>
                <Text style={styles.bodyBoxText}>{selectedTemplateInspection?.body}</Text>
              </View>

              <Text style={styles.label}>Footer Text</Text>
              <View style={styles.footerBox}>
                <Text style={styles.tinyText}>
                  {selectedTemplateInspection?.footer || 'GharKaPaisa Financial Services'}
                </Text>
              </View>

              <View style={styles.infoBox}>
                <Text style={styles.infoBoxText}>
                  <Text style={{ fontWeight: '800' }}>WhatsApp Sender Identity Note:</Text> Here "
                  {selectedTemplateInspection?.header_content || 'GharKaPaisa'}" is the visual template header, not a
                  replacement for the WhatsApp sender identity. All messages dispatch from the official WhatsApp Business
                  phone number.
                </Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Message Details Modal */}
      <Modal
        visible={!!selectedMessageDetails}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedMessageDetails(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>WhatsApp Message Audit Details</Text>
              <TouchableOpacity onPress={() => setSelectedMessageDetails(null)}>
                <Ionicons name="close" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: '80%' }}>
              <View style={styles.detailLine}>
                <Text style={styles.mutedText}>Message ID</Text>
                <Text style={styles.strong}>{selectedMessageDetails?.message_uuid}</Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={styles.mutedText}>Initiated By</Text>
                <Text style={styles.strong}>
                  {selectedMessageDetails?.sender_name} (
                  {selectedMessageDetails?.sender_designation || selectedMessageDetails?.sender_role})
                </Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={styles.mutedText}>Recipient</Text>
                <Text style={styles.strong}>
                  {selectedMessageDetails?.recipient_name} ({selectedMessageDetails?.recipient_mobile})
                </Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={styles.mutedText}>Meta Message ID</Text>
                <Text style={[styles.strong, styles.mono]}>{selectedMessageDetails?.meta_message_id || 'N/A'}</Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={styles.mutedText}>Status</Text>
                <StatusBadge status={selectedMessageDetails?.status} />
              </View>

              <Text style={styles.label}>Message Body Sent</Text>
              <View style={styles.bodyBox}>
                <Text style={styles.bodyBoxText}>{selectedMessageDetails?.message_body}</Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Create Template Modal */}
      <Modal
        visible={showCreateTemplateModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateTemplateModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Create Approved WhatsApp Template</Text>
              <TouchableOpacity onPress={() => setShowCreateTemplateModal(false)}>
                <Ionicons name="close" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: '80%' }} keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>Template Name (lowercase with underscores)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. kyc_update_notification"
                placeholderTextColor={C.textLight}
                value={newTemplateForm.template_name}
                onChangeText={(t) => setNewTemplateForm({ ...newTemplateForm, template_name: t })}
                autoCapitalize="none"
              />

              <Text style={styles.label}>Category</Text>
              <TouchableOpacity style={styles.selectField} onPress={() => setCreateCategoryVisible(true)} activeOpacity={0.85}>
                <Text style={styles.selectFieldText}>
                  {CREATE_TEMPLATE_CATEGORIES.find((o) => o.value === newTemplateForm.template_category)?.label}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>

              <Text style={styles.label}>Message Body (use {'{{var_name}}'} for dynamic variables)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Hello {{customer_name}}, your application #{{application_id}} has been updated."
                placeholderTextColor={C.textLight}
                value={newTemplateForm.body}
                onChangeText={(t) => setNewTemplateForm({ ...newTemplateForm, body: t })}
                multiline
              />

              <Text style={styles.label}>Variables (comma separated)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. customer_name, application_id"
                placeholderTextColor={C.textLight}
                value={newTemplateForm.variables}
                onChangeText={(t) => setNewTemplateForm({ ...newTemplateForm, variables: t })}
                autoCapitalize="none"
              />

              <View style={styles.modalActionRow}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowCreateTemplateModal(false)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 0 }, creatingTemplate && { opacity: 0.7 }]}
                  onPress={handleCreateTemplate}
                  disabled={creatingTemplate}
                  activeOpacity={0.85}
                >
                  {creatingTemplate ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Save Template</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────
const createStyles = (C: SAWAColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.bg },
    scroll: { flex: 1 },
    contentContainer: { padding: 14, paddingBottom: 48, gap: 16 },

    toast: {
      position: 'absolute', top: 12, left: 14, right: 14, zIndex: 1000,
      flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1,
      shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 6,
    },
    toastText: { fontSize: 13, fontWeight: '700', flex: 1 },

    banner: {
      backgroundColor: C.bannerFrom, borderRadius: 16, padding: 16, gap: 14,
      shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 20, elevation: 3,
    },
    bannerTopRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    bannerIcon: {
      width: 44, height: 44, borderRadius: 14, backgroundColor: C.green,
      alignItems: 'center', justifyContent: 'center',
    },
    bannerTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
    bannerSubtitle: { color: '#94A3B8', fontSize: 12, marginTop: 4, lineHeight: 17 },
    bannerBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: C.green, paddingVertical: 11, borderRadius: 10,
    },
    bannerBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },

    tabRow: { gap: 8, paddingVertical: 2, paddingRight: 8 },
    tabBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 14,
      borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
    },
    tabBtnActive: { borderColor: C.green, backgroundColor: C.greenBg },
    tabBtnText: { fontSize: 12.5, fontWeight: '800', color: C.textLight },
    tabBtnTextActive: { color: C.green },

    tabBody: { gap: 16 },

    card: {
      backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border,
      padding: 16, gap: 10,
      shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 1,
    },
    cardTitle: { fontSize: 15.5, fontWeight: '800', color: C.text },
    cardSubtitle: { fontSize: 12.5, color: C.textLight, lineHeight: 18, marginTop: 2 },

    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
    kpiCard: {
      flexGrow: 1, flexBasis: '46%', backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border,
      borderRadius: 12, padding: 14,
    },
    kpiLabel: { fontSize: 11, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.3 },
    kpiValue: { fontSize: 24, fontWeight: '900', color: C.text, marginTop: 6 },
    kpiSub: { fontSize: 11.5, color: C.textLight, marginTop: 2, fontWeight: '600' },
    statValue: { fontSize: 15, fontWeight: '800', color: C.text, marginTop: 4 },
    statValueSm: { fontSize: 13, fontWeight: '700', color: C.textMid, marginTop: 4 },

    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    rowCenterGap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    rowWrapGap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 },

    chip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 6 },
    chipText: { fontSize: 11, fontWeight: '800' },

    mutedText: { fontSize: 12.5, color: C.textLight, lineHeight: 18 },
    strong: { fontWeight: '800', color: C.text },
    tinyText: { fontSize: 11.8, color: C.textLight },
    mono: { fontFamily: 'monospace' },

    outlineBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      backgroundColor: C.chipBg, borderWidth: 1, borderColor: C.border,
      paddingVertical: 9, paddingHorizontal: 16, borderRadius: 8, marginTop: 12, alignSelf: 'flex-start',
    },
    outlineBtnText: { fontSize: 13, fontWeight: '700', color: C.textMid },

    primaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: C.green, paddingVertical: 13, paddingHorizontal: 18, borderRadius: 10, marginTop: 12,
      shadowColor: C.green, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 10, elevation: 3,
    },
    primaryBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
    smallPrimaryBtn: { backgroundColor: C.green, paddingVertical: 11, paddingHorizontal: 18, borderRadius: 10 },
    smallPrimaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },

    filterBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
    searchBox: {
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, borderRadius: 10,
      paddingHorizontal: 12, paddingVertical: 9,
    },
    searchInput: { flex: 1, fontSize: 13, color: C.text, padding: 0 },

    selectField: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
      backgroundColor: C.inputBg, borderWidth: 1, borderColor: C.border, borderRadius: 10,
      paddingHorizontal: 12, paddingVertical: 11, minWidth: 120,
    },
    selectFieldText: { fontSize: 13, color: C.text, fontWeight: '600', flexShrink: 1 },

    loadingBox: { alignItems: 'center', paddingVertical: 24, gap: 10 },
    emptyBox: {
      padding: 22, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: C.border,
      backgroundColor: C.cardAlt, alignItems: 'center', marginTop: 8,
    },

    tableHead: {
      flexDirection: 'row', backgroundColor: C.cardAlt, borderRadius: 8,
      paddingVertical: 10, paddingHorizontal: 12, marginTop: 8, gap: 8,
    },
    thText: { fontSize: 11, fontWeight: '800', color: C.textMid, textTransform: 'uppercase' },
    tableRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.borderLight },
    tdText: { fontSize: 12.5, color: C.textMid },

    codeChip: { backgroundColor: C.chipBg, borderRadius: 5, paddingHorizontal: 8, paddingVertical: 3 },
    codeChipText: { fontSize: 11.5, fontWeight: '700', color: C.textMid },

    infoBox: { backgroundColor: C.blueBg, borderWidth: 1, borderColor: C.blueBorder, borderRadius: 10, padding: 12, marginTop: 8 },
    infoBoxText: { fontSize: 12.3, color: isDarkSafe(C), lineHeight: 18 },

    templateCard: {
      backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, borderRadius: 12,
      padding: 14, gap: 8, marginTop: 12,
    },
    templateName: { fontSize: 14.5, fontWeight: '800', color: C.text },
    templateBody: {
      fontSize: 12.5, color: C.textMid, lineHeight: 19, backgroundColor: C.card,
      borderRadius: 8, borderWidth: 1, borderColor: C.border, padding: 10,
    },

    complianceCard: { flexGrow: 1, flexBasis: '46%', backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 14 },
    complianceStatus: { fontSize: 11, fontWeight: '800', color: C.green, textTransform: 'uppercase' },
    complianceTitle: { fontSize: 14, fontWeight: '800', color: C.text, marginTop: 4 },
    consentRow: { borderBottomWidth: 1, borderBottomColor: C.borderLight, paddingVertical: 10, gap: 3 },

    messageCard: { backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12, gap: 6, marginTop: 10 },
    badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    badgeText: { fontSize: 10.5, fontWeight: '800' },
    viewBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.blueBg,
      borderWidth: 1, borderColor: C.blueBorder, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4,
    },
    pageBtn: { borderWidth: 1, borderColor: C.border, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: C.card },
    pageBtnDisabled: { opacity: 0.4 },
    pageBtnText: { fontSize: 12, color: C.textMid, fontWeight: '700' },

    controlLabel: { fontSize: 12, fontWeight: '800', color: C.textMid, textTransform: 'uppercase', marginTop: 14, marginBottom: 6 },
    chipsBox: { backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12, gap: 6 },
    staffChip: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },

    terminalBox: { backgroundColor: C.terminal, borderRadius: 12, padding: 16, gap: 4, marginTop: 10 },
    terminalLabel: { color: '#10B981', fontWeight: '800', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
    terminalGood: { color: '#10B981', fontWeight: '700', fontSize: 12.5, marginBottom: 4 },
    terminalText: { color: C.terminalText, fontSize: 12.3, fontFamily: 'monospace', lineHeight: 19 },

    barTrack: { height: 8, backgroundColor: C.border, borderRadius: 4, overflow: 'hidden', marginTop: 4 },
    barFill: { height: '100%', borderRadius: 4 },

    webhookRow: {
      flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.cardAlt,
      borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 10, marginTop: 8,
    },

    label: { fontSize: 12.5, fontWeight: '700', color: C.textMid, marginTop: 14, marginBottom: 6 },
    input: {
      backgroundColor: C.inputBg, borderWidth: 1, borderColor: C.border, borderRadius: 10,
      paddingHorizontal: 14, paddingVertical: 11, fontSize: 13.5, color: C.text,
    },
    textArea: { minHeight: 90, textAlignVertical: 'top' },

    credBox: { backgroundColor: C.greenBg, borderWidth: 1, borderColor: C.greenBg, borderRadius: 12, padding: 14, marginTop: 16 },
    credTitle: { fontSize: 13.5, fontWeight: '800', color: C.greenText },
    credSub: { fontSize: 12, color: C.greenDark, marginTop: 2, lineHeight: 17 },

    mockRow: {
      flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.cardAlt,
      borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 14, marginTop: 16,
    },
    checkbox: {
      width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: C.border,
      alignItems: 'center', justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: C.green, borderColor: C.green },

    pickerOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'center', padding: 24 },
    pickerSheet: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 16, maxHeight: '72%' },
    pickerTitle: { fontSize: 15, fontWeight: '800', color: C.text, marginBottom: 10 },
    pickerOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.borderLight },
    pickerOptionText: { fontSize: 13.5, flex: 1, marginRight: 8 },

    modalOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'center', padding: 16 },
    modalCard: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 18, maxHeight: '90%' },
    modalTitle: { fontSize: 16, fontWeight: '800', color: C.text, flex: 1 },
    modalActionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 18 },
    cancelBtn: { backgroundColor: C.chipBg, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 12 },
    cancelBtnText: { fontSize: 13.5, fontWeight: '700', color: C.textMid },

    inspectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 14, marginTop: 8 },
    inspectItem: { flexGrow: 1, flexBasis: '46%' },
    bodyBox: { backgroundColor: C.chipBg, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12 },
    bodyBoxText: { fontSize: 13, color: C.text, lineHeight: 20 },
    footerBox: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 10 },
    detailLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: 1, borderBottomColor: C.borderLight, paddingVertical: 8 },
  });

// The web page's info-box text uses a fixed dark blue; keep readable contrast in dark mode.
const isDarkSafe = (C: SAWAColors) => (C.bg === '#F8FAFC' ? '#1E40AF' : C.green);
