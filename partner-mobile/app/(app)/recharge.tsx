import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Field, KitButton, ListState, Pills, ScreenHeader, Sheet, apiError } from '../../components/ScreenKit';
import { useTheme } from '../../contexts/ThemeContext';
import {
  RechargeBill, RechargeConfig, RechargePlan, RechargeServiceId, RechargeTxn, createRecharge, fetchRechargeBill, fetchRechargeConfig, fetchRechargePlans, fetchRecharges,
} from '../../services/recharge.service';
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
const EMPTY = { number: '', operator: '', circle: '', email: '', amount: '', planId: '' };
const STATUS_COLOR = { SUCCESS: '#059669', PENDING: '#D97706', FAILED: '#DC2626' };
const NUMBER_LABEL: Partial<Record<TabId, string>> = { dth: 'Customer ID / smart card number', electricity: 'Consumer number' };
const MAX_PILLS = 12; // longer operator lists open in a searchable sheet
const newKey = () => `app-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export default function RechargeScreen() {
  const { colors } = useTheme();
  const route = useLocalSearchParams<{ service?: string; opened?: string }>();
  const [config, setConfig] = useState<RechargeConfig | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setActive] = useState<TabId>('prepaid');
  const active = tab as RechargeServiceId; // the automatic form below is shown only for these
  const [requestVersion, setRequestVersion] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [plans, setPlans] = useState<RechargePlan[] | null>(null);
  const [picking, setPicking] = useState(false);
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
      const amount = inr(Number(txn.amount));
      if (txn.status === 'SUCCESS') Alert.alert('Payment successful', `${amount} for ${txn.customer_number}.`);
      else if (txn.status === 'PENDING') Alert.alert('Being processed', `${amount} for ${txn.customer_number} is being processed. Do not repeat it.`);
      else Alert.alert('Payment failed', `${txn.message ? `${txn.message}. ` : ''}${amount} is back in your wallet.`);
    } catch (e: any) {
      setError(e?.response ? apiError(e, 'The payment could not be made.') : 'The reply was lost. Check the payment list below before trying again.');
    } finally {
      setBusy(false);
      fetchRecharges().then(setHistory).catch(() => {});
    }
  };

  const confirm = () => Alert.alert('Confirm payment', `Pay ${inr(Number(form.amount))} from your wallet for ${operatorName} ${form.number}?`, [
    { text: 'Cancel', style: 'cancel' }, { text: 'Pay', onPress: pay },
  ]);

  const chooseOperator = (operator: string) => { change({ operator, amount: '', planId: '' }); setBill(null); setPicking(false); };
  const foundOperators = operators.filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase()));

  const planCategories = [...new Set((plans || []).flatMap((p) => (p.category ? [p.category] : [])))];
  const planText = planSearch.trim().toLowerCase();
  const foundPlans = (plans || []).filter((p) => (!planCategory || p.category === planCategory)
    && (!planText || `${p.amount} ${p.validity} ${p.description}`.toLowerCase().includes(planText)));

  const options = (list: { code: number; name: string }[]) => list.map((o) => ({ value: String(o.code), label: o.name }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Recharge & Bills" subtitle="Paid from your wallet" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 14 }}>
          {SERVICES.map(({ value, label, icon }) => {
            const on = tab === value;
            return (
              <View key={value} style={{ width: '25%', padding: 4 }}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => { if (!busy && !billBusy && !plansBusy) openTab(value); }}
                  style={{ alignItems: 'center', gap: 5, paddingVertical: 11, borderRadius: 12, borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, backgroundColor: colors.card }}>
                  <Ionicons name={icon} size={23} color={on ? colors.primary : colors.textMid} />
                  <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: on ? colors.primary : colors.text }}>{label}</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
        <ListState loading={!config && !loadError} error={config ? '' : loadError} onRetry={load} />
        {!!config && !service?.available && <Text style={{ color: colors.textMid, paddingVertical: 20 }}>This service is coming soon.</Text>}
        {!!service?.available && (
          <View pointerEvents={busy || billBusy || plansBusy ? 'none' : 'auto'}>
            <Field label={NUMBER_LABEL[active] || 'Mobile number'} value={form.number} keyboard="number-pad" maxLength={NUMBER_LABEL[active] ? 20 : 10} onChange={(v) => { change({ number: v.replace(/\D/g, ''), ...(hasBill ? { amount: '' } : {}) }); setBill(null); }} />
            {operators.length > MAX_PILLS ? (
              <View style={{ marginBottom: 12 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>Operator</Text>
                <KitButton title={operatorName || 'Select operator'} outline onPress={() => { setSearch(''); setPicking(true); }} />
              </View>
            ) : <Pills label="Operator" options={options(operators)} selected={form.operator} onPress={chooseOperator} />}
            {hasCircle && <Pills label="State / circle" options={options(config!.circles)} selected={form.circle} onPress={(circle) => { change({ circle, amount: '', planId: '' }); setBill(null); }} />}
            {hasEmail && <Field label="Customer email" value={form.email} keyboard="email-address" caps="none" onChange={(email) => change({ email })} />}
            {hasBill && <View style={{ marginBottom: 12 }}><KitButton title="Fetch bill" outline onPress={loadBill} busy={billBusy} disabled={!numberOk || !form.operator} /></View>}
            {!!bill && (
              <Text style={{ color: colors.text, fontSize: 13, marginBottom: 12 }}>
                {[inr(bill.amount), bill.customer_name, bill.due_date && `Due ${bill.due_date}`].filter(Boolean).join(' · ')}
              </Text>
            )}
            <Field label="Amount (₹)" value={form.amount} keyboard="decimal-pad" editable={active !== 'ott' && (!hasBill || Boolean(bill?.part_payment))} placeholder={active === 'ott' ? 'Choose a plan' : hasBill ? 'Fetch the bill first' : ''} onChange={(v) => change({ amount: v.replace(/[^\d.]/g, ''), planId: '' })} />
            {canSeePlans && <View style={{ marginBottom: 12 }}><KitButton title="View plans" onPress={openPlans} busy={plansBusy} /></View>}
            <KitButton title="Continue" onPress={confirm} busy={busy} disabled={!complete} />
          </View>
        )}
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.error, marginTop: 12, fontSize: 13 }}>{error}</Text>}

        <MyRequests category="recharge" version={requestVersion} title="Earlier requests" hideEmpty />

        <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 24, marginBottom: 6 }}>Recent payments</Text>
        {history.length === 0 && <Text style={{ color: colors.textLight, fontSize: 13 }}>No payments yet.</Text>}
        {history.map((txn) => (
          <View key={txn.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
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

      <Sheet visible={picking} title="Select operator" onClose={() => setPicking(false)}>
        <Field label="Search" value={search} onChange={setSearch} placeholder="Name or state" />
        <ListState empty={foundOperators.length === 0} emptyText="No operator found." />
        {foundOperators.map((o) => (
          <TouchableOpacity key={o.code} accessibilityRole="button" onPress={() => chooseOperator(String(o.code))} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ color: String(o.code) === form.operator ? colors.primary : colors.text, fontWeight: '700', fontSize: 14 }}>{o.name}</Text>
          </TouchableOpacity>
        ))}
      </Sheet>

      <Sheet visible={plans !== null} title={`${operatorName} plans`} onClose={() => setPlans(null)}>
        {!!plans?.length && <Field label="Search" value={planSearch} onChange={setPlanSearch} placeholder="Price or benefit" />}
        {planCategories.length > 1 && <Pills options={[{ value: '', label: 'All' }, ...planCategories.map((c) => ({ value: c, label: c }))]} selected={planCategory} onPress={setPlanCategory} />}
        <ListState empty={plans !== null && foundPlans.length === 0} emptyText="No plans found." />
        {foundPlans.map((plan, i) => (
          <TouchableOpacity key={`${plan.amount}-${i}`} accessibilityRole="button" onPress={() => { change({ amount: String(plan.amount), planId: plan.plan_id || '' }); setPlans(null); }} style={{ paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>{inr(plan.amount)}{plan.validity ? ` · ${plan.validity}` : ''}</Text>
            <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 2 }}>{plan.description}</Text>
          </TouchableOpacity>
        ))}
      </Sheet>
    </View>
  );
}
