import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { branchLabel, downloadSeniorHr, formatDate, formatNumber, istToday, loadSeniorHr, openSeniorHrPdf, sendSeniorHr, sendSeniorHrData, toQuery, useSeniorHr } from './seniorHr.api';
import { FormDialog, LoadError, Modal, Pager, SearchField, Select, StatusChip, Tabs } from './SeniorHrParts';

const TABS = [{ key: 'payroll', label: 'Payroll' }, { key: 'requests', label: 'Payslip requests' }];
const PAYROLL_STATUS = {
  PENDING_APPROVAL: { label: 'Pending approval', tone: 'warn' },
  APPROVED: { label: 'Approved', tone: 'good' },
  PAID: { label: 'Paid', tone: 'info' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
};
const REQUEST_STATUS = {
  PENDING: { label: 'Pending', tone: 'warn' },
  APPROVED: { label: 'Approved', tone: 'good' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
};
const optionsOf = (map) => Object.entries(map).map(([value, { label }]) => ({ value, label }));

const money = (n) => Number(n || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const monthName = (key) => formatDate(`${key}-01`, { month: 'long', year: 'numeric' });
/** This month and the eleven before it, newest first. */
const recentMonths = () => {
  const [year, month] = istToday().split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7));
};
const people = (n) => `${formatNumber(n)} ${n === 1 ? 'employee' : 'employees'}`;

// ── Dialogs ──
/** Works through many records in small parts, so a large branch does not run into a timeout. */
function BatchDialog({ title, intro, submitLabel, ids, size, send, onClose, onDone }) {
  const [done, setDone] = useState(0);
  const run = async () => {
    const results = [];
    for (let i = 0; i < ids.length; i += size) {
      try {
        results.push(await send(ids.slice(i, i + size)));
      } catch (err) {
        throw new Error(i ? `Stopped after ${formatNumber(i)} of ${formatNumber(ids.length)}: ${err.message}` : err.message, { cause: err });
      }
      setDone(Math.min(i + size, ids.length));
    }
    onDone(results);
  };
  return (
    <FormDialog title={title} submitLabel={submitLabel} busyLabel={`${formatNumber(done)} of ${formatNumber(ids.length)}…`} onClose={onClose} onSubmit={run}>
      {intro}
    </FormDialog>
  );
}

const sum = (results, key) => results.reduce((n, r) => n + (r[key] || 0), 0);

function GenerateDialog({ month, plan, branchName, onClose, onDone }) {
  return (
    <BatchDialog
      title={`Generate payroll for ${monthName(month)}`} submitLabel="Generate payroll" ids={plan.generate} size={plan.batch_size} onClose={onClose}
      send={(ids) => sendSeniorHrData('/payroll/generate', { month, employee_ids: ids })}
      onDone={(results) => {
        const failed = sum(results, 'failed');
        onDone(`Payroll calculated for ${people(sum(results, 'generated'))}.${failed ? ` ${people(failed)} could not be calculated.` : ''}`);
      }}
      intro={(
        <>
          <p>Payroll will be calculated for <strong>{people(plan.generate.length)}</strong> in {branchName}. Payrolls still pending are calculated again.</p>
          {!plan.month_ended && <p className="shr-warning">{monthName(month)} is not over. The remaining days count as unpaid for now, so generate it again after the month ends.</p>}
          {plan.reopen > 0 && <p className="shr-warning">{people(plan.reopen)} approved but not paid have an old salary. They are calculated again with the offered salary and need approval again.</p>}
          {plan.already_final > 0 && <p className="shr-muted">{people(plan.already_final)} already approved or paid stay as they are.</p>}
          {plan.rejected > 0 && <p className="shr-muted">{people(plan.rejected)} rejected stay rejected. Open one to calculate it again.</p>}
        </>
      )}
    />
  );
}

function ApproveAllDialog({ month, plan, branchName, onClose, onDone }) {
  return (
    <BatchDialog
      title={`Approve payroll for ${monthName(month)}`} submitLabel="Approve all" ids={plan.approve} size={plan.batch_size} onClose={onClose}
      send={(ids) => sendSeniorHrData('/payroll/records/approve', { record_ids: ids })}
      onDone={(results) => onDone(`${people(sum(results, 'approved'))} approved.`, results.flatMap((r) => r.failed))}
      intro={(
        <>
          <p>All pending payrolls in {branchName} will be approved: <strong>{people(plan.approve.length)}</strong>.</p>
          <p className="shr-muted">Payrolls with a warning, such as no attendance, are left for you to check one by one. Your own payroll is not included.</p>
        </>
      )}
    />
  );
}

function RejectDialog({ row, path, title, onClose, onDone, body = {} }) {
  const [reason, setReason] = useState('');
  return (
    <FormDialog title={title} subtitle={`${row.full_name} · ${row.code}`} submitLabel="Reject" danger onClose={onClose} onSubmit={async () => onDone(await sendSeniorHr(path, { ...body, reason }))}>
      <label className="shr-field"><span>Reason</span><textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </FormDialog>
  );
}

function ApproveRequestDialog({ row, onClose, onDone }) {
  return (
    <FormDialog
      title="Approve payslip request" subtitle={`${row.full_name} · ${monthName(row.month)}`} submitLabel="Approve request" onClose={onClose}
      onSubmit={async () => onDone(await sendSeniorHr(`/payroll/requests/${row.id}/review`, { action: 'APPROVE' }))}
    >
      <p>{row.full_name} can download the payslip after this. Net pay: <strong>{money(row.net_pay)}</strong>.</p>
    </FormDialog>
  );
}

const Amounts = ({ title, items, total }) => (
  <table className="shr-table shr-amounts">
    <thead><tr><th>{title}</th><th className="shr-num">Amount</th></tr></thead>
    <tbody>
      {items.filter((i) => Number(i.amount) !== 0).map((i) => <tr key={i.label}><td>{i.label}</td><td className="shr-num">{money(i.amount)}</td></tr>)}
      <tr><td><strong>Total</strong></td><td className="shr-num"><strong>{money(total)}</strong></td></tr>
    </tbody>
  </table>
);

function PayrollDialog({ row, month, monthEnded, onClose, onDone, onReject }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action) => {
    setBusy(true);
    setError('');
    try { await action(); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const change = (action) => () => run(async () => onDone(await sendSeniorHr(`/payroll/records/${row.id}/${action}`)));
  const pdf = `/payroll/records/${row.id}/pdf`;
  const pending = row.status === 'PENDING_APPROVAL';
  const canReject = monthEnded && (pending || row.status === 'APPROVED');

  return (
    <Modal
      title={row.full_name} subtitle={`${row.code} · ${monthName(month)}`} busy={busy} onClose={onClose}
      footer={!row.is_self && row.status !== 'PAID' && (
        <>
          {canReject && <button type="button" className="shr-btn" disabled={busy} onClick={onReject}>Reject</button>}
          {(row.status !== 'APPROVED' || row.salary_outdated) && <button type="button" className="shr-btn" disabled={busy} onClick={change('recalculate')}>Calculate again</button>}
          {pending && monthEnded && <button type="button" className="shr-btn is-primary" disabled={busy} onClick={change('approve')}>Approve</button>}
        </>
      )}
    >
      <div className="shr-pay-head">
        <div><span className="shr-muted">Net pay</span><strong>{money(row.net_pay)}</strong></div>
        <StatusChip map={PAYROLL_STATUS} value={row.status} />
      </div>
      {row.status === 'REJECTED' && <p className="shr-warning">Rejected: {row.rejection_reason || 'no reason given'}</p>}
      {row.salary_outdated && <p className="shr-warning">The offered salary is {money(row.offered_salary)} a month, but this payroll was calculated from another salary. Calculate it again.</p>}
      {row.warnings.map((w) => <p key={w} className="shr-warning">{w}</p>)}
      {row.is_self && <p className="shr-muted">This is your own payroll. Another Senior HR or the Super Admin must review it.</p>}
      {!monthEnded && <p className="shr-muted">Approval opens after {monthName(month)} ends.</p>}
      <ul className="shr-counts">
        <li><strong>{money(row.offered_salary)}</strong> Offered salary (monthly)</li>
        <li><strong>{row.working_days}</strong> Working days</li><li><strong>{row.present_days}</strong> Present</li><li><strong>{row.leave_days}</strong> Paid leave</li>
        <li><strong>{row.unpaid_days}</strong> Unpaid</li><li><strong>{row.late_count}</strong> Late</li>
      </ul>
      <Amounts title="Earnings" items={row.earnings} total={row.gross} />
      <Amounts title="Deductions" items={row.deductions} total={row.deductions_total} />
      <div className="shr-actions">
        <button type="button" className="shr-btn" disabled={busy} onClick={() => run(() => openSeniorHrPdf(pdf))}><FileText size={16} aria-hidden="true" /> View PDF</button>
        <button type="button" className="shr-btn" disabled={busy} onClick={() => run(() => downloadSeniorHr(pdf, `payslip-${row.code}-${month}.pdf`))}><Download size={16} aria-hidden="true" /> Download PDF</button>
      </div>
      {error && <p className="shr-form-error" role="alert">{error}</p>}
    </Modal>
  );
}

// ── Tables ──
function PayrollTable({ rows, labelOf, open }) {
  return (
    <table className="shr-table">
      <thead>
        <tr><th>Employee</th><th>Branch</th><th className="shr-num">Present</th><th className="shr-num">Unpaid</th><th className="shr-num">Offered salary</th><th className="shr-num">Gross</th><th className="shr-num">Deductions</th><th className="shr-num">Net pay</th><th>Status</th><th>Actions</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{r.full_name}<small>{r.code}{r.designation && ` · ${r.designation}`}</small></td>
            <td>{labelOf(r.branch)}</td>
            <td className="shr-num">{r.present_days} of {r.working_days}</td>
            <td className="shr-num">{r.unpaid_days}</td>
            <td className="shr-num">{money(r.offered_salary)}</td>
            <td className="shr-num">{money(r.gross)}{r.salary_outdated && <small>Old salary</small>}</td>
            <td className="shr-num">{money(r.deductions_total)}</td>
            <td className="shr-num"><strong>{money(r.net_pay)}</strong></td>
            <td><StatusChip map={PAYROLL_STATUS} value={r.status} />{r.warnings.length > 0 && <small>Has a warning</small>}</td>
            <td><button type="button" className="shr-btn" onClick={() => open('record', r)} aria-label={`Open payroll of ${r.full_name}`}>Open</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RequestTable({ rows, labelOf, open }) {
  return (
    <table className="shr-table">
      <thead><tr><th>Employee</th><th>Branch</th><th>Month</th><th>Requested</th><th>Payroll</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{r.full_name}<small>{r.code}</small></td>
            <td>{labelOf(r.branch)}</td>
            <td className="shr-nowrap">{monthName(r.month)}</td>
            <td className="shr-nowrap">{new Date(r.requested_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}</td>
            <td>{r.payroll_status ? <StatusChip map={PAYROLL_STATUS} value={r.payroll_status} /> : 'Not generated'}</td>
            <td className="shr-reason-cell"><StatusChip map={REQUEST_STATUS} value={r.status} />{r.status === 'REJECTED' && r.note && <small>{r.note}</small>}</td>
            <td>
              {r.status !== 'PENDING' ? '–' : r.is_self ? <span className="shr-muted">Your own request</span> : (
                <span className="shr-actions">
                  <button
                    type="button" className="shr-btn" disabled={!['APPROVED', 'PAID'].includes(r.payroll_status)} onClick={() => open('approveRequest', r)}
                    title={['APPROVED', 'PAID'].includes(r.payroll_status) ? undefined : 'Approve the payroll of this month first'} aria-label={`Approve request of ${r.full_name}`}
                  >Approve</button>
                  <button type="button" className="shr-btn" onClick={() => open('rejectRequest', r)} aria-label={`Reject request of ${r.full_name}`}>Reject</button>
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function SeniorHRPayroll() {
  const [params, setParams] = useSearchParams();
  const months = recentMonths();
  const tab = params.get('tab') === 'requests' ? 'requests' : 'payroll';
  const month = params.get('month') || months[1];
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters = { search: params.get('search') || '', branch: params.get('branch') || '', status: params.get('status') || '' };
  const isPayroll = tab === 'payroll';

  const request = useSeniorHr(isPayroll ? `/payroll/records${toQuery({ month, ...filters, page })}` : `/payroll/requests${toQuery({ ...filters, page })}`);
  const { data: branches } = useSeniorHr('/branches');
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState({ text: '', failed: [], error: '' });
  const [busy, setBusy] = useState(false);

  const update = useCallback((changes) => setParams((current) => {
    const next = new URLSearchParams(current);
    Object.entries({ page: '', ...changes }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }, { replace: true }), [setParams]);
  const setSearch = useCallback((search) => update({ search }), [update]);

  const say = (changes) => setNotice({ text: '', failed: [], error: '', ...changes });
  const run = async (action) => {
    say({}); setBusy(true);
    try { await action(); } catch (err) { say({ error: err.message }); }
    setBusy(false);
  };
  /** Asks the server what is due for the branch before showing the dialog. */
  const plan = (kind) => run(async () => {
    const data = await loadSeniorHr(`/payroll/plan${toQuery({ month, branch: filters.branch })}`);
    const count = kind === 'generate' ? data.generate.length : data.approve.length;
    if (count) setDialog({ kind, plan: data });
    else say({ text: kind === 'generate' ? 'Nothing to generate: every payroll of this month is approved, paid or rejected.' : 'No pending payroll to approve.' });
  });

  const { error, loading, reload } = request;
  // The hook keeps the previous answer while loading; the answer of the other tab has other columns
  const data = isPayroll === Boolean(request.data?.summary) ? request.data : null;
  const labelOf = (value) => branchLabel(branches, value);
  const branchName = filters.branch ? labelOf(filters.branch) : 'all branches';
  const open = (kind, row) => { say({}); setDialog({ kind, row }); };
  const close = () => setDialog(null);
  const onDone = (text, failed = []) => { close(); say({ text, failed }); reload(); };
  const common = { onClose: close, onDone };

  return (
    <>
      <section className="shr-page-banner" aria-label="Payroll Center">
        <div>
          <span className="shr-page-banner-kicker">Compensation &amp; Payslips</span>
          <h2>Payroll &amp; Payslip Requests</h2>
          <p>Calculate monthly payroll, approve verified records, export CSV summaries, and process payslip requests.</p>
        </div>
      </section>
      <Tabs label="Payroll" tabs={TABS} value={tab} onChange={(key) => { say({}); update({ tab: key === 'payroll' ? '' : key, status: '' }); }} />
      <div className="shr-toolbar">
        {isPayroll && <Select label="Month" value={month} onChange={(value) => update({ month: value })} options={months.map((m) => ({ value: m, label: monthName(m) }))} />}
        <SearchField value={filters.search} onSearch={setSearch} placeholder="Name or employee code" />
        <Select label="Branch" value={filters.branch} onChange={(branch) => update({ branch })} options={[{ value: '', label: 'All branches' }, ...(branches || [])]} />
        <Select label="Status" value={filters.status} onChange={(status) => update({ status })} options={[{ value: '', label: 'Any' }, ...optionsOf(isPayroll ? PAYROLL_STATUS : REQUEST_STATUS)]} />
      </div>

      <div id="shr-tab-panel" role="tabpanel" aria-labelledby={`shr-tab-${tab}`}>
        {isPayroll && (
          <div className="shr-toolbar">
            <button type="button" className="shr-btn is-primary" disabled={busy} onClick={() => plan('generate')}>Generate payroll</button>
            {data?.month_ended && <button type="button" className="shr-btn" disabled={busy || !data.summary.PENDING_APPROVAL} onClick={() => plan('approve')}>Approve all pending</button>}
            <button type="button" className="shr-btn" disabled={busy || !data?.total} onClick={() => run(() => downloadSeniorHr(`/payroll/export${toQuery({ month, ...filters })}`, `payroll-${month}.csv`))}>
              <Download size={16} aria-hidden="true" /> CSV
            </button>
          </div>
        )}
        <div role="status">
          {notice.text && <div className="shr-notice">{notice.text}
            {notice.failed.length > 0 && (
              <>
                <p>{people(notice.failed.length)} not approved:</p>
                <ul>{notice.failed.map((f) => <li key={f.id}><strong>{f.full_name}</strong>: {f.reason}</li>)}</ul>
              </>
            )}
          </div>}
        </div>
        {notice.error && <p className="shr-form-error" role="alert">{notice.error}</p>}
        {isPayroll && data && !data.month_ended && <p className="shr-warning">{monthName(data.month)} is not over. Amounts are a preview, and approval opens after the month ends.</p>}

        {error && <LoadError message={error} onRetry={reload} />}
        {!data && !error && <p className="shr-muted" role="status">Loading…</p>}
        {data && (
          <>
            {isPayroll && (
              <ul className="shr-counts">
                <li><strong>{money(data.summary.net_pay)}</strong> Net pay without rejected</li>
                {Object.entries(PAYROLL_STATUS).map(([key, { label }]) => <li key={key}><strong>{formatNumber(data.summary[key])}</strong> {label}</li>)}
                <li><strong>{formatNumber(data.summary.NOT_GENERATED)}</strong> Not generated</li>
              </ul>
            )}
            <section className={`shr-card shr-card-flush${loading ? ' shr-stale' : ''}`} aria-busy={loading}>
              {data.rows.length === 0 ? (
                <div className="shr-empty">
                  <h2>{isPayroll ? 'No payroll found' : 'No payslip requests found'}</h2>
                  <p className="shr-muted">{isPayroll && data.summary.TOTAL === 0 ? `Generate the payroll for ${monthName(data.month)} to see it here.` : 'Try other filters.'}</p>
                </div>
              ) : (
                <div className="shr-table-wrap">
                  {isPayroll ? <PayrollTable rows={data.rows} labelOf={labelOf} open={open} /> : <RequestTable rows={data.rows} labelOf={labelOf} open={open} />}
                </div>
              )}
              <Pager data={data} page={page} onPage={(n) => update({ page: n > 1 ? String(n) : '' })} />
            </section>
          </>
        )}
      </div>

      {dialog?.kind === 'generate' && <GenerateDialog month={dialog.plan.month} plan={dialog.plan} branchName={branchName} {...common} />}
      {dialog?.kind === 'approve' && <ApproveAllDialog month={dialog.plan.month} plan={dialog.plan} branchName={branchName} {...common} />}
      {dialog?.kind === 'record' && <PayrollDialog row={dialog.row} month={month} monthEnded={Boolean(data?.month_ended)} onReject={() => open('reject', dialog.row)} {...common} />}
      {dialog?.kind === 'reject' && <RejectDialog title="Reject payroll" row={dialog.row} path={`/payroll/records/${dialog.row.id}/reject`} {...common} />}
      {dialog?.kind === 'approveRequest' && <ApproveRequestDialog row={dialog.row} {...common} />}
      {dialog?.kind === 'rejectRequest' && <RejectDialog title="Reject payslip request" row={dialog.row} path={`/payroll/requests/${dialog.row.id}/review`} body={{ action: 'REJECT' }} {...common} />}
    </>
  );
}
