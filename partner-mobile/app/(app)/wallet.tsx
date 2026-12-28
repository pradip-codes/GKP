import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { BarRow, KitButton, ListState } from '../../components/ScreenKit';
import { BankSheet, WithdrawSheet } from '../../components/WalletSheets';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { fetchPartnerKycStatus } from '../../services/partner.service';
import {
  cancelWithdrawal, downloadWalletStatement, fetchBankAccounts, fetchCommissionSummary, fetchMyWithdrawals, fetchWalletDashboard, fetchWalletTransactions, verifyBankAccount,
} from '../../services/wallet.service';
import { Tone, WITHDRAW_MIN, inr, isRepeatRow, maskAccount, num, shortDate, toActivity, toLedgerEntry, withdrawalStatus } from '../../utils/wallet';

const TABS = [['overview', 'Overview'], ['transactions', 'Transactions'], ['ledger', 'Ledger'], ['withdrawals', 'Withdrawals'], ['bank', 'Bank']] as const;
type Tab = (typeof TABS)[number][0];
type Part = 'wallet' | 'activity' | 'withdrawals' | 'earnings' | 'bank';
const FILTERS = [['all', 'All'], ['in', 'Money In'], ['out', 'Money Out'], ['hold', 'On Hold']] as const;
type Filter = (typeof FILTERS)[number][0];
const PAGE = 50;

export default function WalletScreen() {
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { userRole } = useAuth();
  const isPartner = ['PARTNER', 'TEAM_MEMBER'].includes(String(userRole || '').toUpperCase());

  const [tab, setTab] = useState<Tab>('overview');
  const [filter, setFilter] = useState<Filter>('all');
  const tabBar = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [dashboard, setDashboard] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [pageInfo, setPageInfo] = useState({ page: 1, totalPages: 1 });
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [bank, setBank] = useState<any>(null);
  const [kyc, setKyc] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Part, string>>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sheet, setSheet] = useState<'withdraw' | 'bank' | null>(null);
  const [message, setMessage] = useState('');
  const [verifying, setVerifying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const say = (text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 4000);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    const failed: Partial<Record<Part, string>> = {};
    // A part that fails says so and keeps what it showed before: a failed call must never look like ₹0
    const part = async (name: Part, call: () => Promise<any>, use: (res: any) => void) => {
      try {
        const res = await call();
        if (!res?.success) throw res;
        use(res);
      } catch (e: any) {
        failed[name] = e?.message || 'Could not load. Please try again.';
      }
    };
    await Promise.all([
      part('wallet', fetchWalletDashboard, (r) => setDashboard(r.data)),
      part('activity', () => fetchWalletTransactions({ page: 1, limit: PAGE }), (r) => {
        setTransactions(r.data || []);
        setPageInfo({ page: 1, totalPages: r.pagination?.totalPages || 1 });
      }),
      part('withdrawals', fetchMyWithdrawals, (r) => setWithdrawals(r.data || [])),
      part('earnings', fetchCommissionSummary, (r) => setProducts(r.data || [])),
      part('bank', fetchBankAccounts, (r) => setBank((r.data || []).find((b: any) => b.is_primary) || r.data?.[0] || null)),
      isPartner ? fetchPartnerKycStatus().then((r) => setKyc(String(r?.data?.kyc_status || '').toLowerCase())).catch(() => undefined) : undefined,
    ]);
    setErrors(failed);
    setLoading(false);
    setRefreshing(false);
  }, [isPartner]);

  useEffect(() => { load(); }, [load]);

  // The tab line is wider than a small phone: keep the chosen tab in view
  useEffect(() => {
    if (tab === 'withdrawals' || tab === 'bank') tabBar.current?.scrollToEnd({ animated: true });
    else if (tab !== 'ledger') tabBar.current?.scrollTo({ x: 0, animated: true });
  }, [tab]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const res = await fetchWalletTransactions({ page: pageInfo.page + 1, limit: PAGE });
      setTransactions((old) => [...old, ...(res.data || []).filter((t: any) => !old.some((o) => o.id === t.id))]);
      setPageInfo({ page: pageInfo.page + 1, totalPages: res.pagination?.totalPages || pageInfo.totalPages });
    } catch (e: any) {
      say(e?.message || 'Could not load more. Please try again.');
    } finally { setLoadingMore(false); }
  };

  const statement = async () => {
    setDownloading(true);
    try {
      await downloadWalletStatement('pdf');
    } catch (e: any) {
      say(e?.message || 'Could not download the statement.');
    } finally { setDownloading(false); }
  };

  const wallet = dashboard?.wallet || {};
  const available = num(wallet.available_balance);
  const inProgress = num(wallet.locked_balance);
  const hasMore = pageInfo.page < pageInfo.totalPages;
  const entries = useMemo(() => {
    if (tab === 'ledger') return transactions.map(toLedgerEntry);
    return transactions.filter((t) => !isRepeatRow(t)).map(toActivity).filter((a) => (
      filter === 'all' || (filter === 'hold' ? a.tone === 'wait' : !a.note && a.out === (filter === 'out'))
    ));
  }, [transactions, tab, filter]);
  const months: { label: string; value: number }[] = (dashboard?.history || []).slice(-6).map((h: any) => ({ label: String(h.month_label || ''), value: num(h.total_credited) }));
  const topMonth = Math.max(...months.map((m) => m.value), 0);
  const openRequest = withdrawals.find((w) => withdrawalStatus(w.status).open);

  const startWithdraw = () => {
    if (isPartner && kyc && kyc !== 'approved') {
      return Alert.alert('KYC Not Approved', 'You can withdraw once your KYC is approved.', [
        { text: 'Close', style: 'cancel' }, { text: 'Open KYC', onPress: () => router.push('/(app)/partner-kyc' as any) },
      ]);
    }
    if (withdrawals.some((w) => String(w.status).toLowerCase() === 'pending')) {
      setTab('withdrawals');
      return Alert.alert('Request Already Waiting', 'You can make a new withdrawal after the current one is approved or cancelled.');
    }
    if (available < WITHDRAW_MIN) return Alert.alert('Balance Too Low', `The smallest withdrawal is ${inr(WITHDRAW_MIN)}. You have ${inr(available)}.`);
    if (!bank && errors.bank) return Alert.alert('Bank Account Not Loaded', 'Pull down to refresh, then try again.');
    if (!bank) return setSheet('bank');
    setSheet('withdraw');
  };

  const cancel = (w: any) => Alert.alert('Cancel Withdrawal?', `${inr(w.amount)} will return to your available balance.`, [
    { text: 'Keep It', style: 'cancel' },
    {
      text: 'Cancel Withdrawal', style: 'destructive', onPress: async () => {
        try {
          const res = await cancelWithdrawal(w.id);
          if (!res?.success) throw res;
          say('Withdrawal cancelled.');
        } catch (e: any) {
          say(e?.message || 'Could not cancel. Please try again.');
        }
        load(true);
      },
    },
  ]);

  const verify = async () => {
    setVerifying(true);
    try {
      const res = await verifyBankAccount(bank.id);
      if (!res?.success) throw res;
      say('Bank account verified.');
    } catch (e: any) {
      Alert.alert('Not Verified', e?.message || 'The account could not be checked. Please try again.');
    } finally { setVerifying(false); }
    load(true);
  };

  const done = (text: string) => { setSheet(null); say(text); load(true); };

  const green = isDark ? '#34D399' : '#047857';
  const tones: Record<Tone, { fg: string; bg: string }> = {
    good: { fg: green, bg: isDark ? 'rgba(52,211,153,0.16)' : '#DCFCE7' },
    wait: { fg: isDark ? '#FBBF24' : '#B45309', bg: isDark ? 'rgba(251,191,36,0.16)' : '#FEF3C7' },
    bad: { fg: isDark ? '#F87171' : '#B91C1C', bg: isDark ? 'rgba(248,113,113,0.16)' : '#FEE2E2' },
    plain: { fg: colors.textMid, bg: colors.bgSecondary },
  };
  const tag = (label: string, tone: Tone) => (
    <View style={[styles.tag, { backgroundColor: tones[tone].bg }]}><Text style={[styles.tagText, { color: tones[tone].fg }]}>{label}</Text></View>
  );
  const card = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];

  if (loading) return <View style={[styles.center, { backgroundColor: colors.bg }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  if (!dashboard) return <View style={[styles.center, { backgroundColor: colors.bg }]}><ListState error={errors.wallet || 'Could not load your wallet.'} onRetry={() => load()} /></View>;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} colors={[colors.primary]} tintColor={colors.primary} />}
      >
        <View style={styles.hero}>
          <View style={styles.circleBig} />
          <View style={styles.circleSmall} />
          <Text style={styles.heroLabel}>Available Balance</Text>
          <Text style={styles.heroAmount} numberOfLines={1} adjustsFontSizeToFit>{inr(available)}</Text>
          <View style={styles.heroButtons}>
            <TouchableOpacity onPress={startWithdraw} activeOpacity={0.88} accessibilityRole="button" style={[styles.heroButton, { backgroundColor: '#FFFFFF' }]}>
              <Icon name="cash" size={17} color="#083E7A" />
              <Text style={[styles.heroButtonText, { color: '#083E7A' }]}>Withdraw</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={statement} disabled={downloading} activeOpacity={0.88} accessibilityRole="button" style={[styles.heroButton, styles.heroButtonLine]}>
              {downloading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Icon name="download" size={17} color="#FFFFFF" />}
              <Text style={[styles.heroButtonText, { color: '#FFFFFF' }]}>Statement</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.heroStats}>
            {([['Total Earned', wallet.total_earned], ['On Hold', wallet.hold_balance], ['Paid Out', wallet.total_withdrawn]] as const).map(([label, value], i) => (
              <View key={label} style={[styles.heroStat, i > 0 && styles.heroStatLine]}>
                <Text style={styles.heroStatValue} numberOfLines={1} adjustsFontSizeToFit>{inr(value)}</Text>
                <Text style={styles.heroStatLabel}>{label}</Text>
              </View>
            ))}
          </View>
        </View>

        {!!errors.wallet && <Text style={[styles.warning, { color: colors.error }]}>Balance not updated: {errors.wallet}</Text>}

        {inProgress > 0 && (
          <TouchableOpacity onPress={() => setTab('withdrawals')} accessibilityRole="button" style={[styles.progress, { backgroundColor: tones.wait.bg }]}>
            <Icon name="clock" size={18} color={tones.wait.fg} />
            <Text style={[styles.progressText, { color: colors.text }]}>{inr(inProgress)} withdrawal in progress{openRequest ? `: ${withdrawalStatus(openRequest.status).label.toLowerCase()}` : ''}</Text>
            <Icon name="chevron-right" size={16} color={colors.textMid} />
          </TouchableOpacity>
        )}

        <ScrollView ref={tabBar} horizontal showsHorizontalScrollIndicator={false} style={[styles.tabs, { backgroundColor: colors.card, borderColor: colors.border }]} contentContainerStyle={styles.tabsInner}>
          {TABS.map(([key, label]) => (
            <TouchableOpacity key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} style={[styles.tab, tab === key && { backgroundColor: colors.primary }]}>
              <Text style={[styles.tabText, { color: tab === key ? (isDark ? '#0B1220' : '#FFFFFF') : colors.textMid }]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {tab === 'transactions' && (
          <View style={styles.filters}>
            {FILTERS.map(([key, label]) => (
              <TouchableOpacity key={key} onPress={() => setFilter(key)} accessibilityRole="button" accessibilityState={{ selected: filter === key }} style={[styles.filter, { borderColor: filter === key ? colors.primary : colors.border, backgroundColor: filter === key ? colors.primarySoft : colors.card }]}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: filter === key ? colors.primary : colors.textMid }}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {(tab === 'transactions' || tab === 'ledger') && (
          <View style={card}>
            {entries.map((a, i) => (
              <View key={a.id} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
                <View style={[styles.rowIcon, { backgroundColor: tones[a.tone].bg }]}>
                  <Icon name={a.tone === 'bad' ? 'x' : a.tone === 'wait' ? 'clock' : a.out ? 'business' : 'trending-up'} size={18} color={tones[a.tone].fg} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{a.title}</Text>
                  {!!a.detail && <Text style={[styles.rowText, { color: colors.textMid }]} numberOfLines={1}>{a.detail}</Text>}
                  <Text style={[styles.rowText, { color: colors.textMid }]}>{a.date}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={[styles.rowAmount, { color: a.tone === 'good' ? green : colors.text }, a.tone === 'bad' && { color: colors.textMid, textDecorationLine: 'line-through' }]}>{a.out ? '-' : '+'}{inr(a.amount)}</Text>
                  {!!a.note && tag(a.note, a.tone)}
                </View>
              </View>
            ))}
            <ListState error={entries.length ? undefined : errors.activity} empty={!entries.length} emptyText={hasMore ? 'None in the entries loaded so far.' : transactions.length ? 'No transactions to show.' : 'Your commissions and payouts will appear here.'} onRetry={() => load(true)} />
            {hasMore && <View style={{ padding: 12 }}><KitButton title="Show More" outline onPress={loadMore} busy={loadingMore} /></View>}
          </View>
        )}

        {tab === 'withdrawals' && (
          <View style={card}>
            {withdrawals.map((w, i) => {
              const s = withdrawalStatus(w.status);
              const reason = w.rejection_reason || (s.tone === 'bad' ? w.failure_reason : '');
              return (
                <View key={w.id} style={[styles.withdrawal, i > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
                  <View style={styles.between}>
                    <Text style={[styles.withdrawalAmount, { color: colors.text }]}>{inr(w.amount)}</Text>
                    {tag(s.label, s.tone)}
                  </View>
                  <Text style={[styles.rowText, { color: colors.textMid }]}>{[shortDate(w.requested_at || w.created_at), w.bank_name, maskAccount(w.account_number)].filter(Boolean).join(' • ')}</Text>
                  {num(w.tds_amount) > 0 && s.tone !== 'bad' && s.tone !== 'plain' && (
                    <Text style={[styles.rowText, { color: colors.textMid }]}>{s.tone === 'good' ? 'Received' : 'You receive'} {inr(w.net_amount)} after {inr(w.tds_amount)} TDS</Text>
                  )}
                  {!!w.utr && <Text selectable style={[styles.rowText, { color: colors.textMid }]}>UTR {w.utr}</Text>}
                  {!!reason && <Text style={[styles.rowText, { color: tones.bad.fg }]}>Reason: {reason}</Text>}
                  {String(w.status).toLowerCase() === 'pending' && (
                    <TouchableOpacity onPress={() => cancel(w)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start', marginTop: 6 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: tones.bad.fg }}>Cancel withdrawal</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
            <ListState error={withdrawals.length ? undefined : errors.withdrawals} empty={!withdrawals.length} emptyText="No withdrawals yet." onRetry={() => load(true)} />
          </View>
        )}

        {tab === 'overview' && (
          <>
            <View style={[card, styles.padded]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Last 6 Months</Text>
              {topMonth > 0 ? (
                <View style={styles.chart}>
                  {months.map((m) => (
                    <View key={m.label} style={styles.column} accessible accessibilityLabel={`${m.label}: ${inr(m.value)}`}>
                      <Text style={[styles.columnValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{inr(Math.round(m.value))}</Text>
                      <View style={[styles.columnBar, { height: Math.max(6, (m.value / topMonth) * 110), backgroundColor: colors.primary, opacity: m.value === topMonth ? 1 : 0.55 }]} />
                      <Text style={[styles.columnLabel, { color: colors.textMid }]}>{m.label.split(' ')[0]}</Text>
                    </View>
                  ))}
                </View>
              ) : <ListState empty emptyText="No earnings in the last 6 months." />}
            </View>
            <View style={[card, styles.padded]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>By Product</Text>
              {products.map((p, i) => (
                <View key={i} style={{ marginBottom: 6 }}>
                  <BarRow
                    label={p.product_name}
                    value={num(p.commission_earned)}
                    max={Math.max(...products.map((x) => num(x.commission_earned)), 1)}
                    display={inr(p.commission_earned)}
                    color={colors.primary}
                  />
                  {num(p.commission_pending) > 0 && <Text style={[styles.rowText, { color: tones.wait.fg, marginTop: -4 }]}>{inr(p.commission_pending)} on hold</Text>}
                </View>
              ))}
              <ListState error={products.length ? undefined : errors.earnings} empty={!products.length} emptyText="Earnings from each product will appear here." onRetry={() => load(true)} />
            </View>
          </>
        )}

        {tab === 'bank' && (bank ? (
          <View style={[card, styles.padded]}>
            <View style={styles.between}>
              <View style={[styles.rowIcon, { backgroundColor: colors.primarySoft }]}><Icon name="business" size={19} color={colors.primary} /></View>
              {bank.is_verified ? tag('Verified', 'good') : tag('Not verified', 'wait')}
            </View>
            <Text style={[styles.bankName, { color: colors.text }]}>{bank.bank_name || 'UPI'}</Text>
            {([['Account', maskAccount(bank.account_number)], ['Name', bank.account_holder_name], ['IFSC', bank.ifsc_code], ['UPI', bank.upi_id]] as const).filter(([, v]) => !!v).map(([label, value]) => (
              <View key={label} style={[styles.between, { paddingVertical: 6 }]}>
                <Text style={{ fontSize: 13, color: colors.textMid }}>{label}</Text>
                <Text style={{ flexShrink: 1, fontSize: 13.5, fontWeight: '700', color: colors.text }}>{value}</Text>
              </View>
            ))}
            {!bank.is_verified && !!bank.account_number && <View style={{ marginTop: 12 }}><KitButton title="Verify Account" onPress={verify} busy={verifying} /></View>}
            <View style={{ marginTop: 12 }}><KitButton title="Edit Account" outline onPress={() => setSheet('bank')} /></View>
          </View>
        ) : (
          <View style={[card, styles.padded, { alignItems: 'center' }]}>
            <ListState error={errors.bank} empty emptyText="Add the account where you want to receive your money." onRetry={() => load(true)} />
            {!errors.bank && <KitButton title="Add Bank Account" onPress={() => setSheet('bank')} />}
          </View>
        ))}
      </ScrollView>

      <WithdrawSheet visible={sheet === 'withdraw'} available={available} bank={bank} onClose={() => setSheet(null)} onDone={(t) => { setTab('withdrawals'); done(t); }} />
      <BankSheet visible={sheet === 'bank'} bank={bank} onClose={() => setSheet(null)} onDone={(t) => { setTab('bank'); done(t); }} />

      {!!message && <View style={styles.toast} accessibilityLiveRegion="polite"><Text style={styles.toastText}>{message}</Text></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  hero: { backgroundColor: '#0D5CAB', borderRadius: 24, padding: 20, overflow: 'hidden' },
  circleBig: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -70, top: -90, backgroundColor: 'rgba(255,255,255,0.09)' },
  circleSmall: { position: 'absolute', width: 120, height: 120, borderRadius: 60, right: 60, top: 60, backgroundColor: 'rgba(255,255,255,0.06)' },
  heroLabel: { fontSize: 13.5, fontWeight: '600', color: '#E3EEF9' },
  heroAmount: { fontSize: 38, lineHeight: 46, fontWeight: '800', color: '#FFFFFF', marginTop: 2 },
  heroButtons: { flexDirection: 'row', gap: 10, marginTop: 16 },
  heroButton: { flex: 1, minHeight: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  heroButtonLine: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },
  heroButtonText: { fontSize: 14.5, fontWeight: '800' },
  heroStats: { flexDirection: 'row', marginTop: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.22)' },
  heroStat: { flex: 1, paddingHorizontal: 4 },
  heroStatLine: { borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.22)', paddingLeft: 12 },
  heroStatValue: { fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' },
  heroStatLabel: { fontSize: 12, color: '#E3EEF9', marginTop: 2 },
  warning: { fontSize: 13, fontWeight: '600' },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 13 },
  progressText: { flex: 1, fontSize: 13.5, fontWeight: '700' },
  tabs: { flexGrow: 0, borderWidth: 1, borderRadius: 14 },
  tabsInner: { flexGrow: 1, padding: 4 },
  tab: { flexGrow: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 99, borderWidth: 1 },
  tabText: { fontSize: 12, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  padded: { padding: 16 },
  cardTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 14 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  rowIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 14.5, fontWeight: '700' },
  rowText: { fontSize: 12.5, lineHeight: 18 },
  rowAmount: { fontSize: 15, fontWeight: '800' },
  tag: { borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 },
  tagText: { fontSize: 11.5, fontWeight: '800' },
  withdrawal: { padding: 14, gap: 2 },
  withdrawalAmount: { fontSize: 18, fontWeight: '800' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', gap: 8 },
  column: { flex: 1, maxWidth: 64, alignItems: 'center' },
  columnValue: { fontSize: 11, fontWeight: '700', marginBottom: 5 },
  columnBar: { width: '70%', borderRadius: 7 },
  columnLabel: { fontSize: 12, fontWeight: '600', marginTop: 6 },
  bankName: { fontSize: 18, fontWeight: '800', marginTop: 12, marginBottom: 6 },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 12, borderRadius: 12, padding: 14, backgroundColor: '#0F172A' },
  toastText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
});
