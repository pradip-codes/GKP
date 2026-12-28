import { useCallback, useEffect, useState } from 'react';
import api from '../../../services/api';

const card = { background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '24px' };
const field = { padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box', minWidth: 0 };
const cell = { padding: '12px 14px' };
const heading = { margin: 0, fontSize: '17px', fontWeight: 800, color: '#0F172A' };
const hint = { margin: '2px 0 0', fontSize: '12.5px', color: '#64748B' };
const button = (primary) => ({
  ...field, fontWeight: 700, cursor: 'pointer',
  background: primary ? '#2563eb' : '#F1F5F9', color: primary ? '#FFFFFF' : '#334155', border: primary ? 'none' : '1px solid #CBD5E1'
});
const pill = (good) => ({
  background: good ? '#dbeafe' : '#FEF2F2', color: good ? '#1d4ed8' : '#DC2626',
  padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800, whiteSpace: 'nowrap'
});
const errorText = (err, fallback) => err.response?.data?.message || fallback;

export function Notice({ notice }) {
  if (!notice) return null;
  return (
    <div role={notice.error ? 'alert' : 'status'} style={{
      padding: '10px 14px', borderRadius: '10px', fontSize: '13px', whiteSpace: 'pre-line',
      background: notice.error ? '#FEF2F2' : '#EFF6FF', color: notice.error ? '#B91C1C' : '#1E40AF',
      border: `1px solid ${notice.error ? '#FECACA' : '#BFDBFE'}`
    }}>
      {notice.text}
    </div>
  );
}

function Table({ columns, children }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
        <thead>
          <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
            {columns.map(c => <th key={c} style={{ ...cell, fontWeight: 800 }}>{c}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Calls the API and keeps the outcome as a notice, so a failure is always visible. */
function useAction() {
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const run = async (key, work, fallback) => {
    setBusy(key);
    setNotice(null);
    try {
      const text = await work();
      if (text) setNotice({ text });
      return true;
    } catch (err) {
      setNotice({ error: true, text: errorText(err, fallback) });
      return false;
    } finally {
      setBusy('');
    }
  };
  return { busy, notice, setNotice, run };
}

/** Asks Meta, or MSG91, whether the saved number works. */
export function ConnectionCheck() {
  const { busy, notice, run } = useAction();
  const check = () => run('check', async () => {
    const { data } = (await api.get('/whatsapp/connection-check')).data;
    if (data.provider === 'msg91') return `Connected to MSG91: ${data.phone_number}.`;
    return `Connected to Meta: ${data.verified_name || 'unnamed'} (${data.phone_number || 'no number'}), quality ${data.quality_rating || 'unknown'}.`;
  }, 'Could not check the connection.');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start' }}>
      <button type="button" onClick={check} disabled={Boolean(busy)} style={button(false)}>{busy ? 'Checking...' : 'Check connection'}</button>
      <Notice notice={notice} />
    </div>
  );
}

export function SenderPolicyPanel() {
  const [sender, setSender] = useState(null);
  const [policies, setPolicies] = useState(null);
  const { busy, notice, setNotice, run } = useAction();

  useEffect(() => {
    Promise.all([api.get('/whatsapp/sender-configs'), api.get('/whatsapp/message-policies')])
      .then(([senders, rules]) => {
        setSender(senders.data.data?.[0] || {});
        setPolicies(rules.data.data || []);
      })
      .catch(err => setNotice({ error: true, text: errorText(err, 'Could not load the sender and policies.') }));
  }, [setNotice]);

  const toggle = (policy) => run(policy.category, async () => {
    const res = await api.post('/whatsapp/message-policies', { category: policy.category, is_enabled: !policy.is_enabled });
    setPolicies(prev => prev.map(p => (p.category === policy.category ? res.data.data : p)));
    return `"${policy.category}" messages are now ${policy.is_enabled ? 'off' : 'on'}.`;
  }, 'Could not change the policy.');

  const live = sender?.status === 'LIVE';
  const details = [
    ['Business Name', sender?.business_name], ['WhatsApp Number', sender?.phone_number],
    ['Phone Number ID', sender?.phone_number_id], ['WABA Account ID', sender?.waba_id]
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <Notice notice={notice} />
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <h3 style={heading}>WhatsApp Sender</h3>
          <p style={hint}>The number every message is sent from. Change it in Settings.</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', background: '#F8FAFC', padding: '16px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
          {details.map(([label, value]) => (
            <div key={label}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>{label}</div>
              <div style={{ marginTop: '4px', fontSize: '15px', fontWeight: 800, color: '#0F172A', overflowWrap: 'anywhere' }}>{sender ? value || 'Not set' : '...'}</div>
            </div>
          ))}
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>Sending</div>
            {sender && <span style={pill(live)}>{live ? '● Live' : '● Test mode, nothing is sent'}</span>}
          </div>
        </div>
        <ConnectionCheck />
      </div>

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div>
          <h3 style={heading}>Message Policy</h3>
          <p style={hint}>Switch a category off to stop those messages for everyone, including automatic ones.</p>
        </div>
        <Table columns={['Category', 'Applies To', 'Status', '']}>
          {!policies && <tr><td colSpan="4" style={{ ...cell, color: '#64748B' }}>{notice?.error ? 'Not loaded.' : 'Loading...'}</td></tr>}
          {policies?.map(p => (
            <tr key={p.category} style={{ borderBottom: '1px solid #F1F5F9' }}>
              <td style={{ ...cell, fontWeight: 800, color: '#0F172A' }}>{p.category}</td>
              <td style={{ ...cell, color: '#475569' }}>{p.applies_to}</td>
              <td style={cell}><span style={pill(p.is_enabled)}>{p.is_enabled ? 'On' : 'Off'}</span></td>
              <td style={{ ...cell, textAlign: 'right' }}>
                <button type="button" onClick={() => toggle(p)} disabled={Boolean(busy)} aria-label={`Turn ${p.is_enabled ? 'off' : 'on'} ${p.category}`} style={button(false)}>
                  {busy === p.category ? 'Saving...' : p.is_enabled ? 'Turn off' : 'Turn on'}
                </button>
              </td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}

export function ConsentsPanel() {
  const [consents, setConsents] = useState(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ mobile: '', marketing_opt_in: false, utility_opt_in: true });
  const { busy, notice, setNotice, run } = useAction();

  const load = useCallback((text) => api.get('/whatsapp/consents', { params: { search: text } })
    .then(res => setConsents(res.data.data || []))
    .catch(err => setNotice({ error: true, text: errorText(err, 'Could not load the consents.') })), [setNotice]);

  useEffect(() => { load(''); }, [load]);

  const save = (key, values) => run(key, async () => {
    await api.post('/whatsapp/consents', values);
    await load(search);
    return `Consent saved for ${values.mobile}.`;
  }, 'Could not save the consent.');

  const submit = async (e) => {
    e.preventDefault();
    if (await save('new', form)) setForm(prev => ({ ...prev, mobile: '' }));
  };

  const change = (c, key) => save(c.id, { mobile: c.mobile, marketing_opt_in: c.marketing_opt_in, utility_opt_in: c.utility_opt_in, [key]: !c[key] });
  const choice = (c, key) => (
    <button type="button" onClick={() => change(c, key)} disabled={Boolean(busy)} title="Click to change" style={{ ...pill(c[key]), border: 'none', cursor: 'pointer' }}>
      {c[key] ? '✓ Allowed' : '✕ Opted out'}
    </button>
  );

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h3 style={heading}>WhatsApp Consents</h3>
        <p style={hint}>
          Opted-out customers are not messaged. A customer who replies STOP is opted out automatically, and START opts them back in.
          Customers with no entry here can be messaged.
        </p>
      </div>
      <Notice notice={notice} />

      <form onSubmit={submit} style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', background: '#F8FAFC', padding: '14px', borderRadius: '12px', border: '1px solid #E2E8F0', fontSize: '13px' }}>
        <input aria-label="Customer mobile" inputMode="tel" placeholder="10-digit mobile" required value={form.mobile} onChange={e => setForm({ ...form, mobile: e.target.value })} style={{ ...field, flex: '1 1 160px' }} />
        <label><input type="checkbox" checked={form.utility_opt_in} onChange={e => setForm({ ...form, utility_opt_in: e.target.checked })} /> Service updates</label>
        <label><input type="checkbox" checked={form.marketing_opt_in} onChange={e => setForm({ ...form, marketing_opt_in: e.target.checked })} /> Marketing</label>
        <button type="submit" disabled={Boolean(busy)} style={button(true)}>{busy === 'new' ? 'Saving...' : 'Save consent'}</button>
      </form>

      <form onSubmit={e => { e.preventDefault(); load(search); }} style={{ display: 'flex', gap: '8px', maxWidth: '420px' }}>
        <input aria-label="Search consents" placeholder="Search by mobile or name" value={search} onChange={e => setSearch(e.target.value)} style={{ ...field, flex: 1 }} />
        <button type="submit" style={button(false)}>Search</button>
      </form>

      <Table columns={['Mobile', 'Customer', 'Service Updates', 'Marketing', 'Source', 'Changed']}>
        {!consents?.length && (
          <tr><td colSpan="6" style={{ ...cell, padding: '30px', textAlign: 'center', color: '#64748B' }}>
            {consents ? 'No consents recorded.' : notice?.error ? 'Not loaded.' : 'Loading...'}
          </td></tr>
        )}
        {consents?.map(c => (
          <tr key={c.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
            <td style={{ ...cell, fontWeight: 800, fontFamily: 'monospace' }}>{c.mobile}</td>
            <td style={{ ...cell, fontWeight: 700 }}>{c.customer_name || '-'}</td>
            <td style={cell}>{choice(c, 'utility_opt_in')}</td>
            <td style={cell}>{choice(c, 'marketing_opt_in')}</td>
            <td style={{ ...cell, color: '#64748B' }}>{c.consent_source || '-'}</td>
            <td style={{ ...cell, color: '#64748B' }}>{new Date(c.updated_at || c.created_at).toLocaleDateString('en-IN')}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

// What a recipient outside the 24-hour window will get, in one line.
function metaState(t) {
  if (t.meta_status === 'PENDING') return { good: false, text: 'Waiting for Meta' };
  if (t.meta_template_name && t.meta_status === 'APPROVED') return { good: true, text: 'Linked to Meta' };
  // A link can be left over from another WhatsApp account
  if (t.meta_template_name && !t.meta_status) return { good: false, text: 'Not confirmed by Meta' };
  if (t.meta_status) return { good: false, text: `Meta: ${t.meta_status.toLowerCase()}` };
  return { good: false, text: 'Not in Meta' };
}

export function MetaBadge({ template }) {
  if (template.status !== 'APPROVED') return <span style={pill(false)}>{template.status === 'DISABLED' ? 'Turned off' : template.status}</span>;
  const state = metaState(template);
  return <span style={pill(state.good)}>{state.text}</span>;
}

export function SyncTemplatesButton({ onSynced }) {
  const { busy, notice, run } = useAction();
  const sync = () => run('sync', async () => {
    const { data } = (await api.post('/whatsapp/templates/sync')).data;
    onSynced();
    return [
      `${data.linked} linked, ${data.waiting} waiting for Meta, ${data.not_in_meta} not in Meta.`,
      ...data.problems
    ].join('\n');
  }, 'Could not sync with Meta.');
  return (
    <>
      <button type="button" onClick={sync} disabled={Boolean(busy)} style={button(false)}>{busy ? 'Syncing...' : 'Sync from Meta'}</button>
      {notice && <div style={{ flexBasis: '100%' }}><Notice notice={notice} /></div>}
    </>
  );
}

const TEMPLATE_STATES = { APPROVED: 'Approved', PENDING: 'Waiting for Meta', MISSING: 'Not submitted', REJECTED: 'Rejected' };

/** Checks the saved WhatsApp account, connects the app and submits the templates the system needs. */
export function MetaSetupPanel({ onChanged }) {
  const [status, setStatus] = useState(null);
  const { busy, notice, run } = useAction();

  const check = () => run('check', async () => {
    setStatus((await api.get('/whatsapp/meta-setup')).data.data);
  }, 'Could not check the WhatsApp setup.');
  const setUp = () => run('setup', async () => {
    const { data } = (await api.post('/whatsapp/meta-setup', {}, { timeout: 120000 })).data;
    setStatus(data.status);
    onChanged();
    if (data.problems.length) throw { response: { data: { message: [...data.done.map(d => `✓ ${d}`), ...data.problems.map(p => `✕ ${p}`)].join('\n') } } };
    return `${data.done.join('\n')}\nMeta reviews new templates before they can be used. Check again later.`;
  }, 'Could not finish the WhatsApp setup.');

  const missing = status?.templates.filter(t => t.status === 'MISSING') || [];
  const appMissing = status?.checks.some(c => c.label === 'Delivery updates and replies' && !c.ok);
  const canSetUp = status?.connected && (missing.length > 0 || appMissing);

  return (
    <div style={{ border: '1px solid #BFDBFE', background: '#F8FAFC', borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h4 style={{ ...heading, fontSize: '15px' }}>WhatsApp account setup</h4>
          <p style={hint}>Checks the account and its templates. A template is approved once, then used for every report or document.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" onClick={check} disabled={Boolean(busy)} style={button(!canSetUp)}>{busy === 'check' ? 'Checking...' : status ? 'Check again' : 'Check setup'}</button>
          {canSetUp && (
            <button type="button" onClick={setUp} disabled={Boolean(busy)} style={button(true)}>
              {busy === 'setup' ? 'Setting up...' : missing.length ? `${appMissing ? 'Connect app and submit' : 'Submit'} ${missing.length} template${missing.length > 1 ? 's' : ''} to Meta` : 'Connect app'}
            </button>
          )}
        </div>
      </div>
      <Notice notice={notice} />
      {status?.ready && <Notice notice={{ text: 'Everything is ready. Reports and documents can be sent to anyone.' }} />}
      {status && (
        <Table columns={['Check', 'Result', 'Details']}>
          {status.checks.map(c => (
            <tr key={c.label} style={{ borderBottom: '1px solid #F1F5F9' }}>
              <td style={{ ...cell, fontWeight: 700 }}>{c.label}</td>
              <td style={cell}><span style={pill(c.ok)}>{c.ok ? '✓ OK' : '✕ Fix'}</span></td>
              <td style={{ ...cell, color: '#475569', overflowWrap: 'anywhere' }}>{c.detail}</td>
            </tr>
          ))}
          {status.templates.map(t => (
            <tr key={t.name} style={{ borderBottom: '1px solid #F1F5F9' }}>
              <td style={{ ...cell, fontWeight: 700 }}>{t.name}</td>
              <td style={cell}><span style={pill(t.status === 'APPROVED' && !t.reason)}>{TEMPLATE_STATES[t.status] || t.status.toLowerCase()}</span></td>
              <td style={{ ...cell, color: '#475569' }}>{t.purpose}{t.reason ? `. Meta: ${t.reason}` : ''}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

/** Submit for approval, and turn a template on or off. */
export function TemplateActions({ template, onSaved }) {
  const [category, setCategory] = useState(['marketing', 'lead'].includes(template.template_category) ? 'MARKETING' : 'UTILITY');
  const [withDocument, setWithDocument] = useState(template.header_type === 'DOCUMENT' || ['staff_report', 'document_shared'].includes(template.template_name));
  const { busy, notice, run } = useAction();
  const active = template.status === 'APPROVED';

  const submit = () => run('submit', async () => {
    const res = await api.post(`/whatsapp/templates/${template.id}/submit`, { category, with_document: withDocument });
    onSaved(res.data.data);
    return 'Sent to Meta for approval. Press "Sync from Meta" later to link it once approved.';
  }, 'Could not submit the template.');
  const toggle = () => run('status', async () => {
    const res = await api.patch(`/whatsapp/templates/${template.id}/status`, { status: active ? 'DISABLED' : 'APPROVED' });
    onSaved(res.data.data);
    return active ? 'Template turned off. It can no longer be sent.' : 'Template turned on.';
  }, 'Could not change the template.');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        <MetaBadge template={template} />
        {!['PENDING', 'APPROVED'].includes(template.meta_status) && (
          <>
            <select aria-label="Meta category" value={category} onChange={e => setCategory(e.target.value)} style={field}>
              <option value="UTILITY">Utility</option>
              <option value="MARKETING">Marketing</option>
            </select>
            <label style={{ fontSize: '13px' }}><input type="checkbox" checked={withDocument} onChange={e => setWithDocument(e.target.checked)} /> Carries a PDF</label>
            <button type="button" onClick={submit} disabled={Boolean(busy)} style={button(true)}>{busy === 'submit' ? 'Submitting...' : 'Submit to Meta'}</button>
          </>
        )}
        <button type="button" onClick={toggle} disabled={Boolean(busy)} style={button(false)}>{busy === 'status' ? 'Saving...' : active ? 'Turn off' : 'Turn on'}</button>
      </div>
      {template.meta_reason && <div style={{ fontSize: '12px', color: '#B91C1C' }}>Meta: {template.meta_reason}</div>}
      <Notice notice={notice} />
    </div>
  );
}
