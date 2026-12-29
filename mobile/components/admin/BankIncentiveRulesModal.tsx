// Super Admin — Bank-wise Incentive Management.
// Mirrors the website EmployeeManagement "Bank-wise Incentive Rules" modal:
// one shared rule per bank for all employees assigned to that bank.
//   GET  /employees/bank-incentive-rules   → configured rules
//   POST /employees/bank-incentive-rules   → create / replace a bank's rule (Super Admin only)
//   GET  /banks/active                     → banks to pick from
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { KeyboardModal as Modal } from '../KeyboardSpace';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../Icon';

type TargetType = 'FIXED' | 'SALARY_BASED';

interface RuleForm {
  bank_id: string;
  target_type: TargetType;
  fixed_target: string;
  salary_divisor: string;
  bonus_per_card: string;
  effective_from: string;
  effective_to: string;
}

// 'YYYY-MM-DD' in local time (toISOString would shift the date to UTC).
const toLocalDateInput = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const formatRuleDate = (value: any) => {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value).slice(0, 10)
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const getDefaultForm = (): RuleForm => {
  const now = new Date();
  return {
    bank_id: '',
    target_type: 'FIXED',
    fixed_target: '40',
    salary_divisor: '1000',
    bonus_per_card: '200',
    effective_from: toLocalDateInput(new Date(now.getFullYear(), now.getMonth(), 1)),
    effective_to: toLocalDateInput(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function BankIncentiveRulesModal({ visible, onClose }: Props) {
  const { colors: C, isDark } = useTheme();
  const [form, setForm] = useState<RuleForm>(getDefaultForm);
  const [rules, setRules] = useState<any[]>([]);
  const [banks, setBanks] = useState<any[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchRules = async () => {
    setLoadingRules(true);
    try {
      const res = await apiClient.get('/employees/bank-incentive-rules');
      setRules(res.data?.success ? res.data.data || [] : []);
    } catch (err) {
      console.warn('Failed to fetch bank incentive rules:', err);
      setRules([]);
    } finally {
      setLoadingRules(false);
    }
  };

  const fetchBanks = async () => {
    try {
      const res = await apiClient.get('/banks/active');
      setBanks(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      console.warn('Failed to load active banks:', err);
      setBanks([]);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setForm(getDefaultForm());
    fetchRules();
    fetchBanks();
  }, [visible]);

  const set = (patch: Partial<RuleForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const save = async () => {
    if (
      !form.bank_id ||
      !form.effective_from ||
      !form.effective_to ||
      form.bonus_per_card === '' ||
      Number(form.bonus_per_card) < 0 ||
      Number.isNaN(Number(form.bonus_per_card)) ||
      (form.target_type === 'FIXED' && !(Number(form.fixed_target) > 0)) ||
      (form.target_type === 'SALARY_BASED' && !(Number(form.salary_divisor) > 0))
    ) {
      Alert.alert('Bank Incentive Rule', 'Please complete all required bank incentive settings.');
      return;
    }
    if (!DATE_RE.test(form.effective_from) || !DATE_RE.test(form.effective_to)) {
      Alert.alert('Bank Incentive Rule', 'Enter dates as YYYY-MM-DD.');
      return;
    }
    if (form.effective_to < form.effective_from) {
      Alert.alert('Bank Incentive Rule', 'Effective To date cannot be before Effective From date.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.post('/employees/bank-incentive-rules', {
        ...form,
        fixed_target: Number(form.fixed_target || 0),
        salary_divisor: Number(form.salary_divisor || 1000),
        bonus_per_card: Number(form.bonus_per_card),
      });
      if (res.data?.success) {
        Alert.alert('Bank Incentive Rule', res.data.message || 'Bank incentive rule saved successfully.');
        fetchRules();
      }
    } catch (err: any) {
      Alert.alert('Bank Incentive Rule', err?.response?.data?.message || 'Failed to save bank incentive rule.');
    } finally {
      setSaving(false);
    }
  };

  const bg2 = isDark ? '#0F172A' : '#F8FAFC';
  const label = { fontSize: 12, fontWeight: '800' as const, color: C.textMid, marginBottom: 6 };
  const input = {
    borderWidth: 1, borderColor: C.border, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9,
    color: C.text, backgroundColor: C.card, fontSize: 13.5,
  };
  const chip = (on: boolean) => ({
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1,
    borderColor: on ? '#0D9488' : C.border, backgroundColor: on ? '#0D948820' : C.card,
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '92%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '900', color: C.text }}>Bank-wise Incentive Management</Text>
              <Text style={{ fontSize: 11.5, color: C.textMid, marginTop: 2 }}>One rule per bank, shared by every employee assigned to it</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 6 }} accessibilityLabel="Close">
              <Icon name="close" size={20} color={C.text} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
            {/* Rule form */}
            <View style={{ backgroundColor: bg2, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, gap: 14 }}>
              <View>
                <Text style={label}>Select Bank *</Text>
                {banks.length === 0 ? (
                  <Text style={{ fontSize: 12, color: C.textMid }}>Loading banks…</Text>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {banks.map((b) => {
                      const on = form.bank_id === String(b.id);
                      return (
                        <TouchableOpacity key={b.id} style={chip(on)} onPress={() => set({ bank_id: String(b.id) })}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: on ? '#0D9488' : C.text }}>{b.name || b.short_code || 'Bank'}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>

              <View>
                <Text style={label}>Target Type *</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {([['FIXED', 'Fixed Monthly Target'], ['SALARY_BASED', 'Based on Monthly Gross Salary']] as const).map(([v, l]) => (
                    <TouchableOpacity key={v} style={chip(form.target_type === v)} onPress={() => set({ target_type: v })}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: form.target_type === v ? '#0D9488' : C.text }}>{l}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  {form.target_type === 'FIXED' ? (
                    <>
                      <Text style={label}>Monthly Target (Cards) *</Text>
                      <TextInput style={input} keyboardType="number-pad" value={form.fixed_target} onChangeText={(t) => set({ fixed_target: t.replace(/[^0-9]/g, '') })} />
                    </>
                  ) : (
                    <>
                      <Text style={label}>Salary Divisor *</Text>
                      <TextInput style={input} keyboardType="number-pad" value={form.salary_divisor} onChangeText={(t) => set({ salary_divisor: t.replace(/[^0-9]/g, '') })} />
                    </>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={label}>Incentive Per Extra Card (₹) *</Text>
                  <TextInput style={input} keyboardType="decimal-pad" value={form.bonus_per_card} onChangeText={(t) => set({ bonus_per_card: t.replace(/[^0-9.]/g, '') })} />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={label}>Effective From *</Text>
                  <TextInput style={input} placeholder="YYYY-MM-DD" placeholderTextColor={C.textLight} maxLength={10} value={form.effective_from} onChangeText={(t) => set({ effective_from: t })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={label}>Effective To *</Text>
                  <TextInput style={input} placeholder="YYYY-MM-DD" placeholderTextColor={C.textLight} maxLength={10} value={form.effective_to} onChangeText={(t) => set({ effective_to: t })} />
                </View>
              </View>

              <View style={{ padding: 12, backgroundColor: C.card, borderRadius: 10 }}>
                <Text style={{ fontSize: 12, color: C.textMid, lineHeight: 18 }}>
                  <Text style={{ fontWeight: '800', color: C.text }}>Rule preview: </Text>
                  {form.target_type === 'FIXED'
                    ? `First ${form.fixed_target || 0} qualifying approved cards are the target (₹0).`
                    : `Target is each employee's active monthly gross salary divided by ${form.salary_divisor || 1000}.`}{' '}
                  Each qualifying card above the target earns ₹{Number(form.bonus_per_card || 0).toLocaleString('en-IN')}. Applies only to employees assigned to this bank; a card qualifies when it is APPROVED and App File Generated is Yes.
                </Text>
              </View>

              <TouchableOpacity
                disabled={saving}
                onPress={save}
                style={{ backgroundColor: saving ? '#94A3B8' : '#0D9488', paddingVertical: 12, borderRadius: 10, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}
              >
                {saving && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>{saving ? 'Saving...' : 'Save Bank Incentive Rule'}</Text>
              </TouchableOpacity>
            </View>

            {/* Configured rules */}
            <View>
              <Text style={{ fontSize: 15, fontWeight: '900', color: C.text, marginBottom: 10 }}>Configured Bank Incentive Rules</Text>
              {loadingRules ? (
                <View style={{ padding: 24, alignItems: 'center' }}>
                  <ActivityIndicator color="#0D9488" />
                  <Text style={{ color: C.textMid, marginTop: 8 }}>Loading bank rules...</Text>
                </View>
              ) : rules.length === 0 ? (
                <Text style={{ padding: 24, textAlign: 'center', color: C.textMid, backgroundColor: bg2, borderRadius: 12 }}>
                  No bank incentive rules configured yet.
                </Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {rules.map((rule) => (
                    <View key={rule.id} style={{ backgroundColor: bg2, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 14 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <Text style={{ color: C.text, fontSize: 14, fontWeight: '800', flex: 1 }}>{rule.bank_name}</Text>
                        <View style={{ backgroundColor: '#10B98115', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 }}>
                          <Text style={{ color: '#10B981', fontSize: 11, fontWeight: '800' }}>{rule.status}</Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
                        {[
                          ['Target Type', rule.target_type === 'SALARY_BASED' ? 'Salary Based' : 'Fixed'],
                          ['Monthly Target', rule.target_type === 'SALARY_BASED'
                            ? `Gross ÷ ${Number(rule.salary_divisor).toLocaleString('en-IN')}`
                            : `${rule.fixed_target} Cards`],
                          ['Incentive Rate', `₹${Number(rule.bonus_per_card || 0).toLocaleString('en-IN')} / card`],
                          ['Effective Period', `${formatRuleDate(rule.effective_from)} – ${formatRuleDate(rule.effective_to)}`],
                        ].map(([k, v]) => (
                          <View key={k} style={{ width: '50%', marginBottom: 8, paddingRight: 6 }}>
                            <Text style={{ fontSize: 11, color: C.textMid }}>{k}</Text>
                            <Text style={{ fontSize: 12.5, fontWeight: '800', color: C.text }}>{v}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
