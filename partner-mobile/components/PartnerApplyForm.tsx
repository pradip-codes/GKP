import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, Share, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import apiClient from '../services/api';
import { apiError, Field, KitButton, Pills, Sheet } from './ScreenKit';
import { Icon } from './Icon';
import {
  CO_BROWSING_URL, ProcessType, SUBMIT_LABELS, bankPageOf, bankRules, needsPan, processOptions, validateApply,
} from '../utils/applyForm';
import {
  CHILD_TYPES, FAMILY_FLOATER, GENDERS, MARITAL_STATUSES, MAX_CHILDREN, PolicyChild, PolicyForm, buildPolicyPayload, createPolicyForm,
  formatSumInsured, getAllowedPolicyTypes, getSpouseRelation, getSumInsuredOptions, getTenureOptions, validatePolicyForm,
} from '../utils/insuranceForm';
import { isSbiPincodeValid, negativeAreaOf, negativeAreaOptions, sbiPincodeCity, suggestSbiPincodes } from '../utils/sbiPincodes';

const ADOBE_LINK =
  'https://applyonline.hdfc.bank.in/cards/credit-cards.html?CHANNELSOURCE=TDCC&DEDUPE=N&DSACode=XYOH&LGcode=YOH5&LCcode=YOH5&LC2=A222&SMcode=S54558';

const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);
const choices = (list: string[]) => list.map((v) => ({ value: v, label: v }));

const openUrl = (url: string) =>
  Linking.openURL(url).catch(() => Alert.alert('Could not open the link', 'Please try again, or copy it from the application.'));

interface PhysicalResult { name: string; mobile: string; shareUrl: string; whatsappUrl: string; token: string }

/** Apply form of a product: the fields and process types follow the product's bank, as on the website. */
export function PartnerApplyForm({ product, payout, incentive, onClose }: {
  product: any | null; payout: number; incentive?: boolean; onClose: () => void;
}) {
  const [physical, setPhysical] = useState<PhysicalResult | null>(null);
  return (
    <>
      {/* The key starts every product with an empty form */}
      {product && <ApplySheet key={String(product.id)} product={product} payout={payout} incentive={incentive} onClose={onClose} onPhysical={setPhysical} />}
      <PhysicalSheet result={physical} onClose={() => setPhysical(null)} />
    </>
  );
}

function ApplySheet({ product, payout, incentive, onClose, onPhysical }: {
  product: any; payout: number; incentive?: boolean; onClose: () => void; onPhysical: (r: PhysicalResult) => void;
}) {
  const { colors } = useTheme();
  const rules = useMemo(() => bankRules(product), [product]);
  const options = useMemo(() => processOptions(rules), [rules]);

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [pan, setPan] = useState('');
  const [pincode, setPincode] = useState('');
  const [negativeArea, setNegativeArea] = useState('No');
  const [process, setProcess] = useState<ProcessType>('lead_punching');
  const [policy, setPolicy] = useState<PolicyForm>(() => createPolicyForm(product));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [adobe, setAdobe] = useState({ swcc: ADOBE_LINK, tdcc: ADOBE_LINK });

  const showAdobe = !rules.insurance && (rules.tataHdfc || rules.tataNeu);
  useEffect(() => {
    if (!showAdobe) return;
    apiClient.get('/settings').then((res) => {
      const s = res.data?.data || res.data || {};
      setAdobe({ swcc: s.hdfc_tata_neu_adobe_support_link || ADOBE_LINK, tdcc: s.tata_cobrand_hdfc_adobe_support_link || ADOBE_LINK });
    }).catch(() => {});
  }, [showAdobe]);

  const clearError = (key: string) => setErrors((prev) => ({ ...prev, [key]: '' }));
  const changePincode = (v: string) => {
    const pin = digits(v, 6);
    setPincode(pin);
    setNegativeArea(negativeAreaOf(pin));
    clearError('pincode');
  };

  const submit = async () => {
    if (submitting) return;
    const found = {
      ...validateApply(rules, process, { name, mobile, pan, pincode }),
      ...(rules.insurance ? validatePolicyForm(product, policy) : {}),
    };
    setErrors(found);
    setFormError(Object.keys(found).length > 0 ? 'Please correct the fields marked in red.' : '');
    if (Object.keys(found).length > 0) return;

    const customer = { product_id: product.id, full_name: name.trim(), country_code: '+91', mobile, process_type: process, agree_terms: true };
    const cleanPan = needsPan(rules, process) ? pan.trim() : undefined;
    const payload = rules.insurance
      ? { ...customer, ...buildPolicyPayload(policy) }
      : { ...customer, pan_number: cleanPan, pan: cleanPan, ...(rules.sbi ? { pincode, negative_area: negativeArea } : {}) };

    setSubmitting(true);
    try {
      const app = (await apiClient.post('/applications/partner-apply', payload)).data?.data || {};
      onClose();
      if (process === 'physical_process') {
        const token = String(app.tracking_token || app.token || app.share_url?.split('/').pop() || '');
        onPhysical({ name: name.trim(), mobile, shareUrl: app.share_url || '', whatsappUrl: app.whatsapp_url || '', token });
        return;
      }
      if (process === 'linked_share' && app.whatsapp_url) await openUrl(app.whatsapp_url);
      if (process === 'direct_bank') await openUrl(app.bank_url || bankPageOf(product));
      if (process === 'co_browsing') await openUrl(CO_BROWSING_URL);
      Alert.alert(
        'Lead saved',
        `${name.trim()} (${mobile}) was added for ${product.name}.${app.app_number ? ` Application #${app.app_number}.` : ''}`,
        [{ text: 'OK' }, { text: 'View Applications', onPress: () => router.push('/(app)/partner-applications?scope=my' as any) }]
      );
    } catch (e: any) {
      const message = apiError(e, 'Failed to process lead. Please try again.');
      setFormError(message);
      // The website opens the bank page even when the lead could not be saved, e.g. because it already exists
      const page = process === 'direct_bank' ? bankPageOf(product) : '';
      if (page) Alert.alert('Lead not saved', message, [{ text: 'Close' }, { text: 'Open bank page', onPress: () => openUrl(page) }]);
    } finally {
      setSubmitting(false);
    }
  };

  const suggestions = rules.sbi && pincode.length < 6 ? suggestSbiPincodes(pincode) : [];
  const city = sbiPincodeCity(pincode);

  return (
    <Sheet
      visible
      title={`Apply for ${product.name}`}
      onClose={onClose}
      footer={
        <>
          <KitButton title="Cancel" outline onPress={onClose} disabled={submitting} flex />
          <KitButton title={SUBMIT_LABELS[process]} onPress={submit} busy={submitting} flex />
        </>
      }
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary, backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' }}>
          {String(product.category || '').replace(/_/g, ' ').toUpperCase()}
        </Text>
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid }}>
          {rules.insurance ? `Provider: ${product.insurance_provider || 'N/A'}` : `Bank: ${product.bank_name || product.bank_code || 'Partner Bank'}`}
        </Text>
        <Text style={{ fontSize: 12, color: colors.textMid }}>
          {incentive ? 'Incentive' : 'Payout'}: <Text style={{ fontWeight: '800', color: colors.success }}>{payout > 0 || !incentive ? `₹${payout.toLocaleString('en-IN')}` : 'Not announced yet'}</Text>
        </Text>
      </View>

      {showAdobe && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          <KitButton title="Adobe Support (SWCC)" icon="file-text" color="#CC0000" onPress={() => openUrl(adobe.swcc)} />
          {rules.tataHdfc && <KitButton title="Adobe Support (TDCC)" icon="file-text" color="#4338CA" onPress={() => openUrl(adobe.tdcc)} />}
        </View>
      )}

      <Field label="1. Customer Name *" value={name} placeholder="Enter customer full name" caps="words" error={errors.name}
        onChange={(v) => { setName(v); clearError('name'); }} />
      <Field label="2. Mobile Number (+91) *" value={mobile} placeholder="Enter 10-digit mobile number" keyboard="phone-pad" maxLength={10} error={errors.mobile}
        onChange={(v) => { setMobile(digits(v, 10)); clearError('mobile'); }} />

      {needsPan(rules, process) && (
        <Field label="PAN Card Number *" value={pan} placeholder="Enter 10-digit PAN (e.g. ABCDE1234F)" caps="characters" maxLength={10} error={errors.pan}
          onChange={(v) => { setPan(v.toUpperCase()); clearError('pan'); }} />
      )}

      {rules.sbi && (
        <>
          <Field label="Enter Pincode *" value={pincode} placeholder="Enter 6-digit Pincode" keyboard="number-pad" maxLength={6}
            error={errors.pincode || (pincode.length === 6 && !isSbiPincodeValid(pincode) ? "You can't add lead for this pincode" : '')}
            hint={city ? `Location: ${city}` : undefined}
            onChange={changePincode} />
          {suggestions.length > 0 && (
            <OptionList options={suggestions.map(([pin, place]) => ({ value: pin, label: `${pin}  ${place}` }))} onSelect={changePincode} />
          )}
          <NegativeArea value={negativeArea} onChange={setNegativeArea} />
        </>
      )}

      {rules.insurance && <PolicyFields product={product} value={policy} errors={errors} onChange={(next) => { setPolicy(next); setErrors({}); }} />}

      {options.length > 0 && (
        <View>
          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 6 }}>3. Process By *</Text>
          {options.map((o) => {
            const on = process === o.id;
            return (
              <TouchableOpacity
                key={o.id}
                onPress={() => { setProcess(o.id); clearError('pan'); }}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={o.title}
                style={{ flexDirection: 'row', gap: 12, padding: 12, marginBottom: 10, borderRadius: 12, borderWidth: 2, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}
              >
                <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: on ? colors.primary : colors.textLight, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                  {on && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{o.title}</Text>
                  <Text style={{ fontSize: 11.5, color: colors.textMid, marginTop: 2 }}>{o.text}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {!!formError && <Text style={{ fontSize: 13, fontWeight: '700', color: colors.error, marginTop: 4 }}>{formError}</Text>}
    </Sheet>
  );
}

function OptionList({ options, onSelect }: { options: { value: string; label: string }[]; onSelect: (v: string) => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 200, marginTop: -6, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.card }}>
      {options.map((o) => (
        <TouchableOpacity key={o.value} onPress={() => onSelect(o.value)} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{o.label}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

/** Filled in from the pincode; can be changed by searching the S8 cities. */
function NegativeArea({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const all = useMemo(() => (open ? negativeAreaOptions() : []), [open]);
  const q = search.trim().toUpperCase();
  const shown = all.filter((o) => o.toUpperCase().includes(q)).slice(0, 30);
  const negative = value.startsWith('Yes');
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>Negative Area (S8 Location Check)</Text>
      <TouchableOpacity
        onPress={() => { setOpen(!open); setSearch(''); }}
        accessibilityRole="button"
        accessibilityLabel={`Negative Area, ${value}`}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, borderColor: negative ? colors.error : colors.inputBorder, backgroundColor: negative ? colors.errorSoft : colors.inputBg }}
      >
        <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: negative ? colors.error : colors.text }}>{value === 'No' ? 'No (Standard Area)' : value}</Text>
        <Icon name="chevron-down" size={16} color={colors.textMid} />
      </TouchableOpacity>
      {open && (
        <View style={{ marginTop: 8 }}>
          <Field label="Search city" value={search} onChange={setSearch} placeholder="Type a city name" />
          <OptionList options={shown.map((o) => ({ value: o, label: o === 'No' ? 'No (Standard Area)' : o }))} onSelect={(v) => { onChange(v); setOpen(false); }} />
        </View>
      )}
    </View>
  );
}

function PolicyFields({ product, value, errors, onChange }: { product: any; value: PolicyForm; errors: Record<string, string>; onChange: (v: PolicyForm) => void }) {
  const { colors } = useTheme();
  const amounts = getSumInsuredOptions(product);
  const tenures = getTenureOptions(product);
  const types = getAllowedPolicyTypes(product);
  const relation = getSpouseRelation(value.gender);
  const set = (patch: Partial<PolicyForm>) => onChange({ ...value, ...patch });
  const setChild = (i: number, patch: Partial<PolicyChild>) => set({ children: value.children.map((c, n) => (n === i ? { ...c, ...patch } : c)) });
  const problem = (key: string) => (errors[key] ? <Text style={{ fontSize: 11, color: colors.error, marginTop: -8, marginBottom: 10 }}>{errors[key]}</Text> : null);

  return (
    <>
      {amounts.length > 0 ? (
        <>
          <Pills label="Sum Assured *" options={amounts.map((a) => ({ value: String(a), label: formatSumInsured(a) }))} selected={value.sum_insured} onPress={(v) => set({ sum_insured: v })} />
          {problem('sum_insured')}
        </>
      ) : (
        <Field label="Sum Assured (₹) *" value={value.sum_insured} placeholder="Enter amount" keyboard="number-pad" error={errors.sum_insured} onChange={(v) => set({ sum_insured: digits(v, 12) })} />
      )}
      {tenures.length > 0 ? (
        <>
          <Pills label="Policy Tenure *" options={choices(tenures)} selected={value.policy_tenure} onPress={(v) => set({ policy_tenure: v })} />
          {problem('policy_tenure')}
        </>
      ) : (
        <Field label="Policy Tenure *" value={value.policy_tenure} placeholder="e.g. 1 Year" maxLength={50} error={errors.policy_tenure} onChange={(v) => set({ policy_tenure: v })} />
      )}
      <Pills label="Policy Type *" options={choices(types)} selected={value.policy_type} onPress={(v) => set({ policy_type: v })} />
      {types.length === 0 && !errors.policy_type && (
        <Text style={{ fontSize: 12, color: colors.error, marginTop: -8, marginBottom: 10 }}>Policy Type is not configured for this policy. Please contact the administrator.</Text>
      )}
      {problem('policy_type')}

      {value.policy_type === FAMILY_FLOATER && (
        <View style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginBottom: 10 }}>Family Details</Text>
          <Pills label="Gender *" options={choices(GENDERS)} selected={value.gender} onPress={(v) => set({ gender: v })} />
          {problem('gender')}
          <Pills label="Marital Status *" options={choices(MARITAL_STATUSES)} selected={value.marital_status} onPress={(v) => set({ marital_status: v })} />
          {problem('marital_status')}
          {value.marital_status === 'Married' && (
            <>
              <Field label={`${relation} Name *`} value={value.spouse_name} maxLength={100} caps="words" error={errors.spouse_name} onChange={(v) => set({ spouse_name: v })} />
              <Field label={`${relation} Age *`} value={value.spouse_age} keyboard="number-pad" error={errors.spouse_age} onChange={(v) => set({ spouse_age: digits(v, 3) })} />
            </>
          )}
          {value.children.map((child, i) => (
            <View key={i} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
              <Pills label={`Child ${i + 1} *`} options={choices(CHILD_TYPES)} selected={child.type} onPress={(v) => setChild(i, { type: v })} />
              {problem(`child_${i}_type`)}
              <Field label="Name *" value={child.name} maxLength={100} caps="words" error={errors[`child_${i}_name`]} onChange={(v) => setChild(i, { name: v })} />
              <Field label="Age *" value={child.age} keyboard="number-pad" error={errors[`child_${i}_age`]} onChange={(v) => setChild(i, { age: digits(v, 3) })} />
              <View style={{ marginBottom: 12, alignItems: 'flex-start' }}>
                <KitButton title={`Remove child ${i + 1}`} outline color={colors.error} onPress={() => set({ children: value.children.filter((_, n) => n !== i) })} />
              </View>
            </View>
          ))}
          {value.children.length < MAX_CHILDREN && (
            <KitButton title={`+ Add Child (${value.children.length}/${MAX_CHILDREN})`} outline onPress={() => set({ children: [...value.children, { type: '', name: '', age: '' }] })} />
          )}
        </View>
      )}
    </>
  );
}

/** After a physical process lead: the customer's details are still needed. */
function PhysicalSheet({ result, onClose }: { result: PhysicalResult | null; onClose: () => void }) {
  const { colors } = useTheme();
  if (!result) return null;
  return (
    <Sheet visible title="Customer Details Needed" onClose={onClose}>
      <Text style={{ fontSize: 13, lineHeight: 20, color: colors.textMid, marginBottom: 16 }}>
        Lead created for <Text style={{ fontWeight: '800', color: colors.text }}>{result.name}</Text> ({result.mobile}). Complete the customer details (DOB, PAN, Address, Mother Name, Email, Company, Designation) yourself, or send the link to the customer.
      </Text>
      <View style={{ gap: 10 }}>
        {!!result.whatsappUrl && <KitButton title="Share Link to Customer via WhatsApp" icon="whatsapp" color="#128C4A" onPress={() => openUrl(result.whatsappUrl)} />}
        {!!result.shareUrl && <KitButton title="Copy or Share Customer Link" icon="share-2" outline onPress={() => { Share.share({ message: result.shareUrl }).catch(() => {}); }} />}
        <KitButton
          title="Fill Customer Details as Partner"
          icon="file-text"
          onPress={() => {
            onClose();
            router.push((result.token ? `/(public)/physical-application?token=${encodeURIComponent(result.token)}` : '/(app)/partner-applications?scope=my') as any);
          }}
        />
      </View>
    </Sheet>
  );
}
