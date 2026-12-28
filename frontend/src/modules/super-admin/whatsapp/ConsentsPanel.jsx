import { useCallback, useEffect, useState } from 'react';
import api from '../../../services/api';
import { EmptyRow, Notice, Table } from './WhatsAppParts';
import { errorText, useAction, useUi } from './whatsappUi';

export default function ConsentsPanel() {
  const { C, card, field, cell, row, line, button, pill, heading, hint } = useUi();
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
    return `Saved for ${values.mobile}.`;
  }, 'Could not save the consent.');
  const submit = async (e) => {
    e.preventDefault();
    if (await save('new', form)) setForm(prev => ({ ...prev, mobile: '' }));
  };
  const choice = (c, key) => (
    <button type="button" disabled={Boolean(busy)} title="Click to change" style={{ ...pill(c[key] ? C.green : C.red), border: 'none', cursor: 'pointer' }}
      onClick={() => save(c.id, { mobile: c.mobile, marketing_opt_in: c.marketing_opt_in, utility_opt_in: c.utility_opt_in, [key]: !c[key] })}>
      {c[key] ? '✓ Allowed' : '✕ Opted out'}
    </button>
  );

  return (
    <div style={card}>
      <div>
        <h3 style={heading}>Consents</h3>
        <p style={hint}>Opted-out customers are not messaged. Replying STOP opts a customer out, and START opts them back in. Anyone not listed can be messaged.</p>
      </div>
      <Notice notice={notice} />
      <form onSubmit={submit} style={{ ...row, background: C.bgSecondary, padding: '10px', borderRadius: '8px', fontSize: '13px', color: C.text }}>
        <input aria-label="Customer mobile" inputMode="tel" placeholder="10-digit mobile" required value={form.mobile} onChange={e => setForm({ ...form, mobile: e.target.value })} style={{ ...field, flex: '1 1 150px' }} />
        <label><input type="checkbox" checked={form.utility_opt_in} onChange={e => setForm({ ...form, utility_opt_in: e.target.checked })} /> Service updates</label>
        <label><input type="checkbox" checked={form.marketing_opt_in} onChange={e => setForm({ ...form, marketing_opt_in: e.target.checked })} /> Marketing</label>
        <button type="submit" disabled={Boolean(busy)} style={button(true)}>{busy === 'new' ? 'Saving...' : 'Save consent'}</button>
      </form>
      <form onSubmit={e => { e.preventDefault(); load(search); }} style={row}>
        <input aria-label="Search consents" placeholder="Search by mobile or name" value={search} onChange={e => setSearch(e.target.value)} style={{ ...field, flex: '1 1 200px' }} />
        <button type="submit" style={button(false)}>Search</button>
      </form>
      <Table columns={['Customer', 'Service updates', 'Marketing', 'Source', 'Changed']}>
        {!consents?.length && <EmptyRow span={5}>{consents ? 'No consents recorded.' : notice?.error ? 'Not loaded.' : 'Loading...'}</EmptyRow>}
        {consents?.map(c => (
          <tr key={c.id} style={{ borderBottom: line }}>
            <td style={cell}><strong>{c.customer_name || c.mobile}</strong>{c.customer_name && <div style={{ color: C.textLight, fontSize: '12px' }}>{c.mobile}</div>}</td>
            <td style={cell}>{choice(c, 'utility_opt_in')}</td>
            <td style={cell}>{choice(c, 'marketing_opt_in')}</td>
            <td style={{ ...cell, color: C.textLight }}>{String(c.consent_source || '-').replace(/_/g, ' ').toLowerCase()}</td>
            <td style={{ ...cell, color: C.textLight }}>{new Date(c.updated_at || c.created_at).toLocaleDateString('en-IN')}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
