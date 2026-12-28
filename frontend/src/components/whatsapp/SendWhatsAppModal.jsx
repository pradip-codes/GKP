import React, { useState, useEffect, useRef } from 'react';
import {
  FaWhatsapp, FaTimes, FaPaperPlane, FaFileAlt, FaCheckCircle, FaExclamationTriangle, FaEye,
  FaSearch, FaSync, FaPaperclip, FaTrash, FaPlusSquare, FaUserTie
} from 'react-icons/fa';
import api from '../../services/api';
import { useAuthStore } from '../../app/store/authStore';

const PERIODS = [
  ['TODAY', 'Today'], ['YESTERDAY', 'Yesterday'], ['THIS_WEEK', 'This Week'],
  ['THIS_MONTH', 'This Month'], ['LAST_MONTH', 'Last Month'], ['CUSTOM', 'Custom']
];
const CONTENT_TYPES = [
  ['REPORT', 'Report'], ['PRODUCT_INFO', 'Product Information'],
  ['APP_INFO', 'Application Information'], ['DOCUMENT', 'Document']
];
const PRODUCT_FIELDS = [
  ['eligibility', 'Eligibility'], ['features', 'Features'], ['fee', 'Fees'],
  ['rate', 'Interest rate'], ['docs', 'Required documents'], ['link', 'Application link']
];
const FILE_TYPES = '.pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png';
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const readable = (value) => String(value || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const formatDate = (value) => value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const formatSize = (bytes) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const toMobile = (value) => String(value || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
const errorText = (err, fallback) => err.response?.data?.message || fallback;

const S = {
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' },
  panel: { background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '14px' },
  label: { display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '4px' },
  input: { width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 600, boxSizing: 'border-box', background: '#FFF', color: '#0F172A' },
  caption: { color: '#64748B', display: 'block', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '2px' },
  chip: { background: '#EFF6FF', color: '#1D4ED8', padding: '3px 8px', borderRadius: '4px', fontWeight: 800, fontSize: '11.5px' },
  primary: { padding: '8px 14px', borderRadius: '6px', background: '#2563EB', color: '#FFFFFF', fontWeight: 800, fontSize: '12.5px', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' },
  secondary: { padding: '6px 10px', borderRadius: '6px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1E40AF', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' },
  notice: { padding: '10px 14px', borderRadius: '8px', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '8px' },
  row: { display: 'flex', flexWrap: 'wrap', gap: '12px' }
};
const WARNING = { ...S.notice, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E' };
const ERROR = { ...S.notice, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' };

function StepTitle({ number, children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
      <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: '#2563EB', color: '#FFF', fontSize: '12px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{number}</div>
      <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>{children}</h4>
    </div>
  );
}

function Choices({ name, options, value, onChange }) {
  return (
    <div style={S.row}>
      {options.map(([id, label]) => (
        <label key={id} style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', color: value === id ? '#2563EB' : '#475569' }}>
          <input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} style={{ accentColor: '#2563EB' }} />
          {label}
        </label>
      ))}
    </div>
  );
}

/** Search box backed by an API list. Ignores answers that arrive after a newer search. */
function SearchPicker({ label, placeholder, url, onSelect, renderItem }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState('idle'); // idle | loading | done | error

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    const timer = setTimeout(async () => {
      setState('loading');
      try {
        const res = await api.get(url, { params: { q: text.trim(), limit: 10 } });
        if (!current) return;
        setItems(res.data?.data || []);
        setState('done');
      } catch {
        if (current) setState('error');
      }
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [text, open, url]);

  const message = { loading: 'Searching...', error: 'Search failed. Please try again.' }[state]
    || (state === 'done' && items.length === 0 ? 'No matches found.' : '');

  return (
    <div style={{ position: 'relative' }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <label style={S.label}>
        {label}
        <span style={{ ...S.input, display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
          <FaSearch color="#64748B" size={13} />
          <input
            type="text"
            value={text}
            placeholder={placeholder}
            onFocus={() => setOpen(true)}
            onChange={(e) => { setText(e.target.value); setOpen(true); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
            style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '13px', fontWeight: 600, color: '#0F172A' }}
          />
        </span>
      </label>
      {open && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px', boxShadow: '0 10px 20px rgba(0,0,0,0.1)', zIndex: 30, maxHeight: '220px', overflowY: 'auto', padding: '4px' }}>
          {message ? <div style={{ padding: '8px 10px', fontSize: '12px', color: '#64748B' }}>{message}</div> : items.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => { onSelect(item); setOpen(false); setText(''); }}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', border: 'none', borderBottom: '1px solid #F1F5F9', background: '#FFF', cursor: 'pointer', fontSize: '12px', color: '#475569' }}
            >
              {renderItem(item)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The Customer Name field: suggests the people the chosen template is meant for. */
function RecipientField({ templateName, value, placeholder, onType, onSelect }) {
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState(null); // { key, label, items } or { key, error }
  const key = `${templateName}|${value.trim()}`;

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const q = value.trim();
        const { data } = (await api.get('/whatsapp/search/template-recipients', { params: { template_name: templateName, q, limit: 15 } })).data;
        if (data.source === 'staff') {
          const staff = (await api.get('/whatsapp/search/staff', { params: { q, limit: 15 } })).data.data;
          data.items = staff.map(s => ({ id: s.id, kind: 'staff', name: s.full_name, mobile_masked: s.mobile_masked, detail: `${s.staff_code} • ${readable(s.designation)}` }));
        }
        if (current) setAnswer({ key, ...data });
      } catch (err) {
        if (current) setAnswer({ key, error: errorText(err, 'Could not load the suggestions.') });
      }
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [open, key, templateName, value]);

  const ready = answer?.key === key;
  const message = !ready ? 'Searching...' : answer.error || (answer.items.length === 0 ? 'No matches found.' : '');
  const hasNoList = ready && !answer.error && !answer.label;

  return (
    <div style={{ position: 'relative', minWidth: 0 }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input
        type="text" value={value} placeholder={placeholder} aria-label="Customer Name" autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => { onType(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Escape') setOpen(false); }}
        style={{ ...S.input, padding: '5px 8px', fontSize: '12px', minWidth: 0 }}
      />
      {open && !hasNoList && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px', boxShadow: '0 10px 20px rgba(0,0,0,0.1)', zIndex: 30, maxHeight: '260px', overflowY: 'auto', padding: '4px' }}>
          {ready && answer.label && <div style={{ padding: '6px 10px', fontSize: '10.5px', fontWeight: 800, color: '#1E40AF', textTransform: 'uppercase' }}>{answer.label}</div>}
          {message ? <div style={{ padding: '8px 10px', fontSize: '12px', color: '#64748B' }}>{message}</div> : answer.items.map(item => (
            <button
              key={item.id} type="button" onClick={() => { onSelect(item); setOpen(false); }}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', border: 'none', borderBottom: '1px solid #F1F5F9', background: '#FFF', cursor: 'pointer', fontSize: '11.5px', color: '#475569' }}
            >
              <strong style={{ color: '#0F172A' }}>{item.name || 'No name'}</strong> • {item.mobile_masked}<br />{item.detail}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const renderStaff = (s) => <><strong style={{ color: '#0F172A' }}>{s.full_name}</strong> — {s.staff_code}<br />{readable(s.designation)} • {s.mobile_masked}</>;

/** Mounted only while open, so every opening starts with a clean form. */
export default function SendWhatsAppModal({ isOpen, ...props }) {
  return isOpen ? <SendWhatsAppForm {...props} /> : null;
}

function SendWhatsAppForm({
  onClose,
  recipientMobile = '',
  recipientName = '',
  applicationId = null,
  leadId = null,
  customerId = null,
  documentName = '',
  documentUrl = '',
  initialTemplateCategory = null,
  initialVariables = null,
  onSuccess = null
}) {
  const user = useAuthStore(state => state.user);
  const userName = user?.full_name || user?.name || user?.email || 'You';

  const [sender, setSender] = useState(null);
  const [recipientCategory, setRecipientCategory] = useState('CUSTOMER');
  const [app, setApp] = useState(null);
  const [recipientStaff, setRecipientStaff] = useState(null);
  const [partner, setPartner] = useState(null); // chosen from a payment or partner template's suggestions
  const [name, setName] = useState(recipientName || '');
  const [mobile, setMobile] = useState(() => toMobile(recipientMobile));

  const [contentType, setContentType] = useState(documentUrl ? 'DOCUMENT' : 'REPORT');
  const [source, setSource] = useState(documentUrl ? 'UPLOAD' : 'EXISTING_REPORT'); // UPLOAD | EXISTING_REPORT | EXTERNAL_LINK
  const [attachment, setAttachment] = useState(documentUrl ? { name: documentName || 'Document', url: documentUrl } : null); // { name, url, key, type, size, report }
  const [linkName, setLinkName] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const [reports, setReports] = useState([]);
  const [reportStaff, setReportStaff] = useState(null);
  const [reportId, setReportId] = useState('APPROVED_APPS');
  const [period, setPeriod] = useState('TODAY');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [format, setFormat] = useState('PDF');

  const [products, setProducts] = useState([]);
  const [product, setProduct] = useState(null);
  const [productFields, setProductFields] = useState(PRODUCT_FIELDS.map(([id]) => id));

  const [templates, setTemplates] = useState([]);
  const [template, setTemplate] = useState(null);
  const [typedVariables, setTypedVariables] = useState(initialVariables || {}); // what the user typed over the automatic values

  const [busy, setBusy] = useState(false); // preparing an attachment
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);

  const attachRequest = useRef(0); // increases whenever the attachment choice changes
  const session = useRef(0); // increases when the form closes, so late answers are dropped
  const isAdmin = ['SUPER_ADMIN', 'ADMIN', 'SUB_ADMIN'].includes(String(user?.role || '').toUpperCase());

  const applyApplication = (ctx) => {
    setApp(ctx);
    setName(ctx.customer.name || '');
    setMobile(toMobile(ctx.customer.mobile));
  };

  useEffect(() => {
    const current = ++session.current;
    const load = async (url, apply, failure) => {
      try {
        const res = await api.get(url);
        if (session.current === current) apply(res.data.data);
      } catch (err) {
        if (session.current === current && failure) setErrorMsg(errorText(err, failure));
      }
    };

    load('/whatsapp/sender-info', setSender);
    load('/whatsapp/products-list?limit=500', setProducts);
    load('/whatsapp/templates', (list) => {
      setTemplates(list);
      const category = initialTemplateCategory || (applicationId ? 'kyc' : null);
      setTemplate(list.find(t => t.template_category === category) || list[0] || null);
    }, 'Could not load the WhatsApp templates.');
    if (user?.id) {
      load(`/whatsapp/staff-reports/available/${user.id}`, (data) => {
        setReports(data.reports);
        setReportStaff(data.staff);
      }, 'Could not load the report list.');
    }
    if (applicationId) {
      load(`/whatsapp/recipient-context/application/${encodeURIComponent(applicationId)}`, applyApplication, 'Could not load the application.');
    }
    return () => { session.current += 1; };
    // Runs once, when the form opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Also drops a file still being prepared, so a changed choice never gets the old file.
  const removeAttachment = () => {
    attachRequest.current += 1;
    setAttachment(null);
    setBusy(false);
  };

  const selectApplication = async (item) => {
    const current = session.current;
    setErrorMsg('');
    try {
      const res = await api.get(`/whatsapp/recipient-context/application/${item.id}`);
      if (session.current !== current) return;
      setPartner(null);
      applyApplication(res.data.data);
      setTypedVariables(item.variables || {});
      // A summary of the previous application must not go to this customer
      if (contentType === 'APP_INFO') removeAttachment();
    } catch (err) {
      setErrorMsg(errorText(err, 'Could not load the application.'));
    }
  };

  const selectRecipientStaff = async (item) => {
    const current = session.current;
    setErrorMsg('');
    try {
      const res = await api.get(`/whatsapp/recipient-context/staff/${item.id}`);
      if (session.current !== current) return;
      setPartner(null);
      setRecipientStaff(res.data.data);
      setName(res.data.data.staff.name || '');
      setMobile(toMobile(res.data.data.staff.mobile));
      setTypedVariables({});
    } catch (err) {
      setErrorMsg(errorText(err, 'Could not load the staff member.'));
    }
  };

  const clearRecipient = () => {
    setApp(null);
    setRecipientStaff(null);
    setPartner(null);
    setName('');
    setMobile('');
    setTypedVariables({});
  };

  const changeRecipientCategory = (category) => {
    if (category === recipientCategory) return;
    setRecipientCategory(category);
    clearRecipient();
    if (contentType === 'APP_INFO') { setContentType('REPORT'); removeAttachment(); }
  };

  const selectSuggestion = (item) => {
    if (item.kind === 'staff') {
      changeRecipientCategory('STAFF');
      selectRecipientStaff(item);
      return;
    }
    changeRecipientCategory('CUSTOMER');
    if (item.kind === 'application') {
      selectApplication(item);
      return;
    }
    clearRecipient();
    if (contentType === 'APP_INFO') removeAttachment();
    setPartner(item);
    setName(item.name || '');
    setMobile(toMobile(item.mobile));
    setTypedVariables(item.variables);
  };

  // Typing a new name searches for someone else, so the previous person's number and details must not stay
  const typeRecipientName = (value) => {
    if (app || recipientStaff || partner) {
      clearRecipient();
      if (contentType === 'APP_INFO') removeAttachment();
    }
    setName(value);
  };

  const changeTemplate = (id) => {
    if (partner) clearRecipient(); // its amounts belong to the previous template
    setTemplate(templates.find(t => String(t.id) === id) || null);
  };

  const changeContentType = (type) => {
    setContentType(type);
    setSource(type === 'REPORT' ? 'EXISTING_REPORT' : 'UPLOAD');
    removeAttachment();
  };

  /** Runs a request that produces a stored file and attaches the answer. */
  const attachFrom = async (request, fallback, extra = () => ({})) => {
    const current = ++attachRequest.current;
    setBusy(true);
    setErrorMsg('');
    try {
      const { data: file } = (await request()).data;
      if (attachRequest.current !== current) return;
      setAttachment({ name: file.document_name, url: file.document_url, key: file.document_key, type: file.document_type, size: file.size_bytes, ...extra(file) });
    } catch (err) {
      if (attachRequest.current === current) setErrorMsg(errorText(err, fallback));
    } finally {
      if (attachRequest.current === current) setBusy(false);
    }
  };

  const generateReport = () => {
    if (period === 'CUSTOM' && (!startDate || !endDate)) {
      setErrorMsg('Choose a start date and an end date for the custom period.');
      return;
    }
    removeAttachment();
    attachFrom(() => api.post('/whatsapp/staff-reports/generate', {
      staff_id: reportStaff.id,
      report_type: reportId,
      period,
      start_date: period === 'CUSTOM' ? startDate : undefined,
      end_date: period === 'CUSTOM' ? endDate : undefined,
      format
    }), 'Could not generate the report. Please try again.', (file) => ({ report: file }));
  };

  const uploadFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('The file is larger than 10 MB.');
      return;
    }
    const body = new FormData();
    body.append('file', file);
    attachFrom(() => api.post('/whatsapp/upload-attachment', body, { headers: { 'Content-Type': 'multipart/form-data' } }), 'Could not upload the file.');
  };

  const attachLink = () => {
    let url;
    try { url = new URL(linkUrl.trim()); } catch { url = null; }
    if (url?.protocol !== 'https:') {
      setErrorMsg('Enter a full link that starts with https://');
      return;
    }
    setErrorMsg('');
    setAttachment({ name: linkName.trim() || decodeURIComponent(url.pathname.split('/').pop()) || 'Document', url: url.href });
  };

  const selectProduct = async (id) => {
    const current = session.current;
    removeAttachment();
    setProduct(null);
    if (!id) return;
    try {
      const res = await api.get(`/whatsapp/product-context/${id}`);
      if (session.current === current) setProduct(res.data.data);
    } catch (err) {
      if (session.current === current) setErrorMsg(errorText(err, 'Could not load the product.'));
    }
  };

  // Typed values win, then the recipient, then the chosen product. Nothing is filled with a guess.
  const templateVariables = Array.isArray(template?.variables) ? template.variables : [];
  const known = {
    ...(app?.template_variables || {}),
    ...(recipientStaff?.template_variables || {}),
    ...(contentType === 'PRODUCT_INFO' && product ? product.template_variables : {}),
    ...(attachment ? { document_type: attachment.report?.report_name || attachment.name } : {}),
    recipient_name: name
  };
  const variables = Object.fromEntries(templateVariables.map(key => [
    key, key === 'customer_name' ? name : String(typedVariables[key] ?? known[key] ?? '')
  ]));

  const previewText = templateVariables.reduce(
    (text, key) => text.replace(new RegExp(`{{\\s*${key}\\s*}}`, 'gi'), () => variables[key].trim() || `[${readable(key)}]`),
    template?.body || ''
  );
  const isLinkedToMeta = Boolean(template?.meta_template_name);
  const reportToCustomer = Boolean(attachment?.report) && recipientCategory === 'CUSTOMER';

  const handleSend = async (e) => {
    e.preventDefault();
    const finalMobile = toMobile(mobile);
    const missing = templateVariables.filter(key => !variables[key].trim());
    let problem = '';
    if (!name.trim()) problem = 'Enter the recipient name.';
    else if (!/^[6-9]\d{9}$/.test(finalMobile)) problem = 'Enter a valid 10-digit mobile number.';
    else if (!template) problem = 'Select a template.';
    else if (missing.length) problem = `Fill in: ${missing.map(readable).join(', ')}.`;
    if (problem) {
      setErrorMsg(problem);
      return;
    }
    if (reportToCustomer && !window.confirm(`"${attachment.name}" is an internal report that can list other customers. Send it to customer ${name.trim()}?`)) return;

    setSending(true);
    setErrorMsg('');
    try {
      const res = await api.post('/whatsapp/send-template', {
        template_name: template.template_name,
        recipient_mobile: finalMobile,
        recipient_name: name.trim(),
        recipient_type: partner ? 'PARTNER' : recipientCategory,
        variables,
        document_name: attachment?.name || null,
        document_key: attachment?.key || null,
        document_url: attachment && !attachment.key ? attachment.url : null,
        application_id: app?.application.id || null,
        customer_id: app?.customer.id || (recipientCategory === 'CUSTOMER' ? customerId : null),
        lead_id: recipientCategory === 'CUSTOMER' ? leadId : null
      });
      const message = res.data.data;
      if (message.status === 'FAILED') {
        setErrorMsg(`WhatsApp did not accept the message: ${message.failure_reason || 'unknown reason'}`);
      } else {
        setResult(message);
      }
    } catch (err) {
      setErrorMsg(errorText(err, 'Could not send the WhatsApp message.'));
    } finally {
      setSending(false);
    }
  };

  // The parent may close the form in onSuccess, so it is told only once the result has been read.
  const finish = () => {
    if (result && onSuccess) onSuccess(result);
    onClose();
  };

  const report = attachment?.report;
  const uploadPanel = (
    <div>
      <label style={S.label}>
        Choose a file (PDF, Word, Excel, CSV, JPG or PNG, up to 10 MB)
        <input type="file" accept={FILE_TYPES} onChange={uploadFile} disabled={busy} style={{ ...S.input, marginTop: '4px' }} />
      </label>
      {busy && <div style={{ fontSize: '12px', color: '#64748B' }}>Uploading...</div>}
    </div>
  );
  const linkPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <label style={S.label}>Direct link to the file<input type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://example.com/file.pdf" style={{ ...S.input, marginTop: '4px' }} /></label>
      <label style={S.label}>File name shown to the recipient<input type="text" value={linkName} onChange={(e) => setLinkName(e.target.value)} placeholder="Brochure.pdf" style={{ ...S.input, marginTop: '4px' }} /></label>
      <div style={{ fontSize: '11.5px', color: '#64748B' }}>The link must open the file itself without signing in. A web page cannot be attached.</div>
      <button type="button" onClick={attachLink} style={S.primary}><FaPaperclip /> Attach Link</button>
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
      <div role="dialog" aria-modal="true" aria-label="Official WhatsApp Message" style={{ background: '#FFFFFF', borderRadius: '16px', width: '100%', maxWidth: '1180px', maxHeight: '95vh', overflowY: 'auto', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', fontFamily: "'Inter', system-ui, -apple-system, sans-serif" }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid #E2E8F0', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#25D366', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px', color: '#FFFFFF' }}><FaWhatsapp /></div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>Official WhatsApp Message</h3>
              <p style={{ margin: '1px 0 0', fontSize: '11.5px', color: '#64748B' }}>GharKaPaisa Business Channel • Application Auto-Fetch & Document/Report Sharing</p>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
            <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', padding: '6px 12px', borderRadius: '8px', fontSize: '11.5px', color: '#166534' }}>
              Sending as <strong>{sender?.business_name || 'GharKaPaisa'} Official</strong> <span style={{ color: '#475569' }}>Initiated by {userName}{user?.designation ? ` - ${readable(user.designation)}` : ''}</span>
            </div>
            <div style={{ ...S.chip, display: 'flex', alignItems: 'center', gap: '5px', padding: '6px 12px' }}><FaCheckCircle size={12} /> Audit Logged</div>
            <button type="button" aria-label="Close" onClick={finish} style={{ background: '#F1F5F9', border: 'none', color: '#64748B', width: '30px', height: '30px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><FaTimes /></button>
          </div>
        </div>

        <div style={{ padding: '20px' }}>
          {result ? (
            <div style={{ padding: '40px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
              <FaCheckCircle size={52} color={result.simulated ? '#D97706' : '#16A34A'} />
              <h4 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{result.simulated ? 'Test mode: nothing was sent' : 'WhatsApp accepted the message'}</h4>
              <p style={{ margin: 0, fontSize: '13.5px', color: '#64748B' }}>
                {result.simulated
                  ? 'WhatsApp is not connected on this server, so the message was only logged.'
                  : `Sending to ${result.recipient_mobile}. Delivery status will appear in the message history.`}
              </p>
              {result.attachment_error && <div style={ERROR}><FaExclamationTriangle /> The text was sent but the attachment was not: {result.attachment_error}</div>}
              <button type="button" onClick={finish} style={{ ...S.primary, background: '#059669', padding: '10px 24px' }}>Done</button>
            </div>
          ) : (
            <form onSubmit={handleSend} noValidate>
              <div style={{ ...S.panel, ...S.row, gap: '20px', alignItems: 'center', marginBottom: '16px', fontSize: '12.5px' }}>
                <div><span style={S.caption}>Sender Channel</span><strong>{sender?.business_name || 'GharKaPaisa'} Official Channel</strong></div>
                <div><span style={S.caption}>Sender Number</span><strong style={{ fontFamily: 'monospace' }}>{sender?.phone_number || '—'}</strong></div>
                <div><span style={S.caption}>Message Category</span><span style={S.chip}>{template?.template_category?.toUpperCase() || '—'}</span></div>
                <div><span style={S.caption}>Template Header</span><span style={S.chip}>{template?.header_type === 'DOCUMENT' ? 'Document' : template?.header_content || 'GharKaPaisa'}</span></div>
                {sender && <div style={{ marginLeft: 'auto', fontWeight: 800, color: sender.is_live ? '#059669' : '#B45309' }}>● {sender.is_live ? 'Official Business Number Gateway' : 'Test mode: WhatsApp not connected'}</div>}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', alignItems: 'flex-start' }}>
                <div style={{ flex: '3 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '18px' }}>

                  <div style={S.card}>
                    <StepTitle number={1}>Select Recipient</StepTitle>
                    <div style={{ marginBottom: '14px' }}>
                      <Choices name="recipientCategory" options={[['CUSTOMER', 'Customer (Application)'], ['STAFF', 'Staff (Team Member)']]} value={recipientCategory} onChange={changeRecipientCategory} />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {recipientCategory === 'CUSTOMER' ? (
                        <SearchPicker
                          label="Search Application #, Customer Name, Mobile Number"
                          placeholder="Type to search applications"
                          url="/whatsapp/search/applications"
                          onSelect={selectApplication}
                          renderItem={(a) => <><strong style={{ color: '#0F172A' }}>{a.app_number}</strong> • {readable(a.status)}<br />{a.customer_name} • {a.customer_mobile_masked}</>}
                        />
                      ) : (
                        <SearchPicker label="Search Staff Name, Code, Mobile Number" placeholder="Type to search staff" url="/whatsapp/search/staff" onSelect={selectRecipientStaff} renderItem={renderStaff} />
                      )}

                      {recipientStaff && (
                        <div style={{ ...S.notice, background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E3A8A' }}>
                          <FaUserTie /> <span><strong>{recipientStaff.staff.name}</strong> — {recipientStaff.staff.staff_code} • {readable(recipientStaff.staff.designation)}</span>
                        </div>
                      )}

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                        <label style={S.label}>Recipient Name *<input type="text" value={name} onChange={(e) => setName(e.target.value)} style={{ ...S.input, marginTop: '4px' }} /></label>
                        <label style={S.label}>Recipient Mobile Number *<input type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-digit mobile number" style={{ ...S.input, marginTop: '4px' }} /></label>
                      </div>

                      {app && (
                        <div style={{ ...S.panel, padding: '10px 14px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                            <span style={{ ...S.caption, color: '#2563EB' }}>Selected Application Details</span>
                            <button type="button" onClick={() => { clearRecipient(); if (contentType === 'APP_INFO') removeAttachment(); }} style={S.secondary}>Clear</button>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px', fontSize: '11.5px' }}>
                            {[
                              ['Application ID', app.application.application_number],
                              ['Customer Name', app.customer.name],
                              ['Mobile Number', app.customer.mobile_masked],
                              ['Current Status', readable(app.application.status)],
                              ['Product', app.product.name],
                              ['Applied On', formatDate(app.application.created_at)]
                            ].map(([label, value]) => (
                              <div key={label}><div style={{ color: '#64748B', fontSize: '10.5px' }}>{label}</div><strong style={{ color: '#0F172A', wordBreak: 'break-word' }}>{value || '—'}</strong></div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={S.card}>
                    <StepTitle number={2}>Share Content / Attachment (optional)</StepTitle>
                    <div style={{ marginBottom: '14px' }}>
                      <Choices name="contentType" options={CONTENT_TYPES.filter(([id]) => id !== 'APP_INFO' || recipientCategory === 'CUSTOMER')} value={contentType} onChange={changeContentType} />
                    </div>

                    <div style={{ ...S.panel, display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {(contentType === 'REPORT' || contentType === 'DOCUMENT') && (
                        <Choices
                          name="source"
                          options={[['UPLOAD', 'Upload Document'], ...(contentType === 'REPORT' ? [['EXISTING_REPORT', 'Select Existing Report']] : []), ['EXTERNAL_LINK', 'External Document Link']]}
                          value={source}
                          onChange={(value) => { setSource(value); removeAttachment(); }}
                        />
                      )}

                      {contentType === 'REPORT' && source === 'EXISTING_REPORT' && (
                        <>
                          {isAdmin && <SearchPicker label="Select Staff *" placeholder="Type to change the staff member" url="/whatsapp/search/staff" onSelect={(s) => { setReportStaff(s); removeAttachment(); }} renderItem={renderStaff} />}
                          <div style={{ fontSize: '12px' }}>Report for: <strong>{reportStaff ? `${reportStaff.full_name} — ${reportStaff.staff_code}` : 'not selected'}</strong></div>
                          <label style={S.label}>Select Report *
                            <select
                              value={reportId}
                              onChange={(e) => {
                                setReportId(e.target.value);
                                setPeriod(reports.find(r => r.id === e.target.value)?.default_period || 'TODAY');
                                removeAttachment();
                              }}
                              style={{ ...S.input, marginTop: '4px' }}
                            >
                              {reports.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                            </select>
                          </label>
                          <div><span style={S.label}>Report Period *</span><Choices name="period" options={PERIODS} value={period} onChange={(v) => { setPeriod(v); removeAttachment(); }} /></div>
                          {period === 'CUSTOM' && (
                            <div style={S.row}>
                              <label style={S.label}>From<input type="date" value={startDate} max={endDate || undefined} onChange={(e) => { setStartDate(e.target.value); removeAttachment(); }} style={{ ...S.input, marginTop: '4px' }} /></label>
                              <label style={S.label}>To<input type="date" value={endDate} min={startDate || undefined} onChange={(e) => { setEndDate(e.target.value); removeAttachment(); }} style={{ ...S.input, marginTop: '4px' }} /></label>
                            </div>
                          )}
                          <div><span style={S.label}>Report Format *</span><Choices name="format" options={[['PDF', 'PDF'], ['EXCEL', 'EXCEL'], ['CSV', 'CSV']]} value={format} onChange={(v) => { setFormat(v); removeAttachment(); }} /></div>
                          <button type="button" onClick={generateReport} disabled={busy || !reportStaff || reports.length === 0} style={{ ...S.primary, opacity: busy || !reportStaff ? 0.6 : 1 }}>
                            {busy ? <FaSync className="fa-spin" /> : <FaPlusSquare />} {busy ? 'Generating...' : 'Generate Report'}
                          </button>
                        </>
                      )}

                      {contentType === 'PRODUCT_INFO' && (
                        <>
                          <label style={S.label}>Select Product *
                            <select value={product?.id || ''} onChange={(e) => selectProduct(e.target.value)} style={{ ...S.input, marginTop: '4px' }}>
                              <option value="">Select a product</option>
                              {products.map(p => <option key={p.id} value={p.id}>{[p.bank_name, p.product_name].filter(Boolean).join(' - ')}</option>)}
                            </select>
                          </label>
                          <div style={S.row}>
                            {PRODUCT_FIELDS.map(([id, label]) => (
                              <label key={id} style={{ fontSize: '12px', fontWeight: 600, display: 'flex', gap: '5px', alignItems: 'center' }}>
                                <input type="checkbox" checked={productFields.includes(id)} onChange={(e) => { setProductFields(prev => e.target.checked ? [...prev, id] : prev.filter(f => f !== id)); removeAttachment(); }} />
                                {label}
                              </label>
                            ))}
                          </div>
                          <button type="button" disabled={!product || busy} onClick={() => attachFrom(() => api.post('/whatsapp/generate-product-info-doc', { product_id: product.id, fields: productFields }), 'Could not create the product document.')} style={{ ...S.primary, opacity: !product || busy ? 0.6 : 1 }}>
                            {busy ? <FaSync className="fa-spin" /> : <FaPlusSquare />} Create Product PDF
                          </button>
                        </>
                      )}

                      {contentType === 'APP_INFO' && (
                        <button type="button" disabled={!app || busy} onClick={() => attachFrom(() => api.post('/whatsapp/generate-application-info-doc', { application_id: app.application.id }), 'Could not create the application summary.')} style={{ ...S.primary, opacity: !app || busy ? 0.6 : 1 }}>
                          {busy ? <FaSync className="fa-spin" /> : <FaPlusSquare />} {app ? `Create Summary PDF for ${app.application.application_number}` : 'Select an application first'}
                        </button>
                      )}

                      {(contentType === 'REPORT' || contentType === 'DOCUMENT') && source === 'UPLOAD' && uploadPanel}
                      {(contentType === 'REPORT' || contentType === 'DOCUMENT') && source === 'EXTERNAL_LINK' && linkPanel}

                      {attachment && (
                        <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '12px', fontSize: '12px' }}>
                          <div style={{ ...S.caption, color: '#C2410C' }}>Attached</div>
                          <strong style={{ fontSize: '13px', wordBreak: 'break-word' }}>{attachment.name}</strong>
                          {report && (
                            <div style={{ marginTop: '6px', lineHeight: 1.6, color: '#475569' }}>
                              Staff: <strong>{report.staff_name}</strong> {report.staff_code} • {report.staff_designation}<br />
                              Date: <strong>{report.period_display}</strong><br />
                              Records: <strong>{report.record_count} {report.record_count === 1 ? 'Application' : 'Applications'}</strong><br />
                              Format: <strong>{report.format}</strong>
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                            {attachment.url.startsWith('https:') && <button type="button" onClick={() => window.open(attachment.url, '_blank', 'noopener')} style={S.secondary}><FaEye size={11} /> Preview</button>}
                            <button type="button" onClick={removeAttachment} style={{ ...S.secondary, borderColor: '#FCA5A5', background: '#FEF2F2', color: '#991B1B' }}><FaTrash size={10} /> Remove</button>
                          </div>
                        </div>
                      )}
                      {reportToCustomer && <div style={WARNING}><FaExclamationTriangle /> This internal report can list other customers, and the recipient is a customer.</div>}
                    </div>
                  </div>
                </div>

                <div style={{ flex: '2 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  <div style={S.card}>
                    <StepTitle number={3}>Select WhatsApp Template</StepTitle>
                    <select aria-label="WhatsApp template" value={template?.id || ''} onChange={(e) => changeTemplate(e.target.value)} style={S.input}>
                      {templates.length === 0 && <option value="">No templates available</option>}
                      {templates.map(t => <option key={t.id} value={t.id}>[{t.template_category.toUpperCase()}] {t.template_name.replace(/_/g, ' ')}</option>)}
                    </select>

                    {template && !isLinkedToMeta && (
                      <div style={{ ...WARNING, marginTop: '10px', fontSize: '11.5px' }}>
                        <FaExclamationTriangle style={{ flexShrink: 0 }} /> Not linked to an approved Meta template. It only reaches people who messaged this number in the last 24 hours.
                      </div>
                    )}
                    {isLinkedToMeta && attachment && template.header_type !== 'DOCUMENT' && (
                      <div style={{ ...WARNING, marginTop: '10px', fontSize: '11.5px' }}>
                        <FaExclamationTriangle style={{ flexShrink: 0 }} /> The attachment goes as a separate message, which only reaches people who messaged this number in the last 24 hours.
                      </div>
                    )}

                    {templateVariables.length > 0 && (
                      <div style={{ marginTop: '12px', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#1E40AF' }}>Template Variables (filled from the application or report)</div>
                        {templateVariables.includes('customer_name') && (
                          <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: '#475569' }}>
                            <span>Customer Name</span>
                            <RecipientField key={template.id} templateName={template.template_name} value={name} placeholder="Click to see suggestions" onType={typeRecipientName} onSelect={selectSuggestion} />
                          </div>
                        )}
                        {templateVariables.filter(key => key !== 'customer_name').map(key => (
                          <label key={key} style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: '#475569' }}>
                            {readable(key)}
                            <input
                              type="text"
                              value={variables[key]}
                              placeholder={template.sample_values?.[key] ? `e.g. ${template.sample_values[key]}` : ''}
                              onChange={(e) => setTypedVariables(prev => ({ ...prev, [key]: e.target.value }))}
                              style={{ ...S.input, padding: '5px 8px', fontSize: '12px', minWidth: 0 }}
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={S.panel}>
                    <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0F172A', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}><FaWhatsapp color="#25D366" size={14} /> Live WhatsApp Message Preview</div>
                    <div style={{ background: '#EFEAE2', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ background: '#FFFFFF', borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px', color: '#111827', lineHeight: 1.45, whiteSpace: 'pre-line', wordBreak: 'break-word' }}>{previewText || 'Select a template to see the message.'}</div>
                      {attachment && (
                        <div style={{ background: '#FFFFFF', borderRadius: '8px', padding: '8px 10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FaFileAlt color="#DC2626" size={18} style={{ flexShrink: 0 }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '11.5px', fontWeight: 800, wordBreak: 'break-word' }}>{attachment.name}</div>
                            <div style={{ fontSize: '10px', color: '#64748B' }}>{[attachment.size && formatSize(attachment.size), attachment.type].filter(Boolean).join(' • ')}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {errorMsg && <div role="alert" style={{ ...ERROR, marginTop: '16px' }}><FaExclamationTriangle /> <span>{errorMsg}</span></div>}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px', paddingTop: '14px', borderTop: '1px solid #E2E8F0' }}>
                <button type="button" onClick={finish} disabled={sending} style={{ ...S.primary, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#475569' }}>Cancel</button>
                <button type="submit" disabled={sending || busy} style={{ ...S.primary, padding: '9px 22px', background: sending || busy ? '#9CA3AF' : '#059669' }}>
                  {sending ? <><FaSync className="fa-spin" /> Sending...</> : <><FaPaperPlane /> Send WhatsApp</>}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
