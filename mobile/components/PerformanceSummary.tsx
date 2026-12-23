import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import apiClient from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { Card } from './Card';
import { apiError, BarRow, KitButton, ListState, Pills } from './ScreenKit';

const RANGES = [{ value: 'today', label: 'Today' }, { value: 'month', label: 'This month' }, { value: 'previous', label: 'Last month' }] as const;
type Range = (typeof RANGES)[number]['value'];
type Counts = Record<string, number>;

// India time, so the month matches the server's whatever the phone's time zone is
const monthKey = (back: number) => {
  const [y, m] = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return d.toISOString().slice(0, 7);
};

const TABLES: { key: string; title: string; rows: [string, string][] }[] = [
  { key: 'final_status', title: 'Bank final decision', rows: [['approved', 'Approved'], ['declined', 'Declined'], ['pending', 'Pending']] },
  { key: 'kyc', title: 'KYC', rows: [['approved', 'Approved'], ['pending', 'Pending'], ['rejected', 'Rejected'], ['not_available', 'No Status']] },
  { key: 'ipa', title: 'IPA', rows: [['approved', 'Approved'], ['pending', 'Pending'], ['rejected', 'Rejected'], ['not_available', 'No Status']] },
  { key: 'products', title: 'Products', rows: [['credit_cards', 'Credit Cards'], ['loan_on_credit_card', 'Loan on Credit Cards'], ['loans', 'Loans'], ['smart_emi', 'Smart EMI on Credit Cards'], ['insurance', 'Insurance'], ['other', 'Other']] },
  { key: 'processes', title: 'Process', rows: [['lead_punching', 'Lead Punching'], ['linked_share', 'Linked Share'], ['direct_bank', 'Direct Bank'], ['physical', 'Physical'], ['other', 'Other']] },
];

/** Employee performance worked out by the server from the bank dumps (GET /applications/my-performance). */
export default function PerformanceSummary() {
  const { colors } = useTheme();
  const [range, setRange] = useState<Range>('today');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [shown, setShown] = useState(5);

  useEffect(() => {
    let live = true;
    setLoading(true); setError(''); setShown(5);
    const params = range === 'today' ? { range: 'today' } : { range: 'month', month: monthKey(range === 'previous' ? 1 : 0) };
    apiClient.get('/applications/my-performance', { params })
      .then((res) => { if (live) setData(res.data?.data || null); })
      .catch((e) => { if (live) { setData(null); setError(apiError(e, 'Could not load performance')); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [range, retry]);

  const apps: any[] = Array.isArray(data?.applications) ? data.applications : [];
  const trend: { label: string; count: number }[] = range === 'today'
    ? (data?.hourly || []).map((h: any) => ({ label: `${h.hour}:00`, count: Number(h.count) || 0 }))
    : (data?.daily || []).map((d: any) => ({ label: new Date(d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), count: Number(d.count) || 0 }));
  const busy = trend.filter((t) => t.count > 0);
  const heading = (t: string) => <Text style={{ fontWeight: '800', color: colors.text, fontSize: 13, marginTop: 14, marginBottom: 8 }}>{t}</Text>;

  return (
    <Card>
      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Performance Summary</Text>
      <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2, marginBottom: 12 }}>From your applications and the bank's latest updates</Text>
      <Pills options={RANGES} selected={range} onPress={setRange} />
      <ListState loading={loading} error={error} empty={!data} onRetry={() => setRetry((n) => n + 1)} />
      {!loading && !error && !!data && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {([['Total', data.total, colors.text], ['Approved', data.status?.approved, colors.success], ['Pending', data.status?.pending, colors.warning], ['Rejected', data.status?.rejected, colors.error], ['Incentive eligible', data.incentive_eligible, colors.primary]] as [string, any, string][]).map(([label, v, c]) => (
              <View key={label} style={{ flexGrow: 1, minWidth: '30%', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: 18, fontWeight: '900', color: c }}>{Number(v) || 0}</Text>
                <Text style={{ fontSize: 11, color: colors.textMid }}>{label}</Text>
              </View>
            ))}
          </View>
          {Number(data.total) > 0 && (
            <>
              {busy.length > 0 && heading(range === 'today' ? 'Applications by hour' : 'Applications by day')}
              {busy.map((t) => <BarRow key={t.label} label={t.label} value={t.count} max={Math.max(...busy.map((b) => b.count))} />)}
              {TABLES.map((t) => {
                const counts: Counts = data[t.key] || {};
                return (
                  <View key={t.key}>
                    {heading(t.title)}
                    {t.rows.filter(([k]) => k !== 'other' || Number(counts[k]) > 0).map(([k, label]) => (
                      <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
                        <Text style={{ color: colors.textMid, fontSize: 12.5 }}>{label}</Text>
                        <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '800' }}>{Number(counts[k]) || 0}</Text>
                      </View>
                    ))}
                  </View>
                );
              })}
              {apps.length > 0 && heading('Applications')}
              {apps.slice(0, shown).map((a) => (
                <TouchableOpacity key={a.id} onPress={() => router.push({ pathname: '/application-details', params: { id: a.id } } as any)} style={{ paddingVertical: 9, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Text style={{ flex: 1, fontWeight: '700', color: colors.text, fontSize: 13 }} numberOfLines={1}>{a.customer_name || 'Customer'}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: a.final_bucket === 'approved' ? colors.success : a.final_bucket === 'declined' ? colors.error : colors.warning }}>{a.final_decision || String(a.status || '').replace(/_/g, ' ')}</Text>
                  </View>
                  <Text style={{ color: colors.textLight, fontSize: 11.5 }} numberOfLines={1}>{[a.app_number, a.bank_name, a.product_name].filter(Boolean).join(' • ')}</Text>
                </TouchableOpacity>
              ))}
              {apps.length > shown && <KitButton title="Show more" outline onPress={() => setShown((n) => n + 10)} />}
              {data.applications_truncated && shown >= apps.length && <Text style={{ color: colors.textLight, fontSize: 11.5, marginTop: 8 }}>Only the most recent applications are listed. The totals include all of them.</Text>}
            </>
          )}
        </>
      )}
    </Card>
  );
}
