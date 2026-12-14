import React from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../Icon';

export type DetailRow = [label: string, value: any];

export interface PaymentDetail {
  title: string;
  amount: any;
  status: string;
  rows: DetailRow[];
}

export const money = (n: any) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dateTime = (d: any) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null);

/** Full details of one commission row (pending, released or team). */
export const commissionDetail = (c: any): PaymentDetail => ({
  title: 'Commission Details',
  amount: c.amount ?? c.credit,
  status: c.status || 'Pending',
  rows: [
    ['Beneficiary', c.user_name || c.child_partner_name],
    ['Code', c.partner_code || c.child_partner_code],
    ...(c.parent_partner_name ? [['Parent Partner', `${c.parent_partner_name} (${c.parent_partner_code || 'N/A'})`] as DetailRow] : []),
    ['Product', c.product_name],
    ['Product ID', c.product_id],
    ['Bank', c.bank_name],
    ['Application No.', c.app_number],
    ['Application Status', c.application_status],
    ['Customer', c.customer_name],
    ['Customer Mobile', c.customer_mobile],
    ['Process Type', c.process_type],
    ['Transaction Type', c.transaction_type],
    ['Transaction ID', c.id],
    ['Reference', c.reference_number],
    ['Description', c.description],
    ['Created', dateTime(c.created_at)],
    ...(c.released_at ? [['Released', dateTime(c.released_at)] as DetailRow] : []),
  ],
});

/** Full details of one employee incentive row from /employees/incentives/overview. */
export const incentiveDetail = (r: any): PaymentDetail => ({
  title: 'Incentive Details',
  amount: r.incentive_earned,
  status: r.status || 'PENDING',
  rows: [
    ['Employee', r.employee_name],
    ['Employee Code', r.emp_code],
    ['Role', r.role],
    ['Manager', r.manager_name],
    ['Team Leader', r.team_leader_name],
    ['Product', r.product_name],
    ['Product ID', r.product_id],
    ['Bank', r.bank_name],
    ['Application No.', r.app_number],
    ['Application Status', r.application_status],
    ['Customer', r.customer_name],
    ['Customer Mobile', r.customer_mobile],
    ['Process Type', r.process_type],
    ['Transaction Type', r.transaction_type],
    ['Incentive ID', r.incentive_id],
    ['Wallet Transaction ID', r.wallet_transaction_id],
    ['Released Amount', money(r.incentive_paid)],
    ['Payment Method', r.payment_method],
    ['Payment Reference', r.payment_reference],
    ['Hold Reason', r.hold_reason],
    ['Created', dateTime(r.created_at)],
    ['Released', dateTime(r.released_at || r.paid_at)],
  ],
});

export const PaymentDetailModal: React.FC<{ detail: PaymentDetail | null; onClose: () => void }> = ({ detail, onClose }) => {
  const { colors: C } = useTheme();
  return (
    <Modal visible={!!detail} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '85%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: C.text }}>{detail?.title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 12, marginBottom: 6 }}>
            <Text style={{ fontSize: 20, fontWeight: '900', color: C.primary }}>{money(detail?.amount)}</Text>
            <Text style={{ fontSize: 12, fontWeight: '800', color: C.text }}>{String(detail?.status || '').replace(/_/g, ' ').toUpperCase()}</Text>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
            {detail?.rows.map(([label, value]) => (
              <View key={label} style={{ flexDirection: 'row', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.border }}>
                <Text style={{ width: 125, fontSize: 12, fontWeight: '600', color: C.textMid }}>{label}</Text>
                <Text selectable style={{ flex: 1, fontSize: 12.5, fontWeight: '700', color: C.text, textAlign: 'right' }}>{value || 'N/A'}</Text>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};
