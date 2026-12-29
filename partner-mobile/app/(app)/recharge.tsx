import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Field, KitButton, ListState, Pills, ScreenHeader, Sheet, apiError } from '../../components/ScreenKit';
import { useTheme } from '../../contexts/ThemeContext';
import {
  RechargeBill, RechargeConfig, RechargePlan, RechargeServiceId, RechargeTxn, createRecharge, fetchRechargeBill, fetchRechargeConfig, fetchRechargePlans, fetchRecharges,
} from '../../services/recharge.service';
import { Gradient } from '../../components/Gradient';
import { RechargeResult } from '../../components/RechargeResult';
import { MyRequests } from '../../components/AssistedService';
import { inr } from '../../services/serviceRequests.service';

// The recharge API has no FASTag or loan repayment yet: these two show as coming soon
type TabId = RechargeServiceId | 'fastag' | 'loan';

const SERVICES: { value: TabId; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { value: 'prepaid', label: 'Prepaid', icon: 'phone-portrait-outline' }, { value: 'postpaid', label: 'Postpaid', icon: 'receipt-outline' },
  { value: 'dth', label: 'DTH', icon: 'tv-outline' }, { value: 'electricity', label: 'Electricity', icon: 'flash-outline' },
  { value: 'ott', label: 'OTT', icon: 'play-circle-outline' }, { value: 'fastag', label: 'FASTag', icon: 'car-outline' },
  { value: 'loan', label: 'Loan Repay', icon: 'cash-outline' },
];
// The dashboard boxes. Each one opens only its own services.
const GROUPS: { title: string; services: TabId[] }[] = [
  { title: 'Recharge', services: ['prepaid', 'postpaid'] }, { title: 'Bill', services: ['dth', 'ott', 'electricity'] },
  { title: 'FASTag', services: ['fastag'] }, { title: 'Loan Repay', services: ['loan'] },
];
const EMPTY = { number: '', operator: '', circle: '', email: '', amount: '', planId: '' };
const STATUS_COLOR = { SUCCESS: '#059669', PENDING: '#D97706', FAILED: '#DC2626' };
const NUMBER_LABEL: Partial<Record<TabId, string>> = { dth: 'Customer ID / smart card number', electricity: 'Consumer number' };
const SEARCH_FROM = 8; // longer lists get a search box
const BRANDS = [['airtel', '#D90000'], ['jio', '#0A2885'], ['bsnl', '#1565A8'], ['vi ', '#C8102E'], ['idea', '#8A6100'], ['tata', '#5B2A86'], ['dish', '#C2410C'], ['videocon', '#6D28D9'], ['sun', '#B45309'], ['sony', '#1F2937'], ['zee', '#7E22CE']];
const brandColor = (name: string) => BRANDS.find(([word]) => `${name.toLowerCase()} `.startsWith(word))?.[1] || '#007552';
const newKey = () => `app-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

function Badge({ name, size = 38 }: { name: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: brandColor(name) }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.42 }}>{name[0]}</Text>
    </View>
  );
}

/** A closed field. Its list opens in a sheet. */
function Select({ label, value, placeholder, badge, onPress }: { label: string; value: string; placeholder: string; badge?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>{label}</Text>
      <TouchableOpacity activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${label}, ${value || placeholder}`} onPress={onPress}
        style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: value ? colors.primary : colors.inputBorder, backgroundColor: colors.inputBg }}>
        {badge && !!value && <Badge name={value} />}
        <Text style={{ flex: 1, fontSize: 15, fontWeight: value ? '700' : '500', color: value ? colors.text : colors.textMid }}>{value || placeholder}</Text>
        <Ionicons name="chevron-down" size={20} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

export default function RechargeScreen() {
  const { colors } = useTheme();
  const route = useLocalSearchParams<{ service?: string; opened?: string }>();
  const [config, setConfig] = useState<RechargeConfig | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setActive] = useState<TabId>('prepaid');
  const active = tab as RechargeServiceId; // the automatic form below is shown only for these
  const group = GROUPS.find((g) => g.services.includes(tab))!;
  const [requestVersion, setRequestVersion] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [plans, setPlans] = useState<RechargePlan[] | null>(null);
  const [picking, setPicking] = useState<'' | 'operator' | 'circle'>('');
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<RechargeTxn | null>(null);
  const [search, setSearch] = useState('');
  const [planSearch, setPlanSearch] = useState('');
  const [planCategory, setPlanCategory] = useState('');
  const [plansBusy, setPlansBusy] = useState(false);
  const [bill, setBill] = useState<RechargeBill | null>(null);
  const [billBusy, setBillBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<RechargeTxn[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const requestKey = useRef('');

  const load = useCallback(async () => {
    setLoadError('');
    const [configResult, historyResult] = await Promise.allSettled([fetchRechargeConfig(), fetchRecharges()]);
    if (configResult.status === 'fulfilled') setConfig(configResult.value);
    else setLoadError(apiError(configResult.reason, 'Could not load recharge services.'));
    if (historyResult.status === 'fulfilled') setHistory(historyResult.value);
  }, []);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => { setRefreshing(true); setRequestVersion((v) => v + 1); await load(); setRefreshing(false); };

  // A changed form is a new recharge and gets a new key. An unchanged one keeps its key: sending it again
  // after a lost reply returns the first recharge instead of paying twice.
  const change = (values: Partial<typeof EMPTY>) => {
    setForm((f) => ({ ...f, ...values }));
    requestKey.current = '';
    setError('');
  };

  const openTab = (next: TabId) => { setActive(next); change(EMPTY); setBill(null); };

  // The screen stays open in the background, so each tap on a dashboard tile picks its service again
  useEffect(() => {
    const asked = SERVICES.find((s) => s.value === route.service);
    if (asked && !busy) openTab(asked.value);
    if (route.opened) setRequestVersion((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.service, route.opened]);

  const hasCircle = active === 'prepaid' || active === 'postpaid';
  const hasEmail = active === 'ott' || active === 'electricity';
  const hasBill = active === 'postpaid' || active === 'electricity';
  const service = config?.services[active];
  const operators = service?.operators || [];
  const operatorName = operators.find((o) => String(o.code) === form.operator)?.name || '';
  const numberOk = active === 'dth' ? /^\d{6,20}$/.test(form.number) : active === 'electricity' ? /^\d{4,20}$/.test(form.number) : /^[6-9]\d{9}$/.test(form.number);
  const canSeePlans = Boolean(form.operator) && (active === 'ott' || (active === 'prepaid' && Boolean(form.circle)));
  const complete = numberOk && Boolean(form.operator) && Number(form.amount) >= 1
    && (!hasCircle || Boolean(form.circle)) && (!hasBill || Boolean(bill)) && (!hasEmail || /^\S+@\S+\.\S+$/.test(form.email.trim()));

  const openPlans = async () => {
    setPlansBusy(true);
    setPlanSearch('');
    setPlanCategory('');
    setError('');
    try {
      setPlans(await fetchRechargePlans(active, { operator_code: form.operator, ...(active === 'prepaid' ? { circle: form.circle } : {}) }));
    } catch (e) {
      setError(apiError(e, 'Could not load plans.'));
    } finally { setPlansBusy(false); }
  };

  const loadBill = async () => {
    setBillBusy(true);
    setBill(null);
    change({ amount: '' });
    try {
      const found = await fetchRechargeBill(active, { operator_code: form.operator, customer_number: form.number });
      change({ amount: String(found.amount) });
      setBill(found);
    } catch (e) {
      setError(apiError(e, 'Could not fetch the bill.'));
    } finally { setBillBusy(false); }
  };

  const pay = async () => {
    setConfirming(false);
    setBusy(true);
    setError('');
    if (!requestKey.current) requestKey.current = newKey();
    try {
      const txn = await createRecharge(active, {
        operator_code: Number(form.operator), customer_number: form.number, amount: form.amount, idempotency_key: requestKey.current,
        ...(hasCircle ? { circle: Number(form.circle) } : {}),
        ...(hasEmail ? { customer_email: form.email.trim(), plan_id: form.planId || undefined } : {}),
      });
      change(EMPTY);
      setBill(null);
      setResult(txn);
    } catch (e: any) {
      setError(e?.response ? apiError(e, 'The payment could not be made.') : 'The reply was lost. Check the payment list below before trying again.');
    } finally {
      setBusy(false);
      fetchRecharges().then(setHistory).catch(() => {});
    }
  };

  const openPicker = (list: 'operator' | 'circle') => { setSearch(''); setPicking(list); };
  const choose = (code: string) => {
    change(picking === 'operator' ? { operator: code, amount: '', planId: '' } : { circle: code, amount: '', planId: '' });
    setBill(null);
    // The circle is asked next
    if (picking === 'operator' && hasCircle && !form.circle) openPicker('circle');
    else setPicking('');
  };
  const choices = picking === 'circle' ? config?.circles || [] : operators;
  const chosen = picking === 'circle' ? form.circle : form.operator;
  const foundChoices = choices.filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase()));
  const circleName = config?.circles.find((o) => String(o.code) === form.circle)?.name || '';

  const planCategories = [...new Set((plans || []).flatMap((p) => (p.category ? [p.category] : [])))];
  const planText = planSearch.trim().toLowerCase();
  const foundPlans = (plans || []).filter((p) => (!planCategory || p.category === planCategory)
    && (!planText || `${p.amount} ${p.validity} ${p.description}`.toLowerCase().includes(planText)));

  const groupIcon = SERVICES.find((item) => item.value === tab)!.icon;
  const card = { backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16 };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title={group.title} subtitle="Paid from your wallet" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Gradient colors={['#007552', '#063F38']} borderRadius={20} style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 }}>
            <View style={{ width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' }}>
              <Ionicons name={groupIcon} size={27} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800' }}>{SERVICES.find((item) => item.value === tab)!.label}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.88)', fontSize: 12.5, marginTop: 2 }}>Quick and secure, from your wallet</Text>
            </View>
          </View>
        </Gradient>
        {group.services.length > 1 && <View style={{ flexDirection: 'row', marginHorizontal: -4, marginBottom: 14 }}>
          {group.services.map((id) => SERVICES.find((s) => s.value === id)!).map(({ value, label, icon }) => {
            const on = tab === value;
            return (
              <View key={value} style={{ flex: 1, padding: 4 }}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => { if (!busy && !billBusy && !plansBusy) openTab(value); }}
                  style={{ alignItems: 'center', gap: 5, paddingVertical: 11, borderRadius: 12, borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}>
                  <Ionicons name={icon} size={23} color={on ? colors.primary : colors.textMid} />
                  <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: on ? colors.primary : colors.text }}>{label}</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>}
        <ListState loading={!config && !loadError} error={config ? '' : loadError} onRetry={load} />
        {!!config && !service?.available && <Text style={{ color: colors.textMid, paddingVertical: 20 }}>This service is coming soon.</Text>}
        {!!service?.available && (
          <View pointerEvents={busy || billBusy || plansBusy ? 'none' : 'auto'} style={card}>
            <Field label={NUMBER_LABEL[active] || 'Mobile number'} value={form.number} keyboard="number-pad" maxLength={NUMBER_LABEL[active] ? 20 : 10} onChange={(v) => { change({ number: v.replace(/\D/g, ''), ...(hasBill ? { amount: '' } : {}) }); setBill(null); }} />
            <Select label="Operator" value={operatorName} placeholder="Select operator" badge onPress={() => openPicker('operator')} />
            {hasCircle && <Select label="State / circle" value={circleName} placeholder="Select state / circle" onPress={() => openPicker('circle')} />}
            {hasEmail && <Field label="Customer email" value={form.email} keyboard="email-address" caps="none" onChange={(email) => change({ email })} />}
            {hasBill && <View style={{ marginBottom: 12 }}><KitButton title="Fetch bill" outline onPress={loadBill} busy={billBusy} disabled={!numberOk || !form.operator} /></View>}
            {!!bill && (
              <Text style={{ color: colors.text, fontSize: 13, marginBottom: 12 }}>
                {[inr(bill.amount), bill.customer_name, bill.due_date && `Due ${bill.due_date}`].filter(Boolean).join(' · ')}
              </Text>
            )}
            {canSeePlans && <View style={{ marginBottom: 14 }}><KitButton title="View plans" outline large onPress={openPlans} busy={plansBusy} /></View>}
            <Field prefix="₹" label="Amount (₹)" value={form.amount} keyboard="decimal-pad" editable={active !== 'ott' && (!hasBill || Boolean(bill?.part_payment))} placeholder={active === 'ott' ? 'Choose a plan' : hasBill ? 'Fetch the bill first' : ''} onChange={(v) => change({ amount: v.replace(/[^\d.]/g, ''), planId: '' })} />
            <KitButton title={busy ? 'Processing...' : 'Continue'} large onPress={() => setConfirming(true)} busy={busy} disabled={!complete} />
          </View>
        )}
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.error, marginTop: 12, fontSize: 13 }}>{error}</Text>}

        <MyRequests category="recharge" version={requestVersion} title="Earlier requests" hideEmpty />

        <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 24, marginBottom: 6 }}>Recent payments</Text>
        {history.length === 0 && <Text style={{ color: colors.textLight, fontSize: 13 }}>No payments yet.</Text>}
        {history.map((txn) => (
          <View key={txn.id} style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginTop: 8 }}>
            <Badge name={txn.operator_name} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{txn.operator_name} · {txn.customer_number}</Text>
              <Text style={{ color: colors.textMid, fontSize: 11 }}>{new Date(txn.created_at).toLocaleString('en-IN')}</Text>
              <Text style={{ color: colors.textMid, fontSize: 11 }}>{txn.operator_ref || txn.request_id}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{inr(Number(txn.amount))}</Text>
              <Text style={{ color: STATUS_COLOR[txn.status], fontWeight: '700', fontSize: 11 }}>{txn.status === 'FAILED' ? 'REFUNDED' : txn.status}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <Sheet visible={picking !== ''} title={picking === 'circle' ? 'Select state / circle' : 'Select operator'} onClose={() => setPicking('')}>
        {choices.length > SEARCH_FROM && <Field label="Search" icon="search" value={search} onChange={setSearch} placeholder="Name or state" />}
        <ListState empty={foundChoices.length === 0} emptyText="Nothing found." />
        {foundChoices.map((o) => {
          const on = String(o.code) === chosen;
          return (
            <TouchableOpacity key={o.code} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => choose(String(o.code))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, backgroundColor: on ? colors.primarySoft : 'transparent' }}>
              {picking === 'operator' && <Badge name={o.name} />}
              <Text style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 15 }}>{o.name}</Text>
              {on && <Ionicons name="checkmark-circle" size={22} color={colors.primary} />}
            </TouchableOpacity>
          );
        })}
      </Sheet>

      <Sheet visible={confirming} title="Confirm payment" onClose={() => setConfirming(false)}
        footer={<KitButton title={`Pay ${inr(Number(form.amount))}`} icon="lock" large flex onPress={pay} />}>
        <View style={{ alignItems: 'center', gap: 6, paddingVertical: 8 }}>
          {!!operatorName && <Badge name={operatorName} size={56} />}
          <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>{inr(Number(form.amount))}</Text>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{form.number}</Text>
          <Text style={{ color: colors.textMid, fontSize: 13, textAlign: 'center' }}>{[operatorName, hasCircle && circleName].filter(Boolean).join(' · ')}</Text>
          <Text style={{ color: colors.textMid, fontSize: 12 }}>Paid from your wallet</Text>
        </View>
      </Sheet>

      <RechargeResult txn={result} onClose={() => setResult(null)} />

      <Sheet visible={plans !== null} title={`${operatorName} plans`} onClose={() => setPlans(null)}>
        {!!plans?.length && <Field label="Search" value={planSearch} onChange={setPlanSearch} placeholder="Price or benefit" />}
        {planCategories.length > 1 && <Pills options={[{ value: '', label: 'All' }, ...planCategories.map((c) => ({ value: c, label: c }))]} selected={planCategory} onPress={setPlanCategory} />}
        <ListState empty={plans !== null && foundPlans.length === 0} emptyText="No plans found." />
        {foundPlans.map((plan, i) => (
          <TouchableOpacity key={`${plan.amount}-${i}`} accessibilityRole="button" onPress={() => { change({ amount: String(plan.amount), planId: plan.plan_id || '' }); setPlans(null); }} style={{ ...card, padding: 14, marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 20 }}>{inr(plan.amount)}</Text>
              {!!plan.validity && <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>{plan.validity}</Text>}
            </View>
            <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 2 }}>{plan.description}</Text>
          </TouchableOpacity>
        ))}
      </Sheet>
    </View>
  );
}
