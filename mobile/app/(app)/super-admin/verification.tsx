import React, { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Field, KitButton, Pills, ScreenHeader, apiError } from '../../../components/ScreenKit';
import { useTheme } from '../../../contexts/ThemeContext';
import apiClient from '../../../services/api';

interface CheckField { name: string; label: string; number?: boolean; hint?: string }
interface Check { value: string; label: string; fields: CheckField[]; first?: string; firstLabel?: string; key?: string; second?: CheckField; note?: string }

const BANK_FIELDS: CheckField[] = [{ name: 'account_number', label: 'Account number' }, { name: 'ifsc', label: 'IFSC' }, { name: 'holder', label: 'Account holder name' }];

// The same checks as the website's Verification page. Aadhaar and driving licence take two steps.
const CHECKS: Check[] = [
  { value: 'pan', label: 'PAN', fields: [{ name: 'pan', label: 'PAN number' }] },
  { value: 'bank', label: 'Bank Account', fields: BANK_FIELDS },
  { value: 'bank-penny-drop', label: 'Bank (Penny Drop)', fields: BANK_FIELDS, note: 'This deposits a small amount in the account to confirm it.' },
  { value: 'aadhaar', label: 'Aadhaar', fields: [{ name: 'aadhaar', label: 'Aadhaar number', number: true }], first: 'aadhaar-otp', firstLabel: 'Send OTP', key: 'ref_id', second: { name: 'otp', label: 'OTP received by the person', number: true } },
  { value: 'gst', label: 'GST', fields: [{ name: 'gstin', label: 'GSTIN' }] },
  { value: 'licence', label: 'Driving Licence', fields: [{ name: 'licence', label: 'Licence number' }, { name: 'birth_date', label: 'Date of birth', hint: 'Year-month-day, for example 1995-08-21' }], first: 'licence-request', firstLabel: 'Start check', key: 'request_no' },
];
const title = (key: string) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default function VerificationScreen() {
  const { colors } = useTheme();
  const [active, setActive] = useState(CHECKS[0]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [reference, setReference] = useState(''); // from the first of two steps
  const [result, setResult] = useState<{ verified: boolean; message: string; details: Record<string, any> } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (check: Check) => { setActive(check); setForm({}); setConsent(false); setReference(''); setResult(null); setError(''); };
  const waiting = Boolean(active.first) && !reference;
  const fields = [...active.fields, ...(reference && active.second ? [active.second] : [])];

  const submit = async () => {
    setBusy(true); setError(''); setResult(null);
    try {
      const { data } = (await apiClient.post(`/verification/${waiting ? active.first : active.value}`, {
        ...form, consent, ...(reference && active.key ? { [active.key]: reference } : {}),
      }, { timeout: 90000 })).data;
      if (waiting) setReference(data[active.key!]);
      else setResult(data);
    } catch (e) {
      setError(apiError(e, 'The check could not be made.'));
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Verification" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
        <Pills options={CHECKS} selected={active.value} onPress={(value) => { if (!busy) open(CHECKS.find((c) => c.value === value)!); }} />
        {!!active.note && <Text style={{ color: colors.textMid, fontSize: 13, marginBottom: 12 }}>{active.note}</Text>}
        {fields.map((field) => (
          <Field key={`${active.value}-${field.name}`} label={field.label} hint={field.hint} value={form[field.name] || ''} caps="characters" keyboard={field.number ? 'number-pad' : undefined}
            editable={!busy && !(reference && field !== active.second)} onChange={(v) => { setForm((f) => ({ ...f, [field.name]: v })); setResult(null); }} />
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <Switch value={consent} onValueChange={setConsent} disabled={busy} accessibilityLabel="The person has agreed to this check" />
          <Text style={{ flex: 1, color: colors.text, fontSize: 13 }}>The person has agreed to this check.</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {!!reference && <KitButton outline title="Start again" disabled={busy} onPress={() => open(active)} />}
          <KitButton flex title={waiting ? active.firstLabel! : reference && !active.second ? 'Get result' : 'Verify'} busy={busy}
            disabled={!consent || fields.some((f) => !form[f.name]?.trim())} onPress={submit} />
        </View>
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.error, marginTop: 14, fontSize: 13.5, fontWeight: '600' }}>{error}</Text>}
        {!!result && (
          <View style={{ marginTop: 16, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: result.verified ? '#059669' : colors.error }}>{result.verified ? 'Verified' : 'Not verified'}</Text>
            {!result.verified && <Text style={{ color: colors.text, fontSize: 13, marginTop: 6 }}>{result.message}</Text>}
            {Object.entries(result.details || {}).filter(([, value]) => value).map(([key, value]) => (
              <Text key={key} selectable style={{ color: colors.text, fontSize: 13, marginTop: 6 }}><Text style={{ color: colors.textMid }}>{title(key)}: </Text>{String(value)}</Text>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
