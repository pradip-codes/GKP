import { useCallback, useEffect, useState } from 'react';
import { FaPlus, FaSync } from 'react-icons/fa';
import api from '../../../services/api';
import { EmptyRow, Modal, Notice, Table } from './WhatsAppParts';
import { errorText, useAction, useUi } from './whatsappUi';

const EMPTY_TEMPLATE = { template_name: '', template_category: 'kyc', body: '', samples: {}, footer: 'GharKaPaisa' };
const CATEGORIES = [
  ['kyc', 'KYC'], ['application', 'Application'], ['lead', 'Lead'], ['qd', 'Quick Decision (QD)'],
  ['final_status', 'Final Status'], ['payment', 'Payment & Wallet'], ['marketing', 'Marketing']
];
const categoryName = (id) => CATEGORIES.find(([key]) => key === id)?.[1] || String(id || '').replace(/_/g, ' ');
const templateTitle = (name) => String(name || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const variablesIn = (body) => [...new Set([...body.matchAll(/{{\s*(\w+)\s*}}/g)].map(m => m[1]))];
const TEMPLATE_STATES = { APPROVED: 'Approved', PENDING: 'Waiting for approval', MISSING: 'Not submitted', REJECTED: 'Rejected' };

/** Whether a template reaches people who have not messaged us, in one short text. */
function stateOf(t) {
  if (t.status !== 'APPROVED') return { good: false, text: t.status === 'DISABLED' ? 'Turned off' : t.status };
  if (t.meta_status === 'PENDING') return { good: false, text: 'Waiting for approval' };
  if (t.meta_template_name && t.meta_status === 'APPROVED') return { good: true, text: 'Ready to send' };
  if (t.meta_status && t.meta_status !== 'APPROVED') return { good: false, text: t.meta_status.toLowerCase() };
  return { good: false, text: 'Not synced' };
}

function StateBadge({ template }) {
  const { C, pill } = useUi();
  const state = stateOf(template);
  return <span style={pill(state.good ? C.green : C.gold)}>{state.text}</span>;
}

// Links a template by hand. Syncing normally does this.
function LinkForm({ template, onSaved }) {
  const { field, row, button, hint } = useUi();
  const [form, setForm] = useState({
    meta_template_name: template.meta_template_name || '', language: template.language || 'en', header_type: template.header_type === 'DOCUMENT' ? 'DOCUMENT' : 'TEXT'
  });
  const { busy, notice, run } = useAction();
  const change = (key) => (e) => setForm(prev => ({ ...prev, [key]: e.target.value }));
  const save = (e) => {
    e.preventDefault();
    run('save', async () => {
      const res = await api.patch(`/whatsapp/templates/${template.id}/meta`, form);
      onSaved(res.data.data);
      return res.data.message;
    }, 'Could not save the link.');
  };
  return (
    <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
      <p style={hint}>Only needed when the approved template has another name. Its variables must be in this order: {(template.variables || []).join(', ') || 'none'}.</p>
      <div style={row}>
        <input aria-label="Approved template name" value={form.meta_template_name} onChange={change('meta_template_name')} placeholder="Approved template name" style={{ ...field, flex: '1 1 160px' }} />
        <input aria-label="Language code" value={form.language} onChange={change('language')} style={{ ...field, width: '70px' }} />
        <select aria-label="Header type" value={form.header_type} onChange={change('header_type')} style={field}>
          <option value="TEXT">No document</option>
          <option value="DOCUMENT">Carries a document</option>
        </select>
        <button type="submit" disabled={Boolean(busy)} style={button(true)}>{busy ? 'Saving...' : 'Save'}</button>
      </div>
      <Notice notice={notice} />
    </form>
  );
}

function TemplateDetails({ template, onSaved, onClose }) {
  const { C, field, row, button, line } = useUi();
  const [category, setCategory] = useState(['marketing', 'lead'].includes(template.template_category) ? 'MARKETING' : 'UTILITY');
  const [withDocument, setWithDocument] = useState(template.header_type === 'DOCUMENT' || ['staff_report', 'document_shared'].includes(template.template_name));
  const { busy, notice, run } = useAction();
  const active = template.status === 'APPROVED';

  const submit = () => run('submit', async () => {
    const res = await api.post(`/whatsapp/templates/${template.id}/submit`, { category, with_document: withDocument });
    onSaved(res.data.data);
    return 'Sent for approval. Press "Sync templates" later to start using it.';
  }, 'Could not submit the template.');
  const toggle = () => run('status', async () => {
    const res = await api.patch(`/whatsapp/templates/${template.id}/status`, { status: active ? 'DISABLED' : 'APPROVED' });
    onSaved(res.data.data);
    return active ? 'Turned off. It can no longer be sent.' : 'Turned on.';
  }, 'Could not change the template.');

  return (
    <Modal title={templateTitle(template.template_name)} onClose={onClose}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div style={row}><StateBadge template={template} /><span style={{ color: C.textLight }}>{categoryName(template.template_category)}{template.header_type === 'DOCUMENT' ? ' • carries a document' : ''}</span></div>
        <button type="button" onClick={toggle} disabled={Boolean(busy)} style={button(false)}>{busy === 'status' ? 'Saving...' : active ? 'Turn off' : 'Turn on'}</button>
      </div>
      <Notice notice={notice} />
      {template.meta_reason && <Notice notice={{ error: true, text: template.meta_reason }} />}
      <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '8px', border: line, whiteSpace: 'pre-line', overflowWrap: 'anywhere', lineHeight: 1.5 }}>
        {template.body}
        {template.footer && <div style={{ color: C.textLight, fontSize: '12px', marginTop: '6px' }}>{template.footer}</div>}
      </div>
      {!['PENDING', 'APPROVED'].includes(template.meta_status) && (
        <div style={row}>
          <select aria-label="Type" value={category} onChange={e => setCategory(e.target.value)} style={field}>
            <option value="UTILITY">Service message</option>
            <option value="MARKETING">Marketing</option>
          </select>
          <label><input type="checkbox" checked={withDocument} onChange={e => setWithDocument(e.target.checked)} /> Carries a PDF</label>
          <button type="button" onClick={submit} disabled={Boolean(busy)} style={button(true)}>{busy === 'submit' ? 'Submitting...' : 'Submit for approval'}</button>
        </div>
      )}
      <details>
        <summary style={{ cursor: 'pointer', color: C.textMid, fontWeight: 700 }}>Advanced: link by hand</summary>
        <LinkForm template={template} onSaved={onSaved} />
      </details>
    </Modal>
  );
}

function CreateTemplate({ onCreated, onClose }) {
  const { field, row, label, button } = useUi();
  const [form, setForm] = useState(EMPTY_TEMPLATE);
  const { busy, notice, run } = useAction();
  const variables = variablesIn(form.body);
  const set = (key) => (e) => setForm(prev => ({ ...prev, [key]: e.target.value }));
  const save = (e) => {
    e.preventDefault();
    run('save', async () => {
      const { samples, ...fields } = form;
      const res = await api.post('/whatsapp/templates', {
        ...fields, variables, sample_values: Object.fromEntries(variables.filter(v => samples[v]).map(v => [v, samples[v]]))
      });
      onCreated(res.data.data);
    }, 'Could not create the template.');
  };
  return (
    <Modal title="Create Template" onClose={onClose}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <label style={label}>Name (small letters and underscores)<input required value={form.template_name} onChange={set('template_name')} placeholder="kyc_update_notification" style={field} /></label>
        <label style={label}>Category<select value={form.template_category} onChange={set('template_category')} style={field}>{CATEGORIES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        <label style={label}>Message (write details as {'{{customer_name}}'})<textarea required rows="4" value={form.body} onChange={set('body')} placeholder="Hello {{customer_name}}, your application {{application_id}} has been updated." style={field} /></label>
        {variables.map(name => (
          <label key={name} style={label}>Example for {name.replace(/_/g, ' ')}
            <input value={form.samples[name] || ''} onChange={e => setForm(prev => ({ ...prev, samples: { ...prev.samples, [name]: e.target.value } }))} placeholder="Shown to WhatsApp's reviewers" style={field} />
          </label>
        ))}
        <Notice notice={notice} />
        <div style={{ ...row, justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose} style={button(false)}>Cancel</button>
          <button type="submit" disabled={Boolean(busy)} style={button(true)}>{busy ? 'Saving...' : 'Save Template'}</button>
        </div>
      </form>
    </Modal>
  );
}

function SetupStatus({ status, busy, onSubmitMissing }) {
  const { C, cell, line, pill, button, row } = useUi();
  const missing = status.templates.filter(t => t.status === 'MISSING');
  const appMissing = status.checks.some(c => c.label === 'Delivery updates and replies' && !c.ok);
  const rows = [
    ...status.checks.map(c => ({ key: c.label, name: c.label, ok: c.ok, state: c.ok ? 'OK' : 'Fix', detail: c.detail })),
    ...status.templates.filter(t => t.status !== 'APPROVED' || t.reason).map(t => ({
      key: t.name, name: templateTitle(t.name), ok: false, state: t.reason ? 'Fix' : TEMPLATE_STATES[t.status] || t.status.toLowerCase(), detail: t.reason ? `${t.purpose}: ${t.reason}` : t.purpose
    }))
  ];
  return (
    <>
      <Notice notice={{ text: status.ready ? 'Everything is ready.' : `${status.templates.filter(t => t.status === 'APPROVED' && !t.reason).length} of ${status.templates.length} templates are ready. The points below need attention.` }} />
      <Table columns={['Check', 'Result', 'Details']}>
        {rows.map(r => (
          <tr key={r.key} style={{ borderBottom: line }}>
            <td style={{ ...cell, fontWeight: 700 }}>{r.name}</td>
            <td style={cell}><span style={pill(r.ok ? C.green : C.red)}>{r.state}</span></td>
            <td style={{ ...cell, color: C.textMid, overflowWrap: 'anywhere' }}>{r.detail}</td>
          </tr>
        ))}
      </Table>
      {status.connected && (missing.length > 0 || appMissing) && (
        <div style={row}><button type="button" onClick={onSubmitMissing} disabled={Boolean(busy)} style={button(true)}>
          {busy === 'setup' ? 'Working...' : missing.length ? `Submit ${missing.length} missing template${missing.length > 1 ? 's' : ''}` : 'Connect app'}
        </button></div>
      )}
    </>
  );
}

export default function TemplatesPanel() {
  const { C, card, field, cell, row, line, button, heading, hint } = useUi();
  const [templates, setTemplates] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [selectedId, setSelectedId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState(null);
  const { busy, notice, setNotice, run } = useAction();

  const load = useCallback(() => api.get('/whatsapp/templates')
    .then(res => setTemplates(res.data.data || []))
    .catch(err => { setTemplates(prev => prev || []); setNotice({ error: true, text: errorText(err, 'Could not load the templates.') }); }), [setNotice]);
  useEffect(() => { load(); }, [load]);

  const sync = () => run('sync', async () => {
    const { data } = (await api.post('/whatsapp/templates/sync')).data;
    await load();
    return [`${data.linked} ready, ${data.waiting} waiting for approval, ${data.not_in_meta} not found.`, ...data.problems].join('\n');
  }, 'Could not sync the templates.');
  const check = () => run('check', async () => { setStatus((await api.get('/whatsapp/meta-setup')).data.data); }, 'Could not check the setup.');
  const submitMissing = () => run('setup', async () => {
    const { data } = (await api.post('/whatsapp/meta-setup', {}, { timeout: 120000 })).data;
    setStatus(data.status);
    await load();
    return [...data.done.map(d => `✓ ${d}`), ...data.problems.map(p => `✕ ${p}`)].join('\n');
  }, 'Could not finish the setup.');

  const shown = (templates || []).filter(t => (category === 'ALL' || t.template_category === category)
    && t.template_name.replace(/_/g, ' ').toLowerCase().includes(search.trim().replace(/_/g, ' ').toLowerCase()));
  const selected = templates?.find(t => t.id === selectedId);
  const replace = (updated) => setTemplates(prev => prev.map(t => (t.id === updated.id ? { ...t, ...updated } : t)));

  return (
    <div style={card}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div>
          <h3 style={heading}>Templates{templates ? ` (${templates.filter(t => stateOf(t).good).length} of ${templates.length} ready)` : ''}</h3>
          <p style={hint}>Press Sync after a template is approved. Only synced templates reach everyone.</p>
        </div>
        <div style={row}>
          <button type="button" onClick={check} disabled={Boolean(busy)} style={button(false)}>{busy === 'check' ? 'Checking...' : 'Check setup'}</button>
          <button type="button" onClick={() => setCreating(true)} style={button(false)}><FaPlus size={11} /> Create</button>
          <button type="button" onClick={sync} disabled={Boolean(busy)} style={button(true)}><FaSync size={11} /> {busy === 'sync' ? 'Syncing...' : 'Sync templates'}</button>
        </div>
      </div>
      <Notice notice={notice} />
      {status && <SetupStatus status={status} busy={busy} onSubmitMissing={submitMissing} />}

      <div style={row}>
        <input aria-label="Search templates" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search templates" style={{ ...field, flex: '1 1 200px' }} />
        <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} style={field}>
          <option value="ALL">All categories</option>
          {[...new Set((templates || []).map(t => t.template_category))].map(c => <option key={c} value={c}>{categoryName(c)}</option>)}
        </select>
      </div>
      <Table columns={['Template', 'Message', 'Status', '']}>
        {!templates && <EmptyRow span={4}>Loading...</EmptyRow>}
        {templates && shown.length === 0 && <EmptyRow span={4}>No templates found.</EmptyRow>}
        {shown.map(t => (
          <tr key={t.id} style={{ borderBottom: line }}>
            <td style={cell}><strong>{templateTitle(t.template_name)}</strong><div style={{ color: C.textLight, fontSize: '12px' }}>{categoryName(t.template_category)}</div></td>
            <td style={{ ...cell, color: C.textMid, minWidth: '220px' }}>{t.body}</td>
            <td style={cell}><StateBadge template={t} /></td>
            <td style={{ ...cell, textAlign: 'right' }}><button type="button" onClick={() => setSelectedId(t.id)} style={{ ...button(false), padding: '5px 10px', fontSize: '12px' }}>Open</button></td>
          </tr>
        ))}
      </Table>
      {selected && <TemplateDetails key={selected.id} template={selected} onSaved={replace} onClose={() => setSelectedId(null)} />}
      {creating && <CreateTemplate onClose={() => setCreating(false)} onCreated={(created) => { setCreating(false); setSelectedId(created.id); load(); }} />}
    </div>
  );
}
