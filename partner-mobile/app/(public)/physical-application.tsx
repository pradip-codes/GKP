import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, KeyboardAvoidingView, Linking, Platform } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { apiError, Field, KitButton, ListState, Pills, ScreenHeader } from '../../components/ScreenKit';

const CUSTOMER_KEYS = ['aadhaar_linked_mobile', 'pan_name', 'dob', 'pan_number', 'mother_name', 'personal_email', 'company_name', 'designation', 'flat_no', 'sub_area', 'landmark', 'pincode', 'city', 'state', 'company_address', 'bank_ref_number', 'vkyc_url'] as const;
const STAGE_KEYS = ['appcode_status', 'soft_approval_status', 'vkyc_stage', 'iqa_stage'] as const;
const BANK_KEYS = ['dispatch_status', 'bank_remark', 'final_status', 'app_file_generated', 'decline_reason'] as const;
type Key = (typeof CUSTOMER_KEYS)[number] | (typeof STAGE_KEYS)[number] | (typeof BANK_KEYS)[number];
type Form = Record<Key, string>;

const list = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
const OPTIONS: Partial<Record<Key, { label: string; options: { value: string; label: string }[] }>> = {
  appcode_status: { label: 'Appcode status', options: list('None', 'Appcode Send', 'Appcode Pending', 'Appcode submit') },
  soft_approval_status: { label: 'Soft approval', options: list('None', 'Approve', 'Decline', 'EQT', 'Technical Error') },
  vkyc_stage: { label: 'VKYC stage', options: list('None', 'Pending', 'Complete', 'Failed') },
  iqa_stage: { label: 'IQA stage', options: list('None', 'IQT Send', 'IQT Pending', 'IQT Complete', 'Blaze Continue', 'Blaze Decline') },
  dispatch_status: { label: 'Dispatch status', options: list('None', 'Dispatch Pending', 'Dispatch Complete', 'Dispatch Not Available', 'Digital Dispatch', 'Physical Dispatch', 'E-Sign Pending', 'E-sign Complete', 'RTB(Error)') },
  app_file_generated: { label: 'App file generated', options: list('None', 'Yes', 'No') },
  final_status: { label: 'Final status', options: list('None', 'In-Process', 'Approve', 'Decline', 'Technical Error') },
};

/** Bank application number rules, same as the website's bankAppNumberUtils. */
const bankNumberRule = (data: any) => {
  const name = `${data?.bank_name || ''} ${data?.product_name || ''}`.toUpperCase();
  const id = String(data?.bank_id || '');
  if (id === 'e7c2c604-139d-4fcf-a87c-695633535a02' || name.includes('SBI') || name.includes('STATE BANK')) return { strip: /\D/g, max: 13, ok: /^\d{13}$/, hint: '13 digits' };
  if (['f0b5742d-f04d-4a91-b162-6009ddf6e345', '1eacfa67-1187-48c7-adde-8a6edcfe9969'].includes(id) || /HDFC|TATA/.test(name)) return { strip: /[^A-Z0-9]/g, max: 25, ok: /^[A-Z0-9]{8,25}$/, hint: '8 to 25 letters and numbers' };
  if (name.includes('AXIS')) return { strip: /[^A-Z0-9-]/g, max: 30, ok: /^[A-Z0-9-]{5,30}$/, hint: 'For example C1-00000080375505-C1' };
  return { strip: /[^A-Z0-9\-_/]/g, max: 30, ok: /^.*$/, hint: 'As given by the bank' };
};

const dobText = (raw: any) => {
  const s = String(raw || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('-');
  if (!s.includes('T')) return s;
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : [String(d.getDate()).padStart(2, '0'), String(d.getMonth() + 1).padStart(2, '0'), d.getFullYear()].join('-');
};
const typeDob = (v: string) => {
  const n = v.replace(/\D/g, '').slice(0, 8);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4)].filter(Boolean).join('-');
};
const realDob = (v: string) => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(v);
  if (!m) return false;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[1]) && d < new Date() && Number(m[3]) > 1900;
};
/** Accepts a pasted link or just the code at the end of it. */
const tokenFrom = (v: string) => decodeURIComponent((v.trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || '').trim());

export default function PhysicalApplicationScreen() {
  const { colors } = useTheme();
  const { userRole } = useAuth();
  // The website shows the bank decision to anyone with the link; here only admin roles get it
  const isStaff = ['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(String(userRole || '').toUpperCase());
  const params = useLocalSearchParams<{ id?: string; token?: string }>();
  const linkToken = String(params.token || params.id || '');
  const [token, setToken] = useState(linkToken);
  const [typed, setTyped] = useState('');
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => { if (linkToken) setToken(linkToken); }, [linkToken]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true); setError(''); setData(null); setForm(null); setDone(false); setStep(0); setErrors({});
    try {
      const d = (await apiClient.get(`/applications/physical-application/${encodeURIComponent(token)}`)).data?.data;
      if (!d) throw new Error('This link is not valid or has expired.');
      const pd = d.physical_details || {};
      const cust = d.customer || {};
      const first = (...v: any[]) => String(v.find((x) => x !== null && x !== undefined && x !== '') ?? '');
      const next = {} as Form;
      [...CUSTOMER_KEYS, ...BANK_KEYS].forEach((k) => { next[k] = first(d[k], pd[k]); });
      STAGE_KEYS.forEach((k) => { next[k] = first(d[k], pd[k], 'None'); });
      (['dispatch_status', 'final_status', 'app_file_generated'] as const).forEach((k) => { next[k] = next[k] || 'None'; });
      next.aadhaar_linked_mobile = first(pd.aadhaar_linked_mobile, cust.mobile);
      next.pan_name = first(pd.pan_name, cust.full_name);
      next.pan_number = first(pd.pan_number, cust.pan_number);
      next.personal_email = first(pd.personal_email, cust.email);
      next.dob = dobText(first(pd.dob, cust.dob));
      next.city = first(pd.city, cust.city);
      next.state = first(pd.state, cust.state);
      next.pincode = first(pd.pincode, cust.pincode);
      setData(d); setForm(next);
    } catch (e) {
      setError(apiError(e, 'This link is not valid or has expired.'));
    } finally {
      setLoading(false);
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const set = (k: Key, v: string) => { setForm((f) => (f ? { ...f, [k]: v } : f)); setErrors((e) => ({ ...e, [k]: undefined })); };
  const process = String(data?.process_type || '').toLowerCase();
  const digital = /linked|share|direct|link/.test(process);
  const punch = process.includes('punch');
  const steps = [...(digital ? [] : ['Customer details']), 'Appcode & VKYC', ...(isStaff ? ['Bank & final'] : [])];
  const current = steps[Math.min(step, steps.length - 1)];
  const last = step >= steps.length - 1;
  const rule = bankNumberRule(data);

  const check = (): boolean => {
    if (!form) return false;
    const bad: Partial<Record<Key, string>> = {};
    if (current === 'Customer details') {
      if (!form.pan_name.trim()) bad.pan_name = 'Enter the name on the PAN card';
      if (!/^[6-9]\d{9}$/.test(form.aadhaar_linked_mobile)) bad.aadhaar_linked_mobile = 'Enter a 10-digit mobile number';
      if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(form.pan_number)) bad.pan_number = 'Enter a valid PAN, for example ABCDE1234F';
      if (!realDob(form.dob)) bad.dob = 'Enter the date as DD-MM-YYYY';
      if (form.personal_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.personal_email)) bad.personal_email = 'Enter a valid email address';
      if (form.pincode && !/^\d{6}$/.test(form.pincode)) bad.pincode = 'Enter a 6-digit pincode';
    }
    const numberShown = current === 'Appcode & VKYC' || (current === 'Customer details' && data?.is_sbi);
    if (numberShown && form.bank_ref_number && !rule.ok.test(form.bank_ref_number)) bad.bank_ref_number = `Check the number: ${rule.hint}`;
    if (form.vkyc_url && !/^https?:\/\/\S+$/i.test(form.vkyc_url)) bad.vkyc_url = 'The link must start with https://';
    setErrors(bad);
    return !Object.keys(bad).length;
  };

  const next = async () => {
    if (!form || !check()) return;
    if (!last) return setStep(step + 1);
    setSubmitting(true); setError('');
    // Customer details are always sent: the server blanks any that are left out
    const keys: Key[] = [...CUSTOMER_KEYS, ...STAGE_KEYS, ...(isStaff ? BANK_KEYS : [])];
    try {
      await apiClient.post(`/applications/physical-application/${encodeURIComponent(token)}/submit`, Object.fromEntries(keys.map((k) => [k, form[k].trim()])));
      setDone(true);
    } catch (e) {
      setError(apiError(e, 'Could not submit. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const text = (k: Key, label: string, extra: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field label={label} value={form![k]} onChange={(v) => set(k, v)} error={errors[k]} {...extra} />
  );
  const choice = (k: Key) => <Pills label={OPTIONS[k]!.label} options={OPTIONS[k]!.options} selected={form![k]} onPress={(v) => {
    set(k, v);
    if (k === 'app_file_generated' && v === 'Yes') set('final_status', 'Approve');
  }} />;
  const bankNumber = () => text('bank_ref_number', 'Bank application number', { onChange: (v) => set('bank_ref_number', v.toUpperCase().replace(rule.strip, '').slice(0, rule.max)), caps: 'characters', hint: rule.hint });
  const vkyc = () => (
    <>
      {text('vkyc_url', 'VKYC link', { caps: 'none', keyboard: 'url' })}
      {/^https?:\/\/\S+$/i.test(form!.vkyc_url) && <View style={{ marginBottom: 14 }}><KitButton title="Open VKYC link" icon="external-link" outline onPress={() => { Linking.openURL(form!.vkyc_url).catch(() => setErrors((e) => ({ ...e, vkyc_url: 'Could not open this link' }))); }} /></View>}
    </>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Application Form" subtitle={data ? [data.bank_name, data.product_name].filter(Boolean).join(' • ') : 'Complete your card or loan application'} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {loading && <ListState loading />}
          {!loading && !form && (
            <Card>
              {!!error && <Text style={{ color: colors.error, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
              <Field label="Application link" value={typed} onChange={setTyped} caps="none" placeholder="Paste the link you received" hint="The link is in the SMS or WhatsApp message from GharKaPaisa" />
              <KitButton title="Open form" disabled={!typed.trim()} onPress={() => {
                let t = '';
                try { t = tokenFrom(typed); } catch { /* malformed escape in the pasted text */ }
                if (!t) return setError('That does not look like an application link.');
                if (t === token) load(); else setToken(t);
              }} />
            </Card>
          )}
          {done && (
            <Card>
              <Text style={{ fontWeight: '800', fontSize: 17, color: colors.success }}>Details submitted</Text>
              <Text style={{ color: colors.textMid, marginVertical: 10, lineHeight: 20 }}>Your details for application {data?.app_number} have been saved.</Text>
              <KitButton title="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/' as any))} />
            </Card>
          )}
          {!loading && form && !done && (
            <Card>
              <Text style={{ color: colors.textLight, fontSize: 12 }}>{data.app_number}{steps.length > 1 ? ` • Step ${step + 1} of ${steps.length}` : ''}</Text>
              <Text style={{ fontWeight: '800', fontSize: 17, color: colors.text, marginTop: 2, marginBottom: 14 }}>{current}</Text>
              {current === 'Customer details' && (
                <>
                  {data.is_sbi && bankNumber()}
                  {data.is_sbi && !punch && vkyc()}
                  {text('pan_name', 'Name as on PAN *', { caps: 'words' })}
                  {text('aadhaar_linked_mobile', 'Aadhaar linked mobile *', { keyboard: 'phone-pad', maxLength: 10, onChange: (v) => set('aadhaar_linked_mobile', v.replace(/\D/g, '')) })}
                  {text('pan_number', 'PAN number *', { caps: 'characters', maxLength: 10, onChange: (v) => set('pan_number', v.toUpperCase().replace(/[^A-Z0-9]/g, '')) })}
                  {text('dob', 'Date of birth *', { keyboard: 'number-pad', placeholder: 'DD-MM-YYYY', maxLength: 10, onChange: (v) => set('dob', typeDob(v)) })}
                  {text('mother_name', "Mother's name", { caps: 'words' })}
                  {text('personal_email', 'Personal email', { caps: 'none', keyboard: 'email-address' })}
                  {text('company_name', 'Company name', { caps: 'words' })}
                  {text('designation', 'Designation', { caps: 'words' })}
                  {text('flat_no', 'Flat / house no. and building')}
                  {text('sub_area', 'Area')}
                  {text('landmark', 'Landmark')}
                  {text('pincode', 'Pincode', { keyboard: 'number-pad', maxLength: 6, onChange: (v) => set('pincode', v.replace(/\D/g, '')) })}
                  {text('city', 'City', { caps: 'words' })}
                  {text('state', 'State', { caps: 'words' })}
                  {text('company_address', 'Company address', { multiline: true })}
                </>
              )}
              {current === 'Appcode & VKYC' && <>{bankNumber()}{vkyc()}{STAGE_KEYS.map((k) => <React.Fragment key={k}>{choice(k)}</React.Fragment>)}</>}
              {current === 'Bank & final' && (
                <>
                  {choice('dispatch_status')}
                  {choice('app_file_generated')}
                  {form.app_file_generated === 'Yes' && <Text style={{ color: colors.warning, fontSize: 12, marginBottom: 12 }}>Submitting with "Yes" marks this application as approved.</Text>}
                  {choice('final_status')}
                  {form.final_status === 'Decline' && text('decline_reason', 'Decline reason')}
                  {text('bank_remark', 'Bank remark', { multiline: true })}
                </>
              )}
              {!!error && <Text style={{ color: colors.error, fontSize: 13, marginBottom: 10 }}>{error}</Text>}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {step > 0 && <KitButton title="Back" outline flex disabled={submitting} onPress={() => setStep(step - 1)} />}
                <KitButton title={last ? 'Submit' : 'Next'} flex busy={submitting} onPress={next} />
              </View>
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
