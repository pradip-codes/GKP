import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Linking, ScrollView, Share, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import apiClient from '../services/api';
import { apiError, Field, KitButton, Pills, Sheet } from './ScreenKit';
import { Icon } from './Icon';
import {
  CO_BROWSING_URL, ProcessType, SUBMIT_LABELS, bankPageOf, bankRules, loanRequestOf, needsPan, processOptions, validateApply,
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
export function ProductApplyForm({ product, image, payout, incentive, onClose }: {
  product: any | null; image?: string | null; payout: number; incentive?: boolean; onClose: () => void;
}) {
  const [physical, setPhysical] = useState<PhysicalResult | null>(null);
  return (
    <>
      {/* The key starts every product with an empty form */}
      {product && <ApplySheet key={String(product.id)} product={product} image={image} payout={payout} incentive={incentive} onClose={onClose} onPhysical={setPhysical} />}
      <PhysicalSheet result={physical} onClose={() => setPhysical(null)} />
    </>
  );
}

function ApplySheet({ product, image, payout, incentive, onClose, onPhysical }: {
  product: any; image?: string | null; payout: number; incentive?: boolean; onClose: () => void; onPhysical: (r: PhysicalResult) => void;
}) {
  const { colors } = useTheme();
  const rules = useMemo(() => bankRules(product), [product]);
  const options = useMemo(() => processOptions(rules), [rules]);
  const loan = useMemo(() => loanRequestOf(product), [product]);

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [pan, setPan] = useState('');
  const [pincode, setPincode] = useState('');
  const [amount, setAmount] = useState('');
  const [tenure, setTenure] = useState('6 Months');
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
      ...(loan && !(Number(amount) > 0) ? { amount: 'Please enter the amount.' } : {}),
    };
    setErrors(found);
    setFormError(Object.keys(found).length > 0 ? 'Please correct the fields marked in red.' : '');
    if (Object.keys(found).length > 0) return;

    const customer = { product_id: product.id, full_name: name.trim(), country_code: '+91', mobile, process_type: process, agree_terms: true };
    const cleanPan = needsPan(rules, process) ? pan.trim() : undefined;
    const payload = rules.insurance
      ? { ...customer, ...buildPolicyPayload(policy) }
      : { ...customer, pan_number: cleanPan, pan: cleanPan, ...(rules.sbi ? { pincode, negative_area: negativeArea } : {}), ...(loan ? { [loan.amountKey]: Number(amount), tenure } : {}) };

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
        [{ text: 'OK' }, { text: 'View Applications', onPress: () => router.push('/(app)/applications' as any) }]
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
      title="Apply"
      onClose={onClose}
      footer={
        <View style={{ flex: 1, gap: 10 }}>
          {!!formError && <Text accessibilityRole="alert" style={{ fontSize: 13, fontWeight: '600', textAlign: 'center', color: colors.error }}>{formError}</Text>}
          <KitButton title={SUBMIT_LABELS[process]} onPress={submit} busy={submitting} large />
        </View>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 20, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
        <View style={{ width: 64, height: 46, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: image ? '#FFFFFF' : colors.primarySoft }}>
          {image ? <Image source={{ uri: image }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : <Icon name={rules.insurance ? 'umbrella' : 'credit-card'} size={22} color={colors.primary} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{product.name}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>
            {rules.insurance ? product.insurance_provider || 'Insurance' : product.bank_name || product.bank_code || 'Partner Bank'}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', maxWidth: 104 }}>
          <Text style={{ fontSize: 11, color: colors.textMid }}>{incentive ? 'Incentive' : 'Payout'}</Text>
          <Text style={{ fontSize: payout > 0 || !incentive ? 17 : 12, fontWeight: '800', textAlign: 'right', color: colors.success }}>
            {payout > 0 || !incentive ? `₹${payout.toLocaleString('en-IN')}` : 'Not announced yet'}
          </Text>
        </View>
      </View>

      <SectionTitle>Customer details</SectionTitle>
      <Field label="Full name *" icon="user" value={name} placeholder="As on PAN card" caps="words" error={errors.name}
        onChange={(v) => { setName(v); clearError('name'); }} />
      <Field label="Mobile number *" icon="smartphone" prefix="+91" value={mobile} placeholder="10-digit number" keyboard="phone-pad" maxLength={10} error={errors.mobile}
        onChange={(v) => { setMobile(digits(v, 10)); clearError('mobile'); }} />

      {needsPan(rules, process) && (
        <Field label="PAN number *" icon="id-card" value={pan} placeholder="ABCDE1234F" caps="characters" maxLength={10} error={errors.pan}
          onChange={(v) => { setPan(v.toUpperCase()); clearError('pan'); }} />
      )}

      {rules.sbi && (
        <>
          <Field label="Pincode *" icon="map-pin" value={pincode} placeholder="6-digit pincode" keyboard="number-pad" maxLength={6}
            error={errors.pincode || (pincode.length === 6 && !isSbiPincodeValid(pincode) ? "You can't add lead for this pincode" : '')}
            hint={city ? `Location: ${city}` : undefined}
            onChange={changePincode} />
          {suggestions.length > 0 && (
            <OptionList options={suggestions.map(([pin, place]) => ({ value: pin, label: `${pin}  ${place}` }))} onSelect={changePincode} />
          )}
          <NegativeArea value={negativeArea} onChange={setNegativeArea} />
        </>
      )}

      {loan && (
        <View style={{ marginTop: 8 }}>
          <SectionTitle>Amount and tenure</SectionTitle>
          <Field label={loan.amountLabel} value={amount} placeholder="Enter amount" keyboard="number-pad" maxLength={9} error={errors.amount}
            hint={amount ? `₹${Number(amount).toLocaleString('en-IN')}` : undefined}
            onChange={(v) => { setAmount(digits(v, 9)); clearError('amount'); }} />
          <Pills label="Tenure *" options={choices(loan.tenures)} selected={tenure} onPress={setTenure} />
        </View>
      )}

      {rules.insurance && (
        <View style={{ marginTop: 8 }}>
          <SectionTitle>Policy details</SectionTitle>
          <PolicyFields product={product} value={policy} errors={errors} onChange={(next) => { setPolicy(next); setErrors({}); }} />
        </View>
      )}

      {options.length > 0 && (
        <View style={{ marginTop: 8 }}>
          <SectionTitle>How do you want to apply?</SectionTitle>
          <View accessibilityRole="radiogroup" style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}>
            {options.map((o, i) => {
              const on = process === o.id;
              return (
                <TouchableOpacity
                  key={o.id}
                  onPress={() => { setProcess(o.id); clearError('pan'); }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${o.title}. ${o.text}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, backgroundColor: on ? colors.primarySoft : 'transparent' }}
                >
                  <Icon name={o.icon} size={20} color={on ? colors.primary : colors.textMid} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{o.title}</Text>
                    <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 1 }}>{o.text}</Text>
                  </View>
                  <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? colors.primary : colors.textLight, alignItems: 'center', justifyContent: 'center' }}>
                    {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {showAdobe && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          <KitButton title={rules.tataHdfc ? 'Adobe help (SWCC)' : 'Adobe help'} icon="external-link" outline onPress={() => openUrl(adobe.swcc)} />
          {rules.tataHdfc && <KitButton title="Adobe help (TDCC)" icon="external-link" outline onPress={() => openUrl(adobe.tdcc)} />}
        </View>
      )}
    </Sheet>
  );
}

function SectionTitle({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text accessibilityRole="header" style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginBottom: 10 }}>{children}</Text>;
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
      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>Negative area (S8 check)</Text>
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
          title="Fill Customer Details Myself"
          icon="file-text"
          onPress={() => {
            onClose();
            router.push((result.token ? `/(public)/physical-application?token=${encodeURIComponent(result.token)}` : '/(app)/applications') as any);
          }}
        />
      </View>
    </Sheet>
  );
}
