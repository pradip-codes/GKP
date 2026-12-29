import React, { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { today } from '../attendance/attendanceKit';
import { apiError, KitButton, ListState } from '../ScreenKit';
import { designationLabel, formatINR, formatMonth, formatPeriod, OLDER_RULES_URL, PLANS_URL, ratesText, targetText } from './incentivePlan';
import { IncentivePlanForm } from './IncentivePlanForm';

/** Bonus & Targets: the saved incentive plans, with one button to add a plan. */
export function IncentivePlansTab() {
  const { colors, isDark } = useTheme();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<any>(null); // null: closed, {}: new plan, else the plan

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get(PLANS_URL);
      setData(res.data);
      setError('');
    } catch (e) {
      setError(apiError(e, 'The saved plans could not be loaded.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = (url: string, title: string, question: string) => Alert.alert(title, `${question}\n\nSalaries that are not approved yet will be calculated again.`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Remove',
      style: 'destructive',
      onPress: async () => {
        try {
          await apiClient.delete(url);
        } catch (e) {
          Alert.alert('Not removed', apiError(e, 'It could not be removed. Please try again.'));
        }
        load();
      },
    },
  ]);

  const status = (plan: any): [string, string] => {
    if (plan.effective_to < today()) return ['Ended', colors.textMid];
    return plan.effective_from > today() ? ['Upcoming', colors.primary] : ['Active', isDark ? '#4ADE80' : '#15803D'];
  };
  const plans: any[] = data?.data || [];
  const older: any[] = data?.older_rules || [];
  const card = { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 12 } as const;
  const name = { fontSize: 14, fontWeight: '800', color: colors.text } as const;
  const small = { fontSize: 13, lineHeight: 19, color: colors.textMid } as const;
  const part = { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border } as const;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} colors={[colors.primary]} tintColor={colors.primary} />}
      >
        <KitButton title="Add incentive plan" icon="plus" onPress={() => setEditing({})} large />
        <Text style={{ ...small, marginTop: 10, marginBottom: 14 }}>Targets and incentive rates, paid with the salary{data?.go_live_month ? ` from ${formatMonth(data.go_live_month)}` : ''}.</Text>
        <ListState loading={!data && !error} error={error} empty={!plans.length} emptyText="No incentive plan has been saved yet." onRetry={load} />

        {plans.map((plan) => {
          const [label, color] = status(plan);
          const names: string[] = plan.employees.map((e: any) => e.name);
          const who = plan.applies_to === 'ALL' ? `All ${designationLabel(plan.designation)} employees, including new joiners`
            : names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ') || 'No employee left in this plan';
          return (
            <View key={plan.id} style={card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{designationLabel(plan.designation)}</Text>
                <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '800', color }}>{label}</Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMid }}>{formatPeriod(plan)}</Text>
              </View>
              <Text style={{ ...small, marginTop: 4 }}>{who}</Text>
              <View style={{ ...part, gap: 8 }}>
                {plan.products.map((p: any) => (
                  <View key={p.bank_id}>
                    <Text style={name}>{p.priority_order}. {p.bank_name}{p.priority_order === 1 ? ' (first priority)' : ''}</Text>
                    <Text style={small}>Target {targetText(p)}. {ratesText(p)}</Text>
                  </View>
                ))}
              </View>
              {plan.cross_sales.length > 0 && (
                <View style={part}>
                  <Text style={name}>Cross-sale</Text>
                  {plan.cross_sales.map((c: any) => <Text key={c.bank_id} style={small}>{c.bank_name}: {ratesText(c)}</Text>)}
                </View>
              )}
              {!!plan.description && <View style={part}><Text style={small}>{plan.description}</Text></View>}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <KitButton title="Edit" icon="edit-2" onPress={() => setEditing(plan)} outline flex />
                <KitButton title="Remove" icon="trash" color={isDark ? '#F87171' : '#DC2626'} onPress={() => remove(`${PLANS_URL}/${plan.id}`, 'Remove this plan?', `${designationLabel(plan.designation)}, ${formatPeriod(plan)}: ${who}`)} outline flex />
              </View>
            </View>
          );
        })}

        {older.length > 0 && (
          <>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 6 }}>Older designation rules ({older.length})</Text>
            <Text style={{ ...small, marginBottom: 10 }}>Used only for employees without a plan.</Text>
            {older.map((rule) => (
              <View key={rule.id} style={card}>
                <Text style={name}>{rule.bank_name}, {designationLabel(rule.designation)}</Text>
                <Text style={small}>Target {targetText(rule)}. {ratesText(rule)}</Text>
                {!!rule.cross_sale_bank_name && <Text style={small}>Cross-sale {rule.cross_sale_bank_name}: {formatINR(rule.cross_sale_incentive_rate)} per card</Text>}
                <Text style={{ ...small, marginBottom: 10 }}>{formatPeriod(rule)}</Text>
                <KitButton title="Remove" icon="trash" color={isDark ? '#F87171' : '#DC2626'} onPress={() => remove(`${OLDER_RULES_URL}/${rule.id}`, 'Remove this older rule?', `Employees without a plan will earn ₹0 for ${rule.bank_name} (${designationLabel(rule.designation)}).`)} outline />
              </View>
            ))}
          </>
        )}
      </ScrollView>
      {editing && <IncentivePlanForm plan={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={(text) => { setEditing(null); Alert.alert('Saved', text); load(); }} />}
    </View>
  );
}
