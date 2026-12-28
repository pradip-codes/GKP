import React, { useState } from 'react';

const TITLES = {
  PERSONAL_COMMISSION: 'Commission', TEAM_COMMISSION: 'Team commission', REFERRAL_BONUS: 'Referral bonus',
  OVERRIDE_COMMISSION: 'Override commission', COMMISSION_RELEASE: 'Commission released', INCENTIVE_RELEASE: 'Incentive',
  OVERTIME_BONUS: 'Overtime pay', WITHDRAWAL_SETTLED: 'Paid to bank', WITHDRAWAL: 'Withdrawal', REVERSAL: 'Money returned', RECHARGE: 'Recharge',
  ADJUSTMENT: 'Adjustment', PENALTY_DEDUCTION: 'Deduction'
};
const FILTERS = [['all', 'All'], ['in', 'Money In'], ['out', 'Money Out'], ['hold', 'On Hold']];
const num = (v) => Number(v) || 0;
const inr = (n) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });

// Leaves out ledger rows that repeat another row: a hold that was released (its release has its own row),
// a withdrawal request (listed under Withdrawals), and the empty note added when a commission is rejected.
const isRepeatRow = (tx) => {
  const status = String(tx.status || '').toLowerCase();
  return status === 'hold released' || (String(tx.transaction_type || '').toUpperCase() === 'WITHDRAWAL' && status === 'pending') || (!num(tx.credit) && !num(tx.debit));
};

const toItem = (tx) => {
  const type = String(tx.transaction_type || '').toUpperCase();
  const status = String(tx.status || '').toLowerCase();
  const out = num(tx.debit) > 0;
  // The server fills these names in when it finds no customer or product
  const product = tx.product_name !== 'General Financial Commission' ? tx.product_name : '';
  const customer = tx.application_id && tx.customer_name !== 'Customer Applicant' ? tx.customer_name : '';
  const text = String(tx.description || '').replace(/\s*\[[^\]]*by Admin\]\s*/gi, '').trim();
  return {
    id: tx.id,
    title: TITLES[type] || type.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) || 'Transaction',
    detail: [customer, product].filter(Boolean).join(' • ') || text,
    date: new Date(tx.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    amount: num(out ? tx.debit : tx.credit),
    kind: status === 'rejected' ? 'rejected' : ['pending', 'pending approval'].includes(status) ? 'hold' : out ? 'out' : 'in'
  };
};

/** Every movement of money, once, in plain words. The Ledger tab keeps the full record. */
export default function WalletTransactions({ transactions, loading, error, onRetry, hasMore, C, isDark }) {
  const [filter, setFilter] = useState('all');
  const items = transactions.filter((tx) => !isRepeatRow(tx)).map(toItem).filter((i) => filter === 'all' || i.kind === filter);
  const colour = { in: isDark ? '#34D399' : '#047857', out: C.text, hold: isDark ? '#FBBF24' : '#B45309', rejected: isDark ? '#F87171' : '#B91C1C' };
  const note = { padding: '30px', textAlign: 'center', color: C.textLight, fontSize: '13px' };

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} style={{ padding: '7px 14px', borderRadius: '99px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', border: `1px solid ${filter === id ? '#0052FF' : C.border}`, background: filter === id ? '#0052FF' : 'transparent', color: filter === id ? '#FFF' : C.text }}>
            {label}
          </button>
        ))}
      </div>
      {items.map((i) => (
        <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 2px', borderBottom: `1px solid ${C.border}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '13.5px', fontWeight: 700, color: C.text }}>{i.title}</div>
            {i.detail && <div style={{ fontSize: '12px', color: C.textLight, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.detail}</div>}
            <div style={{ fontSize: '12px', color: C.textLight }}>{i.date}</div>
          </div>
          <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
            <div style={{ fontSize: '14px', fontWeight: 800, color: colour[i.kind], textDecoration: i.kind === 'rejected' ? 'line-through' : 'none' }}>{i.kind === 'out' ? '-' : '+'}{inr(i.amount)}</div>
            {i.kind === 'hold' && <div style={{ fontSize: '11.5px', fontWeight: 700, color: colour.hold }}>On hold</div>}
            {i.kind === 'rejected' && <div style={{ fontSize: '11.5px', fontWeight: 700, color: colour.rejected }}>Rejected</div>}
          </div>
        </div>
      ))}
      {!items.length && (loading ? <div style={note}>Loading transactions...</div>
        : error ? <div style={note}>{error} <button type="button" onClick={onRetry} style={{ background: 'none', border: 'none', color: '#0052FF', fontWeight: 700, cursor: 'pointer' }}>Try again</button></div>
          : <div style={note}>{hasMore ? 'None in the entries loaded so far.' : 'No transactions to show.'}</div>)}
    </>
  );
}
