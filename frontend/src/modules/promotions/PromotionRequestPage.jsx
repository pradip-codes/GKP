import { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import PromotionRequestButton from './PromotionRequestButton';
import { Button, Facts, History, Note } from './PromotionParts';
import { POLICY, formatDay, messageOf, rupees } from './promotionUtils';

/**
 * Employee Panel → HR Department → Promotion Request.
 * Everybody: rule, own eligibility and own requests. Senior Manager (and HR): also a request for the team.
 */
export default function PromotionRequestPage({ fullPage = false }) {
  const { C } = useTheme();
  const [state, setState] = useState({ me: null, raised: [], error: '' });

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/promotions/me', { skipCache: true });
      const me = data.data;
      const raised = me.can_request_team ? (await api.get('/promotions/raised', { skipCache: true })).data.data : [];
      setState({ me, raised, error: '' });
    } catch (err) {
      setState((s) => ({ ...s, error: messageOf(err, 'Your promotion details could not be loaded.') }));
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const { me, raised, error } = state;
  const box = { background: C.card, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '16px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px', color: C.text };
  const top = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' };
  const heading = { margin: 0, fontSize: '16px', fontWeight: 800, color: C.text };
  const eligible = me?.eligibility.eligible;

  return (
    <section aria-label="Promotion Request" aria-busy={!me && !error} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px', ...(fullPage ? { padding: '20px 12px 90px', maxWidth: '1000px', margin: '0 auto' } : {}) }}>
      <Note><strong>Promotion policy:</strong> {POLICY} You can request your own promotion after 3 months (90 days) of service. The Super Admin decides on every request.</Note>
      {error && <Note tone="bad" role="alert">{error} <Button onClick={load} style={{ marginLeft: '6px' }}>Try again</Button></Note>}
      {!me && !error && <Note>Loading…</Note>}

      {me?.can_request_team && (
        <div data-promotion-team="" style={box}>
          <div style={top}>
            <h2 style={heading}>Team promotion</h2>
            <PromotionRequestButton mode="request" kind="primary" label="Request Team Promotion" plus onDone={load} />
          </div>
          <span style={{ fontSize: '13px', color: C.textMid }}>Choose an employee of your team, enter the new designation and salary, and send it to the Super Admin. You cannot choose yourself here.</span>
          <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 800 }}>Requests you sent for others</h3>
          {raised.length ? <History rows={raised} withName /> : <Note>You have not sent a request yet.</Note>}
        </div>
      )}

      {me && (
        <div data-promotion-own="" style={box}>
          <div style={top}>
            <h2 style={heading}>Your own promotion</h2>
            {eligible && !me.has_pending && <PromotionRequestButton mode="self" kind={me.can_request_team ? 'plain' : 'primary'} plus onDone={load} />}
          </div>
          {!eligible && (
            <Note tone="warn" role="status">
              <strong>{me.eligibility.message}</strong>
              {me.eligibility.eligible_date && <span style={{ display: 'block' }}>You can send a request from {formatDay(me.eligibility.eligible_date)}.</span>}
            </Note>
          )}
          {me.has_pending && <Note tone="warn" role="status">Your request is waiting for the Super Admin.</Note>}
          {eligible && !me.has_pending && <Note tone="good">You have completed {me.eligibility.days_completed} days of service and can request a promotion.</Note>}
          <Facts items={[
            ['Current designation', me.employee.designation || 'Not set'], ['Current salary', me.employee.salary > 0 ? `${rupees(me.employee.salary)} / month` : 'Not set'], ['Joining date', formatDay(me.employee.joining_date) || 'Not set'],
            [`Approved cards, last ${me.performance.days} days`, me.performance.approved_cards], [`Days present, last ${me.performance.days} days`, me.performance.present_days]
          ]} />
          <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 800 }}>Your requests and promotions</h3>
          {me.history.length ? <History rows={me.history} /> : <Note>There are no promotion requests yet.</Note>}
        </div>
      )}
    </section>
  );
}
