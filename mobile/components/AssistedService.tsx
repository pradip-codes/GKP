import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import {
  AssistedServiceDef, REQUEST_STATUS, ServiceField, ServiceRequest, cancelServiceRequest, createServiceRequest, fetchMyRequests, inr, payServiceRequest,
} from '../services/serviceRequests.service';
import { Field, KitButton, ListState, Pills, apiError } from './ScreenKit';

const newPerson = () => ({ name: '', age: '', gender: '' });
const newKey = () => `app-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
/** Digits typed as DD-MM-YYYY. */
const typeDate = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 8); return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('-'); };
const toIso = (v: string) => (/^\d{2}-\d{2}-\d{4}$/.test(v) ? v.split('-').reverse().join('-') : v);

/** The form of one service completed by our team. Its fields come from the server, which also checks them. */
export function AssistedForm({ service, genders, onCreated }: { service: AssistedServiceDef; genders: string[]; onCreated: () => void }) {
  const { colors } = useTheme();
  const [values, setValues] = useState<Record<string, string>>({});
  const [people, setPeople] = useState([newPerson()]);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestKey = useRef('');

  // A changed form is a new request with a new key. An unchanged one keeps its key, so sending it again after
  // a lost reply returns the first request instead of paying twice.
  const changed = () => { requestKey.current = ''; setError(''); };
  const set = (key: string, value: string) => { setValues((v) => ({ ...v, [key]: value })); changed(); };
  const setPerson = (index: number, change: Partial<ReturnType<typeof newPerson>>) => { setPeople((list) => list.map((p, i) => (i === index ? { ...p, ...change } : p))); changed(); };

  const problem = (): string => {
    for (const f of service.fields) {
      const value = (values[f.key] || '').trim();
      if (f.type === 'people') {
        if (people.some((p) => p.name.trim().length < 2 || !p.age || !p.gender)) return 'Enter the name, age and gender of every person.';
      } else if (!value) {
        if (f.required) return `${f.label} is required.`;
      } else if (f.type === 'date' && !/^\d{2}-\d{2}-\d{4}$/.test(value)) return `${f.label}: enter the date as DD-MM-YYYY.`;
      else if (f.pattern && !new RegExp(f.pattern).test(value)) return `${f.label}: ${f.hint || 'enter a valid value'}.`;
    }
    if (service.payFirst && !(Number(amount) >= 1)) return 'Enter a valid amount.';
    return '';
  };

  const send = async () => {
    setBusy(true);
    setError('');
    if (!requestKey.current) requestKey.current = newKey();
    const details: Record<string, any> = { people };
    service.fields.forEach((f) => { if (f.type !== 'people') details[f.key] = f.type === 'date' ? toIso(values[f.key] || '') : values[f.key]; });
    try {
      await createServiceRequest({ service: service.id, details, amount: service.payFirst ? amount : undefined, idempotency_key: requestKey.current });
      setValues({}); setPeople([newPerson()]); setAmount(''); changed();
      Alert.alert(service.payFirst ? 'Paid' : 'Request sent', service.payFirst ? 'Our team is completing it. You can follow it below.' : 'We will send you the price here. You pay only after you accept it.');
    } catch (e: any) {
      setError(e?.response ? apiError(e, 'The request could not be sent.') : 'The reply was lost. Check your requests below before trying again.');
    } finally {
      setBusy(false);
      onCreated();
    }
  };

  const submit = () => {
    const wrong = problem();
    if (wrong) return setError(wrong);
    if (!service.payFirst) return send();
    Alert.alert('Confirm payment', `Pay ${inr(amount)} from your wallet for ${service.label.toLowerCase()}?`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Pay', onPress: send }]);
  };

  const renderField = (f: ServiceField) => {
    const value = values[f.key] || '';
    if (f.type === 'choice') return <Pills key={f.key} label={f.label} options={(f.options || []).map((o) => ({ value: o, label: o }))} selected={value} onPress={(v) => set(f.key, v)} />;
    if (f.type === 'date') return <Field key={f.key} label={f.label} value={value} placeholder="DD-MM-YYYY" keyboard="number-pad" maxLength={10} onChange={(v) => set(f.key, typeDate(v))} />;
    if (f.type !== 'people') {
      return (
        <Field key={f.key} label={f.label} value={value} hint={f.hint} maxLength={f.max} multiline={f.max === 300} keyboard={f.type === 'digits' ? 'number-pad' : 'default'} caps={f.upper ? 'characters' : 'words'}
          onChange={(v) => set(f.key, f.type === 'digits' ? v.replace(/\D/g, '') : f.upper ? v.toUpperCase().replace(/\s/g, '') : v)} />
      );
    }
    return (
      <View key={f.key} style={{ marginBottom: 12 }}>
        <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, marginBottom: 8 }}>{f.label}</Text>
        {people.map((p, i) => (
          <View key={i} style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 12, padding: 12, marginBottom: 8 }}>
            {people.length > 1 && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove person ${i + 1}`} hitSlop={8} onPress={() => { setPeople((list) => list.filter((_, n) => n !== i)); changed(); }} style={{ alignSelf: 'flex-end' }}>
                <Text style={{ color: colors.error, fontSize: 12, fontWeight: '700' }}>Remove</Text>
              </TouchableOpacity>
            )}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 3 }}><Field label="Full name" value={p.name} caps="words" maxLength={80} onChange={(name) => setPerson(i, { name })} /></View>
              <View style={{ flex: 1 }}><Field label="Age" value={p.age} keyboard="number-pad" maxLength={3} onChange={(age) => setPerson(i, { age: age.replace(/\D/g, '') })} /></View>
            </View>
            <Pills options={genders.map((g) => ({ value: g, label: g }))} selected={p.gender} onPress={(gender) => setPerson(i, { gender })} />
          </View>
        ))}
        {people.length < (f.max || 6) && <KitButton title="Add person" outline onPress={() => { setPeople((list) => [...list, newPerson()]); changed(); }} />}
      </View>
    );
  };

  return (
    <View pointerEvents={busy ? 'none' : 'auto'}>
      {service.fields.map(renderField)}
      {service.payFirst && <Field label="Amount (₹)" value={amount} keyboard="decimal-pad" onChange={(v) => { setAmount(v.replace(/[^\d.]/g, '')); changed(); }} />}
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.error, fontSize: 13, marginBottom: 10 }}>{error}</Text>}
      <KitButton title={service.payFirst ? 'Continue' : 'Request price'} onPress={submit} busy={busy} />
      <Text style={{ fontSize: 12, lineHeight: 17, color: colors.textLight, marginTop: 8 }}>
        {service.payFirst ? 'Our team completes this payment. If it is not possible, the money returns to your wallet.' : 'Our team checks the price and books it for you. Fares can change until you pay.'}
      </Text>
    </View>
  );
}

/** The user's own requests of one category, with pay and cancel. Reloads when `version` changes. */
export function MyRequests({ category, version, title, hideEmpty }: { category: 'recharge' | 'travel'; version: number; title: string; hideEmpty?: boolean }) {
  const { colors } = useTheme();
  const [rows, setRows] = useState<ServiceRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async (next = 1) => {
    setLoading(true);
    setError('');
    try {
      const found = await fetchMyRequests(category, next);
      setRows((old) => (next === 1 ? found.requests : [...old, ...found.requests.filter((r) => !old.some((o) => o.id === r.id))]));
      if (next === 1 || found.total) setTotal(found.total);
      setPage(next);
    } catch (e) {
      setError(apiError(e, 'Could not load your requests.'));
    } finally { setLoading(false); }
  }, [category]);
  useEffect(() => { load(); }, [load, version]);

  const act = async (r: ServiceRequest, pay: boolean) => {
    setBusy(r.id);
    try {
      if (pay) await payServiceRequest(r.id, Number(r.amount)); else await cancelServiceRequest(r.id);
      if (pay) Alert.alert('Paid', 'Our team is booking it.');
    } catch (e: any) {
      Alert.alert('Not done', e?.response ? apiError(e, 'Please try again.') : 'The reply was lost. Check the status before trying again.');
    } finally { setBusy(''); }
    load();
  };
  const ask = (r: ServiceRequest, pay: boolean) => Alert.alert(pay ? 'Confirm payment' : 'Cancel this request?', pay ? `Pay ${inr(Number(r.amount))} from your wallet for ${r.service_label.toLowerCase()}, ${r.summary}?` : r.summary, [
    { text: pay ? 'Cancel' : 'Keep it', style: 'cancel' }, { text: pay ? 'Pay' : 'Cancel request', style: pay ? 'default' : 'destructive', onPress: () => act(r, pay) },
  ]);

  if (hideEmpty && !rows.length) return null;
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 6 }}>{title}</Text>
      {!!error && <ListState error={error} onRetry={() => load()} />}
      {!error && !rows.length && <Text style={{ color: colors.textLight, fontSize: 13 }}>{loading ? 'Loading...' : 'No requests yet.'}</Text>}
      {rows.map((r) => (
        <View key={r.id} style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 12, padding: 12, marginTop: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13.5 }}>{r.service_label}</Text>
              <Text style={{ color: colors.text, fontSize: 12.5, marginTop: 2 }}>{r.summary}</Text>
              <Text style={{ color: colors.textMid, fontSize: 11, marginTop: 3 }}>{r.request_no} · {new Date(r.created_at).toLocaleString('en-IN')}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              {r.amount !== null && <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13.5 }}>{inr(r.amount)}</Text>}
              <Text style={{ color: REQUEST_STATUS[r.status]?.color, fontWeight: '700', fontSize: 11, marginTop: 2 }}>{REQUEST_STATUS[r.status]?.label || r.status}</Text>
            </View>
          </View>
          {!!r.reference && <Text selectable style={{ color: colors.text, fontSize: 12.5, fontWeight: '700', marginTop: 6 }}>Reference: {r.reference}</Text>}
          {!!r.staff_note && <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 4 }}>{r.staff_note}</Text>}
          {(r.status === 'REQUESTED' || r.status === 'QUOTED') && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <KitButton flex outline title="Cancel" disabled={!!busy} onPress={() => ask(r, false)} />
              {r.status === 'QUOTED' && <KitButton flex title={`Pay ${inr(Number(r.amount))}`} busy={busy === r.id} disabled={!!busy} onPress={() => ask(r, true)} />}
            </View>
          )}
        </View>
      ))}
      {rows.length > 0 && rows.length < total && <View style={{ marginTop: 10 }}><KitButton outline title="Load more" busy={loading} onPress={() => load(page + 1)} /></View>}
    </View>
  );
}
