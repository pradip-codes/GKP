import { useEffect, useState } from 'react';
import { FaPaperPlane, FaSearch, FaSync } from 'react-icons/fa';
import api from '../../../services/api';
import { EmptyRow, Modal, Notice, Table } from './WhatsAppParts';
import { errorText, useUi } from './whatsappUi';

// [label, key in the dashboard figures, status filter, documents only]
const KPIS = [
  ['All Messages', 'total', 'ALL', false],
  ['Delivered', 'delivered', 'DELIVERED_OR_READ', false],
  ['Read', 'read', 'READ', false],
  ['Failed', 'failed', 'FAILED', false],
  ['Documents', 'documents', 'ALL', true]
];
const FIRST = { status: 'ALL', documents: false, period: 'TODAY', search: '', page: 1 };
const dateTime = (value) => (value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
const readable = (value) => String(value || '').replace(/_/g, ' ');
const failureText = (reason) => (/131047/.test(reason || '')
  ? 'Sent as plain text, which WhatsApp only allows within 24 hours of their last message. Sync the templates, then send again.'
  : reason);

function StatusPill({ status }) {
  const { C, pill } = useUi();
  const value = String(status || '').toUpperCase();
  const color = { SENT: C.gold, DELIVERED: C.blue, READ: C.green, FAILED: C.red }[value] || C.textLight;
  const label = { SENT: '✓ Sent', DELIVERED: '✓✓ Delivered', READ: '✓✓ Read', FAILED: '✕ Failed' }[value] || readable(value);
  return <span style={pill(color)}>{label}</span>;
}

function MessageDetails({ message, onClose }) {
  const { C, line } = useUi();
  const [details, setDetails] = useState(message);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    api.get(`/whatsapp/messages/${message.id}`)
      .then(res => { if (current) setDetails({ ...message, ...res.data.data }); })
      .catch(err => { if (current) setError(errorText(err, 'Could not load the delivery history.')); });
    return () => { current = false; };
  }, [message]);

  const rows = [
    ['Recipient', `${details.recipient_name} (${details.recipient_mobile})`],
    ['Template', readable(details.template_name) || '-'],
    ['Application', details.application_number],
    ['Sent by', details.sender_name || 'Automatic'],
    ['Attachment', details.document_name],
    ['Message ID', details.message_uuid]
  ].filter(([, value]) => value);

  return (
    <Modal title="Message Details" onClose={onClose}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><StatusPill status={details.status} /><span style={{ color: C.textLight }}>{dateTime(details.created_at)}</span></div>
      {details.failure_reason && <Notice notice={{ error: true, text: [...new Set([failureText(details.failure_reason), details.failure_reason])].join('\n') }} />}
      {error && <Notice notice={{ error: true, text: error }} />}
      <div>
        {rows.map(([label, value]) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', borderBottom: line, padding: '6px 0' }}>
            <span style={{ color: C.textLight }}>{label}</span><strong style={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{value}</strong>
          </div>
        ))}
      </div>
      <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '8px', border: line, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{details.message_body}</div>
      {details.delivery_events?.map(ev => (
        <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
          <StatusPill status={ev.event_type} /><span style={{ color: C.textLight }}>{dateTime(ev.event_time || ev.created_at)}</span>
        </div>
      ))}
    </Modal>
  );
}

/** The figures, and under them the messages behind the one that was clicked. */
export default function MessagesPanel({ metrics, refresh, onRefresh, onSend }) {
  const { C, card, field, cell, row, line, button, pill, heading } = useUi();
  const [filter, setFilter] = useState(FIRST);
  const [search, setSearch] = useState('');
  const [answer, setAnswer] = useState(null); // { key, messages, pagination } or { key, error }
  const [selected, setSelected] = useState(null);
  const key = JSON.stringify([filter, refresh]);

  useEffect(() => {
    let current = true;
    api.get('/whatsapp/messages', { params: { ...filter, limit: 25 } })
      .then(res => { if (current) setAnswer({ key, ...res.data.data }); })
      .catch(err => { if (current) setAnswer({ key, error: errorText(err, 'Could not load the messages.') }); });
    return () => { current = false; };
  }, [filter, key]);

  const change = (values) => setFilter(prev => ({ ...prev, page: 1, ...values }));
  const loading = answer?.key !== key;
  const messages = (!loading && answer.messages) || [];
  const pages = answer?.pagination?.pages || 1;
  const config = metrics?.config;
  const active = KPIS.find(([, , status, documents]) => status === filter.status && documents === filter.documents);
  const colors = { total: C.primary, delivered: C.blue, read: C.green, failed: C.red, documents: C.purple };

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
        {KPIS.map(([label, name, status, documents]) => {
          const chosen = active?.[1] === name;
          const show = (period) => { setSearch(''); change({ status, documents, period, search: '' }); };
          const isShown = (period) => chosen && filter.period === period;
          return (
            <div key={name} style={{ ...card, gap: 0, padding: 0, overflow: 'hidden', borderColor: chosen ? colors[name] : C.border }}>
              <button type="button" aria-pressed={isShown('TODAY')} onClick={() => show('TODAY')} style={{ border: 'none', background: isShown('TODAY') ? `${colors[name]}14` : 'transparent', padding: '10px 12px 6px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: C.textMid }}>{label} today</span>
                <span style={{ display: 'block', fontSize: '22px', fontWeight: 900, color: colors[name] }}>{metrics ? metrics.today[name] : '–'}</span>
              </button>
              <button type="button" aria-pressed={isShown('ALL')} onClick={() => show('ALL')} style={{ border: 'none', borderTop: line, background: isShown('ALL') ? `${colors[name]}14` : 'transparent', padding: '6px 12px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: '12px', fontWeight: 700, color: C.textLight }}>
                {metrics ? metrics.lifetime[name] : '–'} in total ›
              </button>
            </div>
          );
        })}
      </div>

      <div style={card}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <h3 style={heading}>{active?.[0] || 'Sent only'} · {filter.period === 'TODAY' ? 'Today' : 'All time'}{!loading && !answer.error ? ` (${answer.pagination.total})` : ''}</h3>
          <div style={row}>
            {config && <span style={pill(config.isLive ? C.green : C.gold)}>{config.isLive ? '● Live' : '● Test mode'} · {config.phoneNumber}</span>}
            <button type="button" onClick={onRefresh} style={button(false)}><FaSync size={11} /> Refresh</button>
          </div>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); change({ search: search.trim() }); }} style={row}>
          <input aria-label="Search messages" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, mobile, template or message ID" style={{ ...field, flex: '1 1 200px' }} />
          <button type="submit" style={button(false)}><FaSearch size={11} /> Search</button>
          <select aria-label="Period" value={filter.period} onChange={(e) => change({ period: e.target.value })} style={field}>
            <option value="TODAY">Today</option>
            <option value="ALL">All time</option>
          </select>
          <select aria-label="Status" value={filter.status} onChange={(e) => change({ status: e.target.value })} style={field}>
            <option value="ALL">All statuses</option>
            <option value="SENT">Sent, not yet delivered</option>
            <option value="DELIVERED_OR_READ">Delivered</option>
            <option value="READ">Read</option>
            <option value="FAILED">Failed</option>
          </select>
        </form>

        <Table columns={['Recipient', 'Message', 'Status', 'Sent', '']}>
          {loading && <EmptyRow span={5}>Loading...</EmptyRow>}
          {!loading && answer.error && <EmptyRow span={5}>{answer.error}</EmptyRow>}
          {!loading && !answer.error && messages.length === 0 && <EmptyRow span={5}>No messages here.</EmptyRow>}
          {messages.map(m => (
            <tr key={m.id} style={{ borderBottom: line }}>
              <td style={cell}><strong>{m.recipient_name}</strong><div style={{ color: C.textLight, fontSize: '12px' }}>{m.recipient_mobile}</div></td>
              <td style={cell}>
                <span style={{ textTransform: 'capitalize', fontWeight: 600 }}>{readable(m.template_name) || 'Custom'}</span>
                {(m.application_number || m.document_name) && <div style={{ color: C.textLight, fontSize: '12px', overflowWrap: 'anywhere' }}>{[m.application_number, m.document_name].filter(Boolean).join(' • ')}</div>}
              </td>
              <td style={cell}><StatusPill status={m.status} />{m.status === 'FAILED' && m.failure_reason && <div style={{ color: C.red, fontSize: '12px', marginTop: '4px', maxWidth: '320px', overflowWrap: 'anywhere' }}>{failureText(m.failure_reason)}</div>}</td>
              <td style={{ ...cell, whiteSpace: 'nowrap' }}>{dateTime(m.created_at)}<div style={{ color: C.textLight, fontSize: '12px' }}>by {m.sender_name || 'Automatic'}</div></td>
              <td style={cell}>
                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setSelected(m)} style={{ ...button(false), padding: '5px 10px', fontSize: '12px' }}>View</button>
                  <button type="button" onClick={() => onSend(m)} style={{ ...button(false), padding: '5px 10px', fontSize: '12px', color: C.primary }}><FaPaperPlane size={10} /> Send again</button>
                </div>
              </td>
            </tr>
          ))}
        </Table>

        {!loading && pages > 1 && (
          <div style={{ ...row, justifyContent: 'flex-end' }}>
            <span style={{ fontSize: '12.5px', color: C.textLight }}>Page {filter.page} of {pages}</span>
            <button type="button" disabled={filter.page <= 1} onClick={() => change({ page: filter.page - 1 })} style={button(false)}>Previous</button>
            <button type="button" disabled={filter.page >= pages} onClick={() => change({ page: filter.page + 1 })} style={button(false)}>Next</button>
          </div>
        )}
      </div>
      {selected && <MessageDetails key={selected.id} message={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
