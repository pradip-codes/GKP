import { useEffect, useState } from 'react';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { Button, Dialog, Facts, Note } from '../promotions/PromotionParts';
import { formatDay, messageOf } from '../promotions/promotionUtils';
import { DecisionPanel, LeaveStatus, ReasonBox } from './LeaveParts';
import { DAY_LABELS, STATUS_COLORS, loadMedicalReport, openMedicalReport, summaryOf } from './leaveUtils';

const STEP_LABELS = { DONE: 'Applied', APPROVED: 'Approved', REJECTED: 'Rejected', WAITING: 'Waiting', UPCOMING: 'Not yet', SKIPPED: 'Skipped', CANCELLED: 'Withdrawn' };
const STEP_COLORS = { DONE: 'APPROVED', APPROVED: 'APPROVED', REJECTED: 'REJECTED', WAITING: 'PENDING_SUPER_ADMIN' }; // of STATUS_COLORS
const formatTime = (value) => new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const weekdayOf = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
const daysText = (n) => `${n} day${n > 1 || n === 0 ? 's' : ''}`;

function Section({ title, children }) {
  const { C } = useTheme();
  return (
    <section style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' }}>
      <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: C.text }}>{title}</h3>
      {children}
    </section>
  );
}

function DayList({ days }) {
  const { C } = useTheme();
  const cell = { padding: '8px 12px', textAlign: 'left', borderTop: `1px solid ${C.border}`, color: C.text };
  const head = { ...cell, borderTop: 'none', fontSize: '12px', color: C.textMid, background: C.bgSecondary };
  const half = days.filter((d) => d.type !== 'FULL_DAY').length;
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: '8px', overflow: 'hidden' }}>
      <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead><tr><th style={head}>Date</th><th style={head}>Leave</th><th style={{ ...head, textAlign: 'right' }}>Days</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td style={cell}>{weekdayOf(d.date)}, {formatDay(d.date)}</td>
                <td style={cell}>{DAY_LABELS[d.type]}</td>
                <td style={{ ...cell, textAlign: 'right' }}>{d.days.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ margin: 0, padding: '10px 12px', borderTop: `1px solid ${C.border}`, background: C.bgSecondary, fontSize: '13px', fontWeight: 800, color: C.text }}>
        {days.length ? `Total: ${summaryOf(days.length - half, half)}` : 'No working days in this range.'}
      </p>
    </div>
  );
}

/** The report inside the dialog. It is only loaded when somebody asks for it. */
function MedicalReport({ leave }) {
  const { C } = useTheme();
  const [file, setFile] = useState(null); // { url, isPdf }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);

  const run = async (work) => {
    setBusy(true);
    setError('');
    try { await work(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const preview = () => run(async () => {
    const blob = await loadMedicalReport(leave.id);
    setFile({ url: URL.createObjectURL(blob), isPdf: blob.type.includes('pdf') });
  });
  const download = () => run(async () => {
    const blob = await loadMedicalReport(leave.id);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `medical-report-${leave.employee_code || 'employee'}-${leave.start_date}.${blob.type.includes('pdf') ? 'pdf' : 'jpg'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });

  return (
    <>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <Button disabled={busy} onClick={file ? () => setFile(null) : preview}>{file ? 'Hide preview' : 'Preview'}</Button>
        <Button disabled={busy} onClick={() => run(() => openMedicalReport(leave.id))}>Open in new tab</Button>
        <Button disabled={busy} onClick={download}>Download</Button>
      </div>
      {error && <Note tone="bad" role="alert">{error}</Note>}
      {file && (file.isPdf
        ? <iframe title="Medical report" src={file.url} style={{ width: '100%', height: '420px', border: `1px solid ${C.border}`, borderRadius: '8px', background: '#fff' }} />
        : <img alt="Medical report" src={file.url} style={{ maxWidth: '100%', border: `1px solid ${C.border}`, borderRadius: '8px' }} />)}
    </>
  );
}

function Timeline({ steps }) {
  const { C, isDark } = useTheme();
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {steps.map((step, i) => {
        const color = STEP_COLORS[step.state] ? STATUS_COLORS[STEP_COLORS[step.state]][isDark ? 1 : 0] : C.textLight;
        const last = i === steps.length - 1;
        return (
          <li key={i} data-step={step.state} style={{ display: 'grid', gridTemplateColumns: '14px minmax(0, 1fr)', gap: '12px' }}>
            <span aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={{ width: '12px', height: '12px', marginTop: '4px', flexShrink: 0, boxSizing: 'border-box', borderRadius: '50%', border: `2px solid ${color}`, background: ['UPCOMING', 'SKIPPED'].includes(step.state) ? 'transparent' : color }} />
              {!last && <span style={{ flex: 1, width: '2px', background: C.border }} />}
            </span>
            <div style={{ paddingBottom: last ? 0 : '14px', fontSize: '13px', lineHeight: 1.5, color: C.text, overflowWrap: 'anywhere' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <strong>{step.role}</strong>
                <span style={{ color: STEP_COLORS[step.state] ? color : C.textMid, fontWeight: 700 }}>{STEP_LABELS[step.state]}</span>
              </div>
              {(step.name || step.at) && <div style={{ color: C.textMid }}>{[step.name, step.at && formatTime(step.at)].filter(Boolean).join(', ')}</div>}
              {step.remark && <div style={{ marginTop: '4px', padding: '7px 10px', border: `1px solid ${C.border}`, borderRadius: '8px', background: C.bgSecondary, whiteSpace: 'pre-wrap' }}>{step.remark}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Details({ leave, isFinal, onDone, onBusy }) {
  const { C } = useTheme();
  const { summary } = leave;
  const monthName = new Date(`${summary.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const count = ({ days, applications }) => `${daysText(days)} (${applications} application${applications === 1 ? '' : 's'})`;
  const { skipped = [] } = leave.attendance_result || {};
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '17px', color: C.text, overflowWrap: 'anywhere' }}>{leave.employee_name}</strong>
        <LeaveStatus status={leave.status} />
      </div>
      <Facts items={[
        ['Employee code', leave.employee_code || 'Not set'],
        ['Designation', leave.designation || 'Not set'],
        ['Department', leave.department || 'Not set'],
        ['Office branch', leave.branch || 'Not set'],
        ['Applied on', formatDay(leave.created_at)]
      ]} />
      <Section title="Leave summary of the employee">
        <Facts items={[
          [`Approved in ${monthName}`, count(summary.approved_month)],
          [`Approved in ${summary.year}`, count(summary.approved_year)],
          ['Pending', count(summary.pending)]
        ]} />
      </Section>
      <Section title="Leave days"><DayList days={leave.days} /></Section>
      <ReasonBox leave={leave} />
      {leave.has_medical_report && (
        <Section title="Medical report">
          {leave.can_open_report ? <MedicalReport leave={leave} /> : <Note>A medical report is attached. You do not have access to it.</Note>}
        </Section>
      )}
      <Section title="Approval timeline"><Timeline steps={leave.timeline} /></Section>
      {skipped.length > 0 && <Note tone="warn">Attendance was already saved and not changed for: {skipped.map(formatDay).join(', ')}</Note>}
      {leave.can_decide && <DecisionPanel leave={leave} isFinal={isFinal} onDone={onDone} onBusy={onBusy} />}
    </>
  );
}

/** Everything about one application. The server says whether this user can decide on it and open the report. */
export default function LeaveDetailDialog({ id, isFinal = false, onClose, onDone }) {
  const [state, setState] = useState({ leave: null, error: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api.get(`/employee/leave/${id}/details`, { skipCache: true })
      .then((res) => { if (active) setState({ leave: res.data.data, error: '' }); })
      .catch((err) => { if (active) setState({ leave: null, error: messageOf(err, 'The leave application could not be loaded.') }); });
    return () => { active = false; };
  }, [id]);

  return (
    <Dialog title="Leave Application" width={720} onClose={busy ? null : onClose}>
      {state.error && <Note tone="bad" role="alert">{state.error}</Note>}
      {!state.leave && !state.error && <Note role="status">Loading…</Note>}
      {state.leave && <Details leave={state.leave} isFinal={isFinal} onDone={onDone} onBusy={setBusy} />}
    </Dialog>
  );
}
