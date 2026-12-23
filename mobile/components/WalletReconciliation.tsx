import React from 'react';
import { View, Text } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Card } from './Card';

const inr = (v: any) => `₹${(Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Wallet ledger totals compared with the balance held by the system. */
export default function WalletReconciliation({ data }: { data: any }) {
  const { colors } = useTheme();
  if (!data) return <Text style={{ color: colors.textLight, textAlign: 'center', paddingVertical: 32 }}>No reconciliation data</Text>;
  const matched = String(data.status).toUpperCase() === 'MATCHED';
  const tint = matched ? colors.success : colors.error;
  const lines: [string, any][] = [
    ['Opening balance', data.opening_balance], ['Total credits', data.total_credits], ['Total debits', data.total_debits],
    ['Expected closing', data.expected_closing], ['System closing', data.system_closing], ['Difference', data.difference],
  ];
  return (
    <Card>
      <Text style={{ fontSize: 16, fontWeight: '800', color: tint, marginBottom: 8 }}>{matched ? 'Balances match' : 'Balances do not match'}</Text>
      {lines.map(([label, v]) => (
        <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text style={{ color: colors.textMid, fontSize: 13 }}>{label}</Text>
          <Text style={{ color: label === 'Difference' ? tint : colors.text, fontWeight: '800', fontSize: 13 }}>{inr(v)}</Text>
        </View>
      ))}
      {!!data.last_reconciled && <Text style={{ color: colors.textLight, fontSize: 11.5, marginTop: 8 }}>Checked {new Date(data.last_reconciled).toLocaleString('en-IN')}</Text>}
    </Card>
  );
}
