import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { KeyboardModal as Modal } from '../KeyboardSpace';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../Icon';
import {
  BankCardForm, FINAL_STAGES, STATUS_FIELDS, formFromRecord, isValidDateInput, saveBankCardDetails, saveBankCardStatus,
} from './bankCards';

interface Props {
  visible: boolean;
  record: any;
  sbi: boolean;
  initialTab?: 'details' | 'status';
  onClose: () => void;
  onSaved: () => void;
}

const DETAIL_FIELDS: { key: string; label: string; keyboard?: 'numeric' | 'email-address'; multiline?: boolean }[] = [
  { key: 'dob', label: 'Date of Birth (YYYY-MM-DD)' },
  { key: 'mother_name', label: "Mother's Name" },
  { key: 'residence_address', label: 'Residence Address', multiline: true },
  { key: 'company_name', label: 'Company Name' },
  { key: 'designation', label: 'Designation' },
  { key: 'email', label: 'Email', keyboard: 'email-address' },
  { key: 'official_email', label: 'Official Email', keyboard: 'email-address' },
  { key: 'gross_monthly_income', label: 'Gross Monthly Income (₹)', keyboard: 'numeric' },
];

export const BankCardEditModal: React.FC<Props> = ({ visible, record, sbi, initialTab = 'details', onClose, onSaved }) => {
  const { colors: C } = useTheme();
  const [tab, setTab] = useState<'details' | 'status'>(initialTab);
  const [form, setForm] = useState<BankCardForm>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const next = formFromRecord(record, sbi);
    next.final_stage = FINAL_STAGES.find(s => s.toLowerCase() === next.final_stage.toLowerCase()) || next.final_stage;
    setForm(next);
    setTab(initialTab);
  }, [visible, record, sbi, initialTab]);

  const set = (key: string, value: string) => setForm(f => ({ ...f, [key]: value }));
  const declined = form.final_stage === 'Declined';

  const save = async () => {
    if (form.dob && !isValidDateInput(form.dob.trim())) {
      Alert.alert('Check the date', 'Enter the date of birth as YYYY-MM-DD, for example 1990-05-21.');
      return;
    }
    if (form.gross_monthly_income && !/^\d+(\.\d{1,2})?$/.test(form.gross_monthly_income.trim())) {
      Alert.alert('Check the income', 'Gross monthly income must be a number.');
      return;
    }
    if (tab === 'status' && !form.final_stage) {
      Alert.alert('Required', 'Select a final stage');
      return;
    }
    if (tab === 'status' && declined && !form.decline_description?.trim()) {
      Alert.alert('Required', 'Enter a decline reason');
      return;
    }
    setSaving(true);
    try {
      if (tab === 'details') await saveBankCardDetails(record.id, form, sbi);
      else await saveBankCardStatus(record.id, form, sbi);
      Alert.alert('Saved', tab === 'details' ? 'Customer details updated' : 'Status updated');
      onSaved();
    } catch (e: any) {
      Alert.alert('Could not save', e?.response?.data?.message || 'Please try again');
    } finally {
      setSaving(false);
    }
  };

  const label = (text: string) => <Text style={{ fontSize: 12, fontWeight: '700', color: C.textLight, marginBottom: 5 }}>{text}</Text>;

  const input = (key: string, title: string, opts: { keyboard?: 'numeric' | 'email-address'; multiline?: boolean } = {}) => (
    <View key={key} style={{ marginBottom: 12 }}>
      {label(title)}
      <TextInput
        value={form[key] || ''}
        onChangeText={v => set(key, v)}
        keyboardType={opts.keyboard || 'default'}
        autoCapitalize={opts.keyboard === 'email-address' ? 'none' : 'sentences'}
        multiline={opts.multiline}
        style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 10, fontSize: 14, color: C.text, backgroundColor: C.inputBg, minHeight: opts.multiline ? 64 : undefined, textAlignVertical: opts.multiline ? 'top' : 'center' }}
      />
    </View>
  );

  const chips = (key: string, title: string, options: string[]) => (
    <View key={key} style={{ marginBottom: 14 }}>
      {label(title)}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {options.map(o => {
          const active = form[key] === o;
          return (
            <TouchableOpacity
              key={o}
              onPress={() => set(key, o)}
              accessibilityState={{ selected: active }}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: active ? C.primary : C.inputBg, borderWidth: 1, borderColor: active ? C.primary : C.border }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#fff' : C.text }}>{o}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: Platform.OS === 'ios' ? 54 : 16, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.border }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }} numberOfLines={1}>{record?.customer_name || 'Application'}</Text>
            <Text style={{ fontSize: 12, color: C.textLight }}>#{record?.application_no || ''}</Text>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Icon name="x" size={22} color={C.text} /></TouchableOpacity>
        </View>

        <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
          {([['details', 'Customer details'], ['status', 'Status']] as const).map(([k, t]) => (
            <TouchableOpacity key={k} onPress={() => setTab(k)} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 8, backgroundColor: tab === k ? C.primary : C.inputBg }}>
              <Text style={{ fontWeight: '800', fontSize: 13, color: tab === k ? '#fff' : C.text }}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          {tab === 'details' ? (
            <>
              {DETAIL_FIELDS.map(f => input(f.key, f.label, f))}
              {input(sbi ? 'pan_check_executive' : 'pan_check_executive_name', 'PAN Check Executive')}
              {sbi && input('resident_pin_comment', 'Resident Pincode Comment', { multiline: true })}
            </>
          ) : (
            <>
              {STATUS_FIELDS.map(f => chips(f.key, f.label, f.options))}
              {declined && (
                <View style={{ borderWidth: 1, borderColor: C.danger, borderRadius: 10, padding: 12, marginBottom: 14 }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: C.danger, marginBottom: 10 }}>Decline details</Text>
                  {input('decline_description', 'Reason *', { multiline: true })}
                  {input('decline_code', 'Decline Code')}
                  {chips('curable_solved', 'Curable Solved', ['No', 'Yes'])}
                  {input('curable_executive', 'Curable Executive')}
                  {input('other_comments', 'Other Comments', { multiline: true })}
                </View>
              )}
              {input('not_interested_comment', 'Not Interested Comment')}
              {input('kyc_pending_comment', 'KYC Pending Comment')}
              {input('timeline_note', 'Timeline Note', { multiline: true })}
            </>
          )}
        </ScrollView>

        <View style={{ padding: 12, paddingBottom: 24, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.border }}>
          <TouchableOpacity onPress={save} disabled={saving} style={{ backgroundColor: C.primary, borderRadius: 10, paddingVertical: 14, alignItems: 'center', opacity: saving ? 0.6 : 1 }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>{saving ? 'Saving...' : tab === 'details' ? 'Save details' : 'Save status'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};
