import React, { useState, useEffect, useRef } from 'react';
import {
  FaWhatsapp, FaChartLine, FaEnvelopeOpenText, FaFileAlt, FaCheckDouble,
  FaSearch, FaSync, FaCog, FaPlus, FaShieldAlt, FaPaperPlane, FaTimes, FaServer, FaUserCheck
} from 'react-icons/fa';
import api from '../../../services/api';
import { getApiV1Url } from '../../../config/api';
import SendWhatsAppModal from '../../../components/whatsapp/SendWhatsAppModal';
import { ConnectionCheck, ConsentsPanel, MetaBadge, MetaSetupPanel, Notice, SenderPolicyPanel, SyncTemplatesButton, TemplateActions } from './WhatsAppPanels';

const EMPTY_TEMPLATE = { template_name: '', template_category: 'kyc', body: '', samples: {}, footer: 'GharKaPaisa' };
const variablesIn = (body) => [...new Set([...body.matchAll(/{{\s*(\w+)\s*}}/g)].map(m => m[1]))];
const errorText = (err, fallback) => err.response?.data?.message || fallback;
const percentOf = (part, whole) => (whole ? Math.round(((part || 0) / whole) * 100) : 0);

// Links one of our templates to the template approved in Meta WhatsApp Manager.
function MetaLinkForm({ template, onSaved }) {
  const [form, setForm] = useState({
    meta_template_name: template.meta_template_name || '',
    language: template.language || 'en',
    header_type: template.header_type === 'DOCUMENT' ? 'DOCUMENT' : 'TEXT'
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const field = { padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box', minWidth: 0 };
  const change = (key) => (e) => setForm(prev => ({ ...prev, [key]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const res = await api.patch(`/whatsapp/templates/${template.id}/meta`, form);
      setMessage(res.data.message);
      onSaved(res.data.data);
    } catch (err) {
      setMessage(err.response?.data?.message || 'Could not save the Meta link.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px 14px' }}>
      <div style={{ fontWeight: 700, marginBottom: '4px' }}>Link to Meta WhatsApp Manager</div>
      <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#64748B' }}>
        Enter the name of the approved Meta template. Its variables must be in this order: {(template.variables || []).join(', ') || 'none'}.
        Without a link, messages only reach people who messaged you in the last 24 hours.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <input aria-label="Meta template name" value={form.meta_template_name} onChange={change('meta_template_name')} placeholder="Meta template name" style={{ ...field, flex: '1 1 180px' }} />
        <input aria-label="Language code" value={form.language} onChange={change('language')} placeholder="en" style={{ ...field, width: '80px' }} />
        <select aria-label="Header type" value={form.header_type} onChange={change('header_type')} style={field}>
          <option value="TEXT">No document header</option>
          <option value="DOCUMENT">Document header</option>
        </select>
        <button type="submit" disabled={saving} style={{ ...field, background: '#2563eb', color: '#FFFFFF', border: 'none', fontWeight: 700, cursor: 'pointer' }}>{saving ? 'Saving...' : 'Save'}</button>
      </div>
      {message && <div role="status" style={{ marginTop: '8px', fontSize: '12px', color: '#334155' }}>{message}</div>}
    </form>
  );
}

export default function SuperAdminWhatsApp() {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [loadError, setLoadError] = useState('');
  const failed = (fallback) => (err) => setLoadError(errorText(err, fallback));
  const [activeTab, setActiveTab] = useState('dashboard'); // dashboard | messages | templates | reports | webhooks | settings

  // Dashboard Data
  const [metrics, setMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  // Messages Data
  const [messages, setMessages] = useState([]);
  const [messagesPagination, setMessagesPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [msgSearch, setMsgSearch] = useState('');
  const [msgStatusFilter, setMsgStatusFilter] = useState('ALL');
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedMessageDetails, setSelectedMessageDetails] = useState(null);

  // Templates Data
  const [templates, setTemplates] = useState([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [showCreateTemplateModal, setShowCreateTemplateModal] = useState(false);
  const [newTemplateForm, setNewTemplateForm] = useState(EMPTY_TEMPLATE);

  // Template Inspector State
  const [selectedTemplateInspection, setSelectedTemplateInspection] = useState(null);
  const [templateSearchFilter, setTemplateSearchFilter] = useState('');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState('ALL');

  // Settings Data
  const [settings, setSettings] = useState(null);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    business_name: 'GharKaPaisa',
    phone_number: '',
    phone_number_id: '',
    waba_id: '',
    meta_app_id: '',
    webhook_verify_token: '',
    test_mode: false,
    access_token: '',
    app_secret: '',
    api_version: ''
  });

  // Webhook Logs
  const [webhookLogs, setWebhookLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);


  // Quick Send Modal
  const [showSendModal, setShowSendModal] = useState(false);
  const [modalInitialData, setModalInitialData] = useState({
    recipientMobile: '',
    recipientName: '',
    applicationId: null,
    leadId: null,
    customerId: null
  });

  const openSendModalWithData = (data = {}) => {
    setModalInitialData({
      recipientMobile: data.recipient_mobile || data.mobile || '',
      recipientName: data.recipient_name || data.name || '',
      applicationId: data.application_number || data.application_id || data.app_number || null,
      leadId: data.lead_id || null,
      customerId: data.customer_id || null,
      documentName: data.document_name || '',
      documentUrl: data.document_url || '',
      initialVariables: data.template_variables || {}
    });
    setShowSendModal(true);
  };

  // Designation Reports State
  const [reportType, setReportType] = useState('APPROVED_CARDS');
  const [reportPeriod, setReportPeriod] = useState('THIS_MONTH');
  const [reportDesignation, setReportDesignation] = useState('ALL');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [reportData, setReportData] = useState(null);
  const [loadingReportData, setLoadingReportData] = useState(false);
  const [reportResult, setReportResult] = useState(null);
  const [dispatchingReport, setDispatchingReport] = useState(false);

  useEffect(() => {
    fetchDashboardMetrics();
  }, []);

  useEffect(() => {
    setLoadError('');
    if (activeTab === 'messages') fetchMessages(1);
    else if (activeTab === 'templates') fetchTemplates();
    else if (activeTab === 'settings') fetchSettings();
    else if (activeTab === 'webhooks') { fetchWebhookLogs(); fetchSettings(); }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'reports') return;
    setReportResult(null);
    if (reportPeriod === 'CUSTOM' && !(customStartDate && customEndDate)) {
      latestReportRequest.current += 1; // drop any answer still on its way
      setLoadingReportData(false);
      setReportData(null);
    } else fetchDesignationReport();
  }, [activeTab, reportType, reportPeriod, reportDesignation, customStartDate, customEndDate]);

  const reportOptions = {
    report_type: reportType,
    period: reportPeriod,
    start_date: customStartDate,
    end_date: customEndDate,
    designation: reportDesignation
  };
  const latestReportRequest = useRef(0);

  const fetchDesignationReport = async () => {
    const request = ++latestReportRequest.current; // a slow answer to earlier filters must not replace a newer one
    setLoadingReportData(true);
    setReportData(null);
    setLoadError('');
    try {
      const res = await api.get('/whatsapp/designation-report', { params: reportOptions });
      if (request === latestReportRequest.current) setReportData(res.data.data);
    } catch (err) {
      if (request === latestReportRequest.current) failed('Could not load the report.')(err);
    } finally {
      if (request === latestReportRequest.current) setLoadingReportData(false);
    }
  };

  const handleDispatchDesignationReport = async () => {
    const count = reportData?.targetStaff?.length;
    if (!count || !window.confirm(`Send "${reportData.title}" as a PDF to ${count} staff on WhatsApp?`)) return;
    setDispatchingReport(true);
    setReportResult(null);
    try {
      const res = await api.post('/whatsapp/send-designation-report', reportOptions, { timeout: 300000 });
      const notSent = res.data.data.details.filter(d => !d.success).map(d => `${d.recipient.name}: ${d.error || 'not sent'}`);
      setReportResult({ error: notSent.length > 0, text: [res.data.message, ...notSent].join('\n') });
      fetchDashboardMetrics();
    } catch (err) {
      setReportResult({ error: true, text: errorText(err, 'Could not send the report.') });
    } finally {
      setDispatchingReport(false);
    }
  };

  const fetchDashboardMetrics = async () => {
    setLoadingMetrics(true);
    try {
      const res = await api.get('/whatsapp/dashboard');
      if (res.data?.success) setMetrics(res.data.data);
    } catch (err) {
      failed('Could not load the dashboard.')(err);
    } finally {
      setLoadingMetrics(false);
    }
  };

  const fetchMessages = async (page = 1, status = msgStatusFilter) => {
    setLoadingMessages(true);
    try {
      const res = await api.get('/whatsapp/messages', {
        params: { page, limit: 25, search: msgSearch.trim(), status }
      });
      if (res.data?.success) {
        setMessages(res.data.data?.messages || []);
        setMessagesPagination(res.data.data?.pagination || { page: 1, pages: 1, total: 0 });
      }
    } catch (err) {
      failed('Could not load the messages.')(err);
    } finally {
      setLoadingMessages(false);
    }
  };

  const openMessageDetails = async (message) => {
    setSelectedMessageDetails(message);
    try {
      const res = await api.get(`/whatsapp/messages/${message.id}`);
      setSelectedMessageDetails(prev => (prev?.id === message.id ? { ...message, ...res.data.data } : prev));
    } catch (err) {
      failed('Could not load the delivery history.')(err);
    }
  };

  const fetchTemplates = async () => {
    setLoadingTemplates(true);
    try {
      const res = await api.get('/whatsapp/templates');
      if (res.data?.success) setTemplates(res.data.data || []);
    } catch (err) {
      failed('Could not load the templates.')(err);
    } finally {
      setLoadingTemplates(false);
    }
  };

  const fetchSettings = async () => {
    setLoadingSettings(true);
    try {
      const res = await api.get('/whatsapp/settings');
      if (res.data?.success) {
        setSettings(res.data.data);
        setSettingsForm({
          business_name: res.data.data.businessName || 'GharKaPaisa',
          phone_number: res.data.data.phoneNumber || '',
          phone_number_id: res.data.data.phoneNumberId || '',
          waba_id: res.data.data.wabaId || '',
          meta_app_id: res.data.data.appId || '',
          webhook_verify_token: res.data.data.verifyToken || '',
          test_mode: Boolean(res.data.data.testMode),
          api_version: res.data.data.apiVersion || '',
          access_token: '',
          app_secret: ''
        });
      }
    } catch (err) {
      failed('Could not load the settings.')(err);
    } finally {
      setLoadingSettings(false);
    }
  };

  const fetchWebhookLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await api.get('/whatsapp/webhook-logs');
      if (res.data?.success) setWebhookLogs(res.data.data || []);
    } catch (err) {
      failed('Could not load the webhook events.')(err);
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e?.preventDefault();
    setSavingSettings(true);
    try {
      const res = await api.put('/whatsapp/settings', Object.fromEntries(
        Object.entries(settingsForm).filter(([key]) => !settings?.envManaged?.includes(key))
      ));
      if (res.data?.success) {
        alert('WhatsApp settings saved successfully!');
        fetchSettings();
        fetchDashboardMetrics();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateTemplate = async (e) => {
    e?.preventDefault();
    if (!newTemplateForm.template_name || !newTemplateForm.body) {
      return alert('Please fill in template name and body text.');
    }
    try {
      const variables = variablesIn(newTemplateForm.body);
      const { samples, ...fields } = newTemplateForm;
      const res = await api.post('/whatsapp/templates', {
        ...fields,
        variables,
        sample_values: Object.fromEntries(variables.filter(v => samples[v]).map(v => [v, samples[v]]))
      });
      if (res.data?.success) {
        setShowCreateTemplateModal(false);
        setNewTemplateForm(EMPTY_TEMPLATE);
        setSelectedTemplateInspection(res.data.data);
        fetchTemplates();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to create template');
    }
  };

  const getStatusBadge = (st) => {
    const status = (st || '').toUpperCase().replace('_', ' ');
    if (status === 'SENT') return <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>✓ Sent</span>;
    if (status === 'DELIVERED') return <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>✓✓ Delivered</span>;
    if (status === 'READ') return <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>✓✓ Read</span>;
    if (status === 'FAILED') return <span style={{ background: '#FEF2F2', color: '#B91C1C', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>✕ Failed</span>;
    return <span style={{ background: '#F1F5F9', color: '#475569', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>{status}</span>;
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: isMobile ? '14px' : '20px',
      padding: isMobile ? '12px' : '24px',
      fontFamily: "'Inter', sans-serif",
      background: '#F8FAFC',
      minHeight: 'calc(100vh - 90px)',
      minWidth: 0,
      maxWidth: '100%',
      boxSizing: 'border-box'
    }}>
      {/* Top Banner Header */}
      <div style={{
        background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
        padding: isMobile ? '16px' : '24px 28px',
        borderRadius: '16px',
        color: '#FFFFFF',
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'flex-start' : 'center',
        justifyContent: 'space-between',
        gap: isMobile ? '14px' : '16px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.06)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{
            width: isMobile ? '40px' : '48px',
            height: isMobile ? '40px' : '48px',
            borderRadius: '14px',
            background: '#2563eb', color: '#FFFFFF',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: isMobile ? '20px' : '24px',
            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.4)',
            flexShrink: 0
          }}>
            <FaWhatsapp />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: isMobile ? '18px' : '22px', fontWeight: 800, letterSpacing: '-0.3px', color: '#FFFFFF' }}>
              WhatsApp Business Management
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: isMobile ? '12px' : '13px', color: '#94A3B8' }}>
              Centralized GharKaPaisa official number communication, role-based dispatch & Meta Cloud API audit logs
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: isMobile ? '100%' : 'auto' }}>
          <button
            onClick={() => openSendModalWithData()}
            style={{
              padding: '10px 18px',
              borderRadius: '10px',
              background: '#2563eb',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '13.5px',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxShadow: '0 2px 10px rgba(37, 99, 235, 0.3)',
              width: isMobile ? '100%' : 'auto'
            }}
          >
            <FaPaperPlane size={12} /> Send WhatsApp Message
          </button>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div style={{
        display: 'flex',
        gap: '8px',
        borderBottom: '1px solid #E2E8F0',
        paddingBottom: '4px',
        overflowX: 'auto',
        WebkitOverflowScrolling: 'touch',
        minWidth: 0,
        maxWidth: '100%'
      }}>
        {[
          { key: 'dashboard', label: 'Dashboard', icon: <FaChartLine /> },
          { key: 'sender_policy', label: 'Sender & Policy', icon: <FaShieldAlt /> },
          { key: 'templates', label: 'Templates', icon: <FaFileAlt /> },
          { key: 'consents', label: 'Consents', icon: <FaUserCheck /> },
          { key: 'messages', label: 'Audit Log', icon: <FaEnvelopeOpenText /> },
          { key: 'reports', label: 'Delivery Reports', icon: <FaCheckDouble /> },
          { key: 'webhooks', label: 'Webhooks', icon: <FaServer /> },
          { key: 'settings', label: 'Settings', icon: <FaCog /> }
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            style={{
              padding: isMobile ? '8px 14px' : '10px 18px',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === tab.key ? '#FFFFFF' : 'transparent',
              color: activeTab === tab.key ? '#2563eb' : '#64748B',
              fontWeight: 800,
              fontSize: isMobile ? '12.5px' : '13.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: activeTab === tab.key ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
              borderBottom: activeTab === tab.key ? '2px solid #2563eb' : 'none',
              transition: 'all 0.15s ease',
              flexShrink: 0,
              whiteSpace: 'nowrap'
            }}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {loadError && <Notice notice={{ error: true, text: loadError }} />}

      {/* ── TAB 1: DASHBOARD ── */}
      {activeTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Status Metric Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Today's Total</span>
              <h3 style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 900, color: '#0F172A' }}>
                {metrics?.today?.total || 0}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#2563eb', fontWeight: 700 }}>
                {metrics?.lifetime?.total || 0} Lifetime Total
              </p>
            </div>

            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase' }}>Delivered Today</span>
              <h3 style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 900, color: '#1d4ed8' }}>
                {metrics?.today?.delivered || 0}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748B' }}>
                {metrics?.lifetime?.delivered || 0} Total Delivered
              </p>
            </div>

            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase' }}>Read Today</span>
              <h3 style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 900, color: '#1d4ed8' }}>
                {metrics?.today?.read || 0}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748B' }}>
                {metrics?.lifetime?.read || 0} Total Read
              </p>
            </div>

            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#B91C1C', textTransform: 'uppercase' }}>Failed Messages</span>
              <h3 style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 900, color: '#DC2626' }}>
                {metrics?.today?.failed || 0}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748B' }}>
                {metrics?.lifetime?.failed || 0} Total Failed
              </p>
            </div>

            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#2563EB', textTransform: 'uppercase' }}>Documents Sent</span>
              <h3 style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 900, color: '#2563EB' }}>
                {metrics?.today?.documents || 0}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748B' }}>
                {metrics?.lifetime?.documents || 0} Total Documents
              </p>
            </div>
          </div>

          {/* Business Channel Connection Status */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E2E8F0',
            padding: '24px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '14px',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                  Official WhatsApp Business Channel Status
                </h4>
                <span style={{
                  background: metrics?.config?.isLive ? '#dbeafe' : '#FEF3C7',
                  color: metrics?.config?.isLive ? '#1d4ed8' : '#D97706',
                  padding: '2px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800
                }}>
                  {!metrics ? '...' : metrics.config?.isLive ? '● Live' : '● Test mode, nothing is sent'}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748B' }}>
                Business Number: <strong>{metrics?.config?.phoneNumber || 'Not set'}</strong> • Name: <strong>{metrics?.config?.businessName || 'GharKaPaisa'}</strong>
              </p>
            </div>

            <button
              onClick={fetchDashboardMetrics}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                background: '#F1F5F9',
                border: '1px solid #CBD5E1',
                color: '#334155',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <FaSync size={11} /> Refresh Stats
            </button>
          </div>
        </div>
      )}

      {/* ── TAB 2: ALL MESSAGES & AUDIT LOG ── */}
      {activeTab === 'messages' && (
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px'
        }}>
          {/* Filters Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '280px' }}>
              <div style={{
                display: 'flex', alignItems: 'center', background: '#F8FAFC',
                border: '1px solid #E2E8F0', borderRadius: '10px', padding: '8px 14px', width: '100%', maxWidth: '400px'
              }}>
                <FaSearch color="#94A3B8" size={13} style={{ marginRight: '8px' }} />
                <input
                  type="text"
                  placeholder="Search by ID, recipient name, phone, template..."
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') fetchMessages(1); }}
                  style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '13px', color: '#0F172A', fontWeight: 600 }}
                />
              </div>
              <button
                onClick={() => fetchMessages(1)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '13px',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                Search
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#64748B' }}>Status:</label>
              <select
                value={msgStatusFilter}
                onChange={(e) => { setMsgStatusFilter(e.target.value); fetchMessages(1, e.target.value); }}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  outline: 'none'
                }}
              >
                <option value="ALL">All Statuses</option>
                <option value="SENT">Sent</option>
                <option value="DELIVERED">Delivered</option>
                <option value="READ">Read</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>
          </div>

          {/* Messages Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Message ID</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Initiated By</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Recipient</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Mobile</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Template</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Application</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Status</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800 }}>Sent At</th>
                  <th style={{ padding: '12px 14px', fontWeight: 800, textAlign: 'center' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {loadingMessages ? (
                  <tr>
                    <td colSpan="9" style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
                      Loading WhatsApp audit messages...
                    </td>
                  </tr>
                ) : messages.length === 0 ? (
                  <tr>
                    <td colSpan="9" style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
                      No WhatsApp messages found matching your criteria.
                    </td>
                  </tr>
                ) : (
                  messages.map(m => (
                    <tr key={m.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '12px 14px', fontWeight: 800, color: '#0F172A' }}>
                        {m.message_uuid}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 700, color: '#1E293B' }}>{m.sender_name || 'System Staff'}</div>
                        <div style={{ fontSize: '11px', color: '#64748B' }}>{m.sender_designation || m.sender_role}</div>
                      </td>
                      <td style={{ padding: '12px 14px', fontWeight: 600 }}>
                        {m.recipient_name}
                      </td>
                      <td style={{ padding: '12px 14px', fontFamily: 'monospace', color: '#334155' }}>
                        {m.recipient_mobile}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <span style={{ background: '#F1F5F9', padding: '2px 8px', borderRadius: '4px', fontSize: '11.5px', fontWeight: 700 }}>
                          {m.template_name || 'custom'}
                        </span>
                      </td>
                      <td style={{ padding: '12px 14px', color: '#2563EB', fontWeight: 700 }}>
                        {m.application_number ? `#${m.application_number}` : '-'}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        {getStatusBadge(m.status)}
                      </td>
                      <td style={{ padding: '12px 14px', color: '#64748B', fontSize: '12px' }}>
                        {m.created_at ? new Date(m.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                          <button
                            onClick={() => openMessageDetails(m)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              background: '#EFF6FF',
                              border: '1px solid #BFDBFE',
                              color: '#2563EB',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            View
                          </button>
                          <button
                            onClick={() => openSendModalWithData(m)}
                            title="Send WhatsApp Message for this record"
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              background: '#eff6ff',
                              border: '1px solid #bfdbfe',
                              color: '#1d4ed8',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <FaPaperPlane size={10} /> WhatsApp
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {messagesPagination.pages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
              <span style={{ fontSize: '12.5px', color: '#64748B' }}>
                Showing page {messagesPagination.page} of {messagesPagination.pages} ({messagesPagination.total} total messages)
              </span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  disabled={messagesPagination.page <= 1}
                  onClick={() => fetchMessages(messagesPagination.page - 1)}
                  style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer' }}
                >
                  Previous
                </button>
                <button
                  disabled={messagesPagination.page >= messagesPagination.pages}
                  onClick={() => fetchMessages(messagesPagination.page + 1)}
                  style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer' }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB: SENDER & MESSAGE POLICY ── */}
      {activeTab === 'sender_policy' && <SenderPolicyPanel />}

      {/* ── TAB: APPROVED TEMPLATES & INSPECTOR ── */}
      {activeTab === 'templates' && (
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>
                WhatsApp Templates Manager
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
                Linked templates reach anyone. The others only reach people who messaged you in the last 24 hours.
              </p>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              <SyncTemplatesButton onSynced={fetchTemplates} />
              <button
                onClick={() => setShowCreateTemplateModal(true)}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  color: '#FFFFFF',
                  fontWeight: 800,
                  fontSize: '13px',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FaPlus size={11} /> Create Template
              </button>
            </div>
          </div>

          <MetaSetupPanel onChanged={fetchTemplates} />

          {/* Search & Category Filter Bar */}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', alignItems: 'center', background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '6px 12px', flex: 1, minWidth: '220px' }}>
              <FaSearch color="#94A3B8" size={13} style={{ marginRight: '8px' }} />
              <input
                type="text"
                placeholder="Search templates by name..."
                value={templateSearchFilter}
                onChange={(e) => setTemplateSearchFilter(e.target.value)}
                style={{ border: 'none', outline: 'none', width: '100%', fontSize: '13px', fontWeight: 600 }}
              />
            </div>

            <select
              value={templateCategoryFilter}
              onChange={(e) => setTemplateCategoryFilter(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '12.5px', fontWeight: 700, outline: 'none' }}
            >
              <option value="ALL">All Categories</option>
              {[...new Set(templates.map(t => t.template_category))].map(c => (
                <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>

          {/* Templates Grid */}
          {loadingTemplates && !templates.length && <div style={{ color: '#64748B', fontSize: '13px' }}>Loading templates...</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: '16px' }}>
            {(Array.isArray(templates) ? templates : []).filter(t => {
                const matchSearch = t.template_name.toLowerCase().includes(templateSearchFilter.toLowerCase());
                const matchCat = templateCategoryFilter === 'ALL' || t.template_category.toLowerCase() === templateCategoryFilter.toLowerCase();
                return matchSearch && matchCat;
              })
              .map(tpl => (
                <div
                  key={tpl.id}
                  onClick={() => setSelectedTemplateInspection(tpl)}
                  style={{
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '12px',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.borderColor = '#2563eb'}
                  onMouseLeave={(e) => e.currentTarget.style.borderColor = '#E2E8F0'}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span style={{
                        background: tpl.template_category?.toLowerCase() === 'marketing' ? '#C084FC' : '#2563eb', color: '#FFFFFF',
                        padding: '2px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase'
                      }}>
                        {tpl.template_category}
                      </span>
                      <MetaBadge template={tpl} />
                    </div>

                    <h4 style={{ margin: '0 0 6px', fontSize: '14.5px', fontWeight: 800, color: '#0F172A' }}>
                      {tpl.template_name}
                    </h4>

                    <p style={{ margin: 0, fontSize: '12.5px', color: '#334155', lineHeight: '1.5', background: '#FFFFFF', padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                      {tpl.body}
                    </p>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', borderTop: '1px solid #E2E8F0', paddingTop: '8px' }}>
                    <span style={{ color: '#64748B' }}>Header: <strong>{tpl.header_content || 'GharKaPaisa'}</strong></span>
                    <span style={{ color: '#2563EB', fontWeight: 700 }}>Inspect Details &rarr;</span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ── TAB: MARKETING CONSENT & POLICY ── */}
      {activeTab === 'consents' && <ConsentsPanel />}

      {/* Template Details Inspector Modal */}
      {selectedTemplateInspection && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            width: '100%',
            maxWidth: isMobile ? '92vw' : '620px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: isMobile ? '16px' : '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #F1F5F9', paddingBottom: '12px' }}>
              <div>
                <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase' }}>
                  {selectedTemplateInspection.template_category}
                </span>
                <h3 style={{ margin: '4px 0 0', fontSize: isMobile ? '16px' : '18px', fontWeight: 800, color: '#0F172A' }}>
                  Template: {selectedTemplateInspection.template_name}
                </h3>
              </div>
              <button onClick={() => setSelectedTemplateInspection(null)} style={{ background: 'transparent', border: 'none', fontSize: '16px', cursor: 'pointer', color: '#64748B' }}>
                <FaTimes />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px', background: '#F8FAFC', padding: '14px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                <div><span style={{ color: '#64748B', fontSize: '11px', textTransform: 'uppercase', fontWeight: 700 }}>Meta Template Name</span><div style={{ fontWeight: 800, color: '#0F172A', wordBreak: 'break-all' }}>{selectedTemplateInspection.meta_template_name || 'Not linked'}</div></div>
                <div><span style={{ color: '#64748B', fontSize: '11px', textTransform: 'uppercase', fontWeight: 700 }}>Language</span><div style={{ fontWeight: 800, color: '#0F172A' }}>{selectedTemplateInspection.language || 'en'}</div></div>
                <div><span style={{ color: '#64748B', fontSize: '11px', textTransform: 'uppercase', fontWeight: 700 }}>Header Type</span><div style={{ fontWeight: 800, color: '#2563eb' }}>● {selectedTemplateInspection.header_type === 'DOCUMENT' ? 'Document Header' : 'Text Header'}</div></div>
                <div><span style={{ color: '#64748B', fontSize: '11px', textTransform: 'uppercase', fontWeight: 700 }}>Header Text</span><div style={{ fontWeight: 800, color: '#0F172A' }}>{selectedTemplateInspection.header_content || 'GharKaPaisa'}</div></div>
              </div>

              <TemplateActions
                key={`actions-${selectedTemplateInspection.id}`}
                template={selectedTemplateInspection}
                onSaved={(updated) => { setSelectedTemplateInspection(updated); fetchTemplates(); }}
              />

              <MetaLinkForm
                key={selectedTemplateInspection.id}
                template={selectedTemplateInspection}
                onSaved={(updated) => { setSelectedTemplateInspection(updated); fetchTemplates(); }}
              />

              <div>
                <span style={{ color: '#64748B', fontWeight: 700, display: 'block', marginBottom: '6px' }}>Message Body Text</span>
                <div style={{ background: '#F1F5F9', padding: '12px 16px', borderRadius: '10px', border: '1px solid #CBD5E1', color: '#0F172A', lineHeight: '1.5', fontWeight: 500, whiteSpace: 'pre-line', wordBreak: 'break-word' }}>
                  {selectedTemplateInspection.body}
                </div>
              </div>

              <div>
                <span style={{ color: '#64748B', fontWeight: 700, display: 'block', marginBottom: '6px' }}>Footer Text</span>
                <div style={{ background: '#FFFFFF', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', color: '#475569', fontSize: '12px', fontWeight: 600 }}>
                  {selectedTemplateInspection.footer || 'GharKaPaisa Financial Services'}
                </div>
              </div>

              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', padding: '12px', borderRadius: '10px', color: '#1e3a8a', fontSize: '12px', lineHeight: '1.5' }}>
                <strong>WhatsApp Sender Identity Note:</strong> Here <strong>"{selectedTemplateInspection.header_content || 'GharKaPaisa'}"</strong> is the visual template header, not a replacement for the WhatsApp sender identity. All messages dispatch from the official WhatsApp Business phone number.
              </div>
            </div>
          </div>
        </div>
      )}


      {/* ── TAB 4: REPORTS & DESIGNATION BROADCAST HUB ── */}
      {activeTab === 'reports' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header Card */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E2E8F0',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>
                  Staff Reports & WhatsApp Broadcast Hub
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#64748B' }}>
                  Generate periodic reports (Approved Cards, KYC Queue, Operator Summaries) and share directly with target admin staff via WhatsApp
                </p>
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  disabled={dispatchingReport || !reportData?.targetStaff?.length}
                  onClick={handleDispatchDesignationReport}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '10px',
                    background: '#2563eb',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: '13px',
                    border: 'none',
                    cursor: dispatchingReport || !reportData?.targetStaff?.length ? 'not-allowed' : 'pointer',
                    opacity: reportData?.targetStaff?.length ? 1 : 0.6,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    boxShadow: '0 2px 10px rgba(37, 99, 235, 0.3)'
                  }}
                >
                  <FaWhatsapp size={15} />
                  {dispatchingReport ? 'Sending WhatsApp Broadcast...' : `Send Report via WhatsApp to ${reportData?.targetStaff?.length || 0} Staff`}
                </button>
              </div>
            </div>

            {/* Controls Bar: Report Type, Period, Designation */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px',
              background: '#F8FAFC',
              padding: '16px',
              borderRadius: '12px',
              border: '1px solid #E2E8F0'
            }}>
              {/* Report Type Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Report Category
                </label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    color: '#0F172A',
                    background: '#FFFFFF',
                    outline: 'none'
                  }}
                >
                  <option value="APPROVED_CARDS">Approved Cards & Dispatched Report</option>
                  <option value="EMPLOYEE_PERFORMANCE">Employee Operations & Performance</option>
                  <option value="KYC_OPERATOR_SUMMARY">KYC & Verification Queue Summary</option>
                  <option value="PAN_CHECKER_SUMMARY">PAN Checker & Verification Summary</option>
                  <option value="QD_FINAL_STATUS_SUMMARY">QD & Final Status Approval Report</option>
                  <option value="APPLICATIONS_OVERVIEW">Overall Applications Overview</option>
                </select>
              </div>

              {/* Period Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Time Period
                </label>
                <select
                  value={reportPeriod}
                  onChange={(e) => setReportPeriod(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    color: '#0F172A',
                    background: '#FFFFFF',
                    outline: 'none'
                  }}
                >
                  <option value="TODAY">Today</option>
                  <option value="YESTERDAY">Yesterday</option>
                  <option value="THIS_WEEK">This Week</option>
                  <option value="THIS_MONTH">This Month</option>
                  <option value="LAST_MONTH">Last Month</option>
                  <option value="CUSTOM">Custom Dates</option>
                </select>
                {reportPeriod === 'CUSTOM' && (
                  <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                    <input type="date" aria-label="From date" value={customStartDate} max={customEndDate || undefined} onChange={(e) => setCustomStartDate(e.target.value)} style={{ flex: 1, minWidth: 0, padding: '8px', borderRadius: '8px', border: '1px solid #CBD5E1' }} />
                    <input type="date" aria-label="To date" value={customEndDate} min={customStartDate || undefined} onChange={(e) => setCustomEndDate(e.target.value)} style={{ flex: 1, minWidth: 0, padding: '8px', borderRadius: '8px', border: '1px solid #CBD5E1' }} />
                  </div>
                )}
              </div>

              {/* Target Admin Designation Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#475569', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Target Admin Designation
                </label>
                <select
                  value={reportDesignation}
                  onChange={(e) => setReportDesignation(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    color: '#0F172A',
                    background: '#FFFFFF',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">All Admins</option>
                  <option value="KYC Operator">KYC Operator</option>
                  <option value="PAN Checker">PAN Checker</option>
                  <option value="Remark Operator">Remark Operator</option>
                  <option value="QD Operator">QD Operator</option>
                  <option value="Final Status Operator">Final Status Operator</option>
                  <option value="Card Activation Operator">Card Activation Operator</option>
                  <option value="Operational Head">Operational Head</option>
                  <option value="Administrative Operator">Administrative Operator</option>
                  <option value="Administrative Sales Executive">Administrative Sales Executive</option>
                  <option value="Verification Officer">Verification Officer</option>
                  <option value="Super Admin">Super Admin</option>
                  <option value="Backend Operator">Backend Operator</option>
                </select>
              </div>
            </div>

            <Notice notice={reportResult} />
            {reportPeriod === 'CUSTOM' && !(customStartDate && customEndDate) && (
              <div style={{ color: '#64748B', fontSize: '13px' }}>Choose both dates to see the report.</div>
            )}

            {/* Generated Report KPI Summary Grid */}
            {loadingReportData ? (
              <div style={{ padding: '30px', textAlign: 'center', color: '#64748B', fontWeight: 600 }}>
                Loading report...
              </div>
            ) : reportData ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
                  <div style={{ background: '#eff6ff', padding: '16px', borderRadius: '12px', border: '1px solid #bfdbfe' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#1e40af', textTransform: 'uppercase' }}>Applications</span>
                    <h3 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 900, color: '#1d4ed8' }}>
                      {reportData.metrics.total_applications}
                    </h3>
                  </div>

                  <div style={{ background: '#EFF6FF', padding: '16px', borderRadius: '12px', border: '1px solid #BFDBFE' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#1E40AF', textTransform: 'uppercase' }}>Approved</span>
                    <h3 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 900, color: '#1D4ED8' }}>
                      {reportData.metrics.approved_count}
                    </h3>
                  </div>

                  <div style={{ background: '#FEF3C7', padding: '16px', borderRadius: '12px', border: '1px solid #FDE68A' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#92400E', textTransform: 'uppercase' }}>Approved Amount</span>
                    <h3 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 900, color: '#B45309' }}>
                      ₹{Number(reportData.metrics.approved_amount_sum).toLocaleString('en-IN')}
                    </h3>
                  </div>

                  <div style={{ background: '#F8FAFC', padding: '16px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>Target Staff Recipients</span>
                    <h3 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 900, color: '#0F172A' }}>
                      {reportData.targetStaff?.length || 0} Staff
                    </h3>
                  </div>
                </div>

                {reportData.breakdown.length > 0 && (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                      <thead>
                        <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                          {[reportData.heading, 'Total', 'Approved', 'Declined', 'Open'].map((h, i) => (
                            <th key={h} style={{ padding: '10px 14px', textAlign: i ? 'right' : 'left' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {reportData.breakdown.map(row => (
                          <tr key={row.label} style={{ borderBottom: '1px solid #F1F5F9' }}>
                            {[row.label, row.total, row.approved, row.declined, row.open].map((value, i) => (
                              <td key={i} style={{ padding: '10px 14px', textAlign: i ? 'right' : 'left' }}>{value}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {!reportData.templateLinked && (
                  <Notice notice={{ error: true, text: 'The PDF only reaches staff who messaged your number in the last 24 hours. To reach everyone, open Templates, press "Check setup" and submit "staff_report" to Meta. Once it is approved, press "Sync from Meta".' }} />
                )}
                {reportData.staffWithoutMobile.length > 0 && (
                  <div style={{ fontSize: '12.5px', color: '#B45309' }}>No valid mobile number, will be skipped: {reportData.staffWithoutMobile.join(', ')}</div>
                )}

                {/* Target Staff Chips */}
                {reportData.targetStaff && reportData.targetStaff.length > 0 && (
                  <div style={{ background: '#F8FAFC', padding: '14px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#475569', marginBottom: '8px' }}>
                      Target Designation Staff Members ({reportData.targetStaff.length}):
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {reportData.targetStaff.map(st => (
                        <span key={st.id} style={{
                          background: '#FFFFFF', border: '1px solid #CBD5E1', padding: '4px 10px', borderRadius: '20px',
                          fontSize: '12px', color: '#334155', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px'
                        }}>
                          <span>● {st.full_name || st.email}</span>
                          <span style={{ color: '#2563eb', fontSize: '11px' }}>({st.designation || st.role})</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* WhatsApp Message Preview Box */}
                <div style={{
                  background: '#0F172A',
                  color: '#E2E8F0',
                  padding: '18px',
                  borderRadius: '12px',
                  fontFamily: 'monospace',
                  fontSize: '13px',
                  whiteSpace: 'pre-wrap',
                  lineHeight: '1.6',
                  border: '1px solid #1E293B'
                }}>
                  <div style={{ color: '#3b82f6', fontWeight: 800, marginBottom: '8px', fontFamily: 'sans-serif', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.5px' }}>
                    WhatsApp Broadcast Message Preview
                  </div>
                  {reportData.summaryText}
                </div>
              </div>
            ) : null}
          </div>

          {/* Delivery Stats & Compliance Breakdown */}
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '20px' }}>
            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 800, color: '#334155' }}>
                WhatsApp Delivery Performance
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
                    <span>Delivered ({metrics?.lifetime?.delivered || 0})</span>
                    <span>{percentOf(metrics?.lifetime?.delivered, metrics?.lifetime?.total)}%</span>
                  </div>
                  <div style={{ width: '100%', height: '8px', background: '#E2E8F0', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ width: `${percentOf(metrics?.lifetime?.delivered, metrics?.lifetime?.total)}%`, height: '100%', background: '#2563eb' }} />
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
                    <span>Read ({metrics?.lifetime?.read || 0})</span>
                    <span>{percentOf(metrics?.lifetime?.read, metrics?.lifetime?.total)}%</span>
                  </div>
                  <div style={{ width: '100%', height: '8px', background: '#E2E8F0', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ width: `${percentOf(metrics?.lifetime?.read, metrics?.lifetime?.total)}%`, height: '100%', background: '#3b82f6' }} />
                  </div>
                </div>
              </div>
            </div>

            <div style={{ background: '#FFFFFF', padding: '20px', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 800, color: '#334155' }}>
                What staff receive
              </h4>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748B', lineHeight: '1.6' }}>
                Each person gets a short message followed by the report as a PDF. Every message is recorded in the Audit Log with its delivery status.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 5: WEBHOOKS & DIAGNOSTICS ── */}
      {activeTab === 'webhooks' && (
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px'
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>
              Meta Webhook Connectivity & Inbound Event Stream
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
              Real-time delivery status notifications from {settings?.provider === 'msg91' ? 'MSG91' : 'Meta WhatsApp Cloud API'}
            </p>
          </div>

          <div style={{ background: '#0F172A', color: '#F8FAFC', padding: '16px 20px', borderRadius: '12px', fontFamily: 'monospace', fontSize: '12.5px' }}>
            {settings?.provider === 'msg91' ? <>
              <div style={{ color: '#3b82f6', fontWeight: 700, marginBottom: '6px' }}>Enter these in MSG91 → WhatsApp → Webhook (New) → Create Webhook</div>
              <div>Webhook URL: {getApiV1Url()}/whatsapp/msg91-webhook</div>
              <div>Content type: JSON</div>
              <div>Custom header: x-webhook-secret = the MSG91_WEBHOOK_SECRET value set on the server</div>
              <div>Events: sent, delivered, read, failed, and inbound messages</div>
            </> : <>
            <div style={{ color: '#3b82f6', fontWeight: 700, marginBottom: '6px' }}>Enter these in Meta App Dashboard → WhatsApp → Configuration</div>
            <div>Webhook URL: {getApiV1Url()}/whatsapp/webhook</div>
            <div>Verify Token: {settings?.verifyToken || '...'}</div>
            <div>Subscribe to: messages</div>
            {settings && !settings.has_app_secret && <div style={{ color: '#FCA5A5' }}>No App Secret is saved, so delivery updates are refused. Add it in Settings.</div>}
            </>}
            <div>Last Inbound Webhook: {metrics?.config?.lastWebhookAt ? new Date(metrics?.config?.lastWebhookAt).toLocaleString() : 'None received yet'}</div>
          </div>

          {/* Recent Webhook Events */}
          <div>
            <h4 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 800, color: '#334155' }}>
              Recent Webhook Delivery Events
            </h4>
            {loadingLogs ? (
              <div style={{ padding: '20px', color: '#64748B' }}>Loading webhook events...</div>
            ) : webhookLogs.length === 0 ? (
              <div style={{ padding: '20px', background: '#F8FAFC', borderRadius: '10px', color: '#64748B', fontSize: '13px' }}>
                No delivery events recorded yet. Send a test WhatsApp message to observe live webhook events.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {webhookLogs.map(log => (
                  <div key={log.id} style={{
                    padding: '10px 14px', background: '#F8FAFC', border: '1px solid #E2E8F0',
                    borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      {getStatusBadge(log.event_type)}
                      <span>Recipient: <strong>{log.recipient_name || 'Customer'}</strong> ({log.recipient_mobile || '-'})</span>
                      <span style={{ color: '#64748B' }}>• {log.template_name}</span>
                    </div>
                    <span style={{ color: '#94A3B8', fontSize: '11.5px' }}>
                      {log.created_at ? new Date(log.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 6: SETTINGS ── */}
      {activeTab === 'settings' && (
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px'
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>
              WhatsApp Business API Configuration
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' }}>
              Configure Meta Cloud API credentials and official business identifiers
            </p>
          </div>

          {settings?.provider === 'msg91' && (
            <Notice notice={{ text: 'Messages are sent through MSG91. The Meta IDs, tokens and verify token below are not used.' }} />
          )}
          {settings?.envManaged?.length > 0 && (
            <Notice notice={{ text: `Set on the server and not editable here: ${settings.envManaged.map(k => k.replace(/_/g, ' ')).join(', ')}.` }} />
          )}
          {loadingSettings && !settings && <div style={{ color: '#64748B', fontSize: '13px' }}>Loading settings...</div>}

          <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '650px', width: '100%' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                Business Display Name
              </label>
              <input
                type="text"
                disabled={settings?.envManaged?.includes('business_name')}
                value={settingsForm.business_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, business_name: e.target.value })}
                style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Official Phone Number
                </label>
                <input
                  type="text"
                  disabled={settings?.envManaged?.includes('phone_number')}
                value={settingsForm.phone_number}
                  onChange={(e) => setSettingsForm({ ...settingsForm, phone_number: e.target.value })}
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Phone Number ID
                </label>
                <input
                  type="text"
                  disabled={settings?.envManaged?.includes('phone_number_id')}
                value={settingsForm.phone_number_id}
                  onChange={(e) => setSettingsForm({ ...settingsForm, phone_number_id: e.target.value })}
                  placeholder="e.g. 109283746592817"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  WhatsApp Business Account (WABA) ID
                </label>
                <input
                  type="text"
                  disabled={settings?.envManaged?.includes('waba_id')}
                value={settingsForm.waba_id}
                  onChange={(e) => setSettingsForm({ ...settingsForm, waba_id: e.target.value })}
                  placeholder="e.g. 293847561029384"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Meta App ID
                </label>
                <input
                  type="text"
                  disabled={settings?.envManaged?.includes('meta_app_id')}
                value={settingsForm.meta_app_id}
                  onChange={(e) => setSettingsForm({ ...settingsForm, meta_app_id: e.target.value })}
                  placeholder="e.g. 987654321098765"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                />
              </div>
            </div>

            {/* Meta credentials: masked on read */}
            <div style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '13.5px', color: '#1e3a8a' }}>Meta Access Credentials</div>
                  <div style={{ fontSize: '12px', color: '#1d4ed8' }}>
                    Paste your Meta access token to send real messages.
                    {settings?.has_access_token && (
                      <span> Saved token ends in <strong>••••{settings.access_token_last4}</strong> — leave blank to keep it.</span>
                    )}
                  </div>
                </div>
                <span style={{
                  background: settings?.isLive ? '#dbeafe' : '#FEF3C7',
                  color: settings?.isLive ? '#1d4ed8' : '#D97706',
                  padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 800, whiteSpace: 'nowrap'
                }}>
                  {settings?.isLive ? '● Live' : '● Not live'}
                </span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Access Token (Meta System User / Permanent Token)
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  disabled={settings?.envManaged?.includes('access_token')}
                value={settingsForm.access_token}
                  onChange={(e) => setSettingsForm({ ...settingsForm, access_token: e.target.value })}
                  placeholder={settings?.has_access_token ? `Saved ••••${settings.access_token_last4} — enter new to replace` : 'EAAxxxxx...'}
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                    App Secret {settings?.has_app_secret && <span style={{ color: '#64748B', fontWeight: 600 }}>(saved ••••{settings.app_secret_last4})</span>}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={settings?.envManaged?.includes('app_secret')}
                value={settingsForm.app_secret}
                    onChange={(e) => setSettingsForm({ ...settingsForm, app_secret: e.target.value })}
                    placeholder="Used to verify webhook signatures"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                    Graph API Version
                  </label>
                  <input
                    type="text"
                    disabled={settings?.envManaged?.includes('api_version')}
                value={settingsForm.api_version}
                    onChange={(e) => setSettingsForm({ ...settingsForm, api_version: e.target.value })}
                    placeholder="e.g. v19.0"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                Webhook Verify Token
              </label>
              <input
                type="text"
                disabled={settings?.envManaged?.includes('webhook_verify_token')}
                value={settingsForm.webhook_verify_token}
                onChange={(e) => setSettingsForm({ ...settingsForm, webhook_verify_token: e.target.value })}
                style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13.5px', boxSizing: 'border-box' }}
              />
            </div>

            {/* Mock Mode Switch */}
            <div style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '10px',
              padding: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A' }}>Test Mode</div>
                <div style={{ fontSize: '12px', color: '#64748B' }}>
                  When on, messages are recorded in the Audit Log but nothing is sent to anyone.
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Test Mode"
                checked={settingsForm.test_mode}
                onChange={(e) => setSettingsForm({ ...settingsForm, test_mode: e.target.checked })}
                style={{ width: '18px', height: '18px', cursor: 'pointer' }}
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings || !settings}
              style={{
                padding: '12px 24px',
                borderRadius: '10px',
                background: '#2563eb',
                color: '#FFFFFF',
                fontWeight: 800,
                fontSize: '13.5px',
                border: 'none',
                cursor: 'pointer',
                alignSelf: 'flex-start'
              }}
            >
              {savingSettings ? 'Saving...' : 'Save WhatsApp Settings'}
            </button>
          </form>
          <ConnectionCheck />
        </div>
      )}

      {/* Message Details Drawer / Modal */}
      {selectedMessageDetails && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            width: '100%',
            maxWidth: isMobile ? '92vw' : '550px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: isMobile ? '16px' : '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                WhatsApp Message Audit Details
              </h3>
              <button
                onClick={() => setSelectedMessageDetails(null)}
                style={{ background: 'transparent', border: 'none', fontSize: '16px', cursor: 'pointer', color: '#64748B' }}
              >
                <FaTimes />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9', paddingBottom: '6px' }}>
                <span style={{ color: '#64748B' }}>Message ID</span>
                <span style={{ fontWeight: 800 }}>{selectedMessageDetails.message_uuid}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9', paddingBottom: '6px' }}>
                <span style={{ color: '#64748B' }}>Initiated By</span>
                <span style={{ fontWeight: 700 }}>{selectedMessageDetails.sender_name} ({selectedMessageDetails.sender_designation || selectedMessageDetails.sender_role})</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9', paddingBottom: '6px' }}>
                <span style={{ color: '#64748B' }}>Recipient</span>
                <span style={{ fontWeight: 700 }}>{selectedMessageDetails.recipient_name} ({selectedMessageDetails.recipient_mobile})</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9', paddingBottom: '6px' }}>
                <span style={{ color: '#64748B' }}>Meta Message ID</span>
                <span style={{ fontFamily: 'monospace', fontSize: '11.5px' }}>{selectedMessageDetails.meta_message_id || 'N/A'}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9', paddingBottom: '6px' }}>
                <span style={{ color: '#64748B' }}>Status</span>
                <span>{getStatusBadge(selectedMessageDetails.status)}</span>
              </div>

              {selectedMessageDetails.failure_reason && (
                <Notice notice={{ error: true, text: selectedMessageDetails.failure_reason }} />
              )}
              {selectedMessageDetails.document_name && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', borderBottom: '1px solid #F1F5F9', paddingBottom: '6px' }}>
                  <span style={{ color: '#64748B' }}>Attachment</span>
                  <span style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{selectedMessageDetails.document_name}</span>
                </div>
              )}
              {selectedMessageDetails.delivery_events?.length > 0 && (
                <div>
                  <span style={{ color: '#64748B', display: 'block', marginBottom: '6px' }}>Delivery History</span>
                  {selectedMessageDetails.delivery_events.map(ev => (
                    <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                      {getStatusBadge(ev.event_type)}
                      <span style={{ color: '#64748B' }}>{new Date(ev.event_time || ev.created_at).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <span style={{ color: '#64748B', display: 'block', marginBottom: '4px' }}>Message Body Sent</span>
                <div style={{ background: '#ECE5DD', padding: '12px', borderRadius: '8px', border: '1px solid #D1D5DB', whiteSpace: 'pre-line', wordBreak: 'break-word' }}>
                  {selectedMessageDetails.message_body}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Template Modal */}
      {showCreateTemplateModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            width: '100%',
            maxWidth: isMobile ? '92vw' : '560px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: isMobile ? '16px' : '24px',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>Create WhatsApp Template</h3>
              <button onClick={() => setShowCreateTemplateModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
                <FaTimes />
              </button>
            </div>

            <form onSubmit={handleCreateTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Template Name (lowercase with underscores)</label>
                <input
                  type="text"
                  placeholder="e.g. kyc_update_notification"
                  value={newTemplateForm.template_name}
                  onChange={(e) => setNewTemplateForm({ ...newTemplateForm, template_name: e.target.value })}
                  required
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Category</label>
                <select
                  value={newTemplateForm.template_category}
                  onChange={(e) => setNewTemplateForm({ ...newTemplateForm, template_category: e.target.value })}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }}
                >
                  <option value="kyc">KYC Verification</option>
                  <option value="application">Application Lifecycle</option>
                  <option value="lead">Lead & Outreach</option>
                  <option value="qd">Quick Decision (QD)</option>
                  <option value="final_status">Final Status (Approval/Rejection)</option>
                  <option value="payment">Payment & Wallet</option>
                  <option value="marketing">Marketing</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Message Body (Use &#123;&#123;var_name&#125;&#125; for dynamic variables)</label>
                <textarea
                  rows="4"
                  placeholder="Hello {{customer_name}}, your application #{{application_id}} has been updated."
                  value={newTemplateForm.body}
                  onChange={(e) => setNewTemplateForm({ ...newTemplateForm, body: e.target.value })}
                  required
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              {variablesIn(newTemplateForm.body).map(name => (
                <div key={name}>
                  <label htmlFor={`sample-${name}`} style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>Example for {name}</label>
                  <input
                    id={`sample-${name}`}
                    type="text"
                    value={newTemplateForm.samples[name] || ''}
                    onChange={(e) => setNewTemplateForm({ ...newTemplateForm, samples: { ...newTemplateForm.samples, [name]: e.target.value } })}
                    placeholder="Shown to Meta's reviewers"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }}
                  />
                </div>
              ))}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowCreateTemplateModal(false)}
                  style={{ padding: '8px 16px', borderRadius: '8px', background: '#F1F5F9', border: 'none', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ padding: '8px 18px', borderRadius: '8px', background: '#2563eb', color: '#FFFFFF', fontWeight: 700, border: 'none', cursor: 'pointer' }}
                >
                  Save Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reusable Send WhatsApp Modal */}
      <SendWhatsAppModal
        isOpen={showSendModal}
        onClose={() => setShowSendModal(false)}
        recipientMobile={modalInitialData.recipientMobile}
        recipientName={modalInitialData.recipientName}
        applicationId={modalInitialData.applicationId}
        leadId={modalInitialData.leadId}
        customerId={modalInitialData.customerId}
        documentName={modalInitialData.documentName}
        documentUrl={modalInitialData.documentUrl}
        initialVariables={modalInitialData.initialVariables}
        onSuccess={() => {
          fetchDashboardMetrics();
          if (activeTab === 'messages') fetchMessages(1);
        }}
      />
    </div>
  );
}
