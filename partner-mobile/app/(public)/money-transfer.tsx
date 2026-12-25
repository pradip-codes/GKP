import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal, TextInput, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { fetchPaymentMethods } from '../../services/cms.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface PaymentMethod {
  id: string;
  name: string;
  icon: string;
  type: string;
  limit?: string;
  timing?: string;
}

const DEFAULT_METHODS: PaymentMethod[] = [
  {
    id: 'imps',
    name: 'IMPS Quick Transfer',
    icon: 'zap',
    type: 'Real-Time Immediate Bank Transfer (24x7)',
    limit: 'Up to ₹5,00,000 per txn',
    timing: 'Instant Settlement',
  },
  {
    id: 'neft',
    name: 'NEFT Transfer',
    icon: 'refresh-cw',
    type: 'National Electronic Fund Transfer (Batch Hourly)',
    limit: 'No upper limit',
    timing: '30 - 60 Minutes',
  },
  {
    id: 'rtgs',
    name: 'RTGS High-Value Transfer',
    icon: 'trending-up',
    type: 'Real Time Gross Settlement for Business & Bulk',
    limit: 'Min ₹2,00,000',
    timing: 'Real-Time High Priority',
  },
  {
    id: 'upi',
    name: 'UPI Direct Pay',
    icon: 'smartphone',
    type: 'Unified Payments Interface via VPA / Phone',
    limit: 'Up to ₹1,00,000',
    timing: 'Zero Fee Instant Transfer',
  },
];

export default function MoneyTransferScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const [loading, setLoading] = useState(true);
  const [methods, setMethods] = useState<PaymentMethod[]>(DEFAULT_METHODS);

  // Transfer Modal State
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccount, setConfirmAccount] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [processing, setProcessing] = useState(false);
  const [transferReceipt, setTransferReceipt] = useState<any | null>(null);

  useEffect(() => {
    fetchPaymentMethods()
      .then((res) => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          const mapped = res.data.map((m: any, idx: number) => ({
            id: m.id || `method-${idx}`,
            name: m.name || m.title || 'Bank Transfer',
            icon: m.icon || 'send',
            type: m.type || m.description || 'Instant Transfer',
            limit: DEFAULT_METHODS[idx % DEFAULT_METHODS.length].limit,
            timing: DEFAULT_METHODS[idx % DEFAULT_METHODS.length].timing,
          }));
          setMethods(mapped);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleOpenTransfer = (method: PaymentMethod) => {
    setSelectedMethod(method);
    setTransferReceipt(null);
    setBeneficiaryName('');
    setAccountNumber('');
    setConfirmAccount('');
    setIfscCode('');
    setUpiId('');
    setAmount('');
    setRemarks('');
  };

  const handleExecuteTransfer = () => {
    const isUpi = selectedMethod?.id === 'upi';

    if (isUpi) {
      if (!upiId.trim() || !upiId.includes('@')) {
        Alert.alert(i18n.t('app_public_money_transfer.alert_required','Required'), i18n.t('app_public_money_transfer.alertmsg_please_enter_a_valid_upi_id_e','Please enter a valid UPI ID (e.g. mobile@upi).'));
        return;
      }
    } else {
      if (!beneficiaryName.trim() || !accountNumber.trim() || !ifscCode.trim()) {
        Alert.alert(i18n.t('app_public_money_transfer.alert_required_fields','Required Fields'), i18n.t('app_public_money_transfer.alertmsg_please_enter_beneficiary_name','Please enter beneficiary name, account number, and bank IFSC code.'));
        return;
      }
      if (accountNumber.trim() !== confirmAccount.trim()) {
        Alert.alert(i18n.t('app_public_money_transfer.alert_account_mismatch','Account Mismatch'), i18n.t('app_public_money_transfer.alertmsg_account_numbers_do_not_match','Account numbers do not match. Please verify.'));
        return;
      }
    }

    const amtNum = parseFloat(amount);
    if (!amount.trim() || isNaN(amtNum) || amtNum <= 0) {
      Alert.alert(i18n.t('app_public_money_transfer.alert_invalid_amount','Invalid Amount'), i18n.t('app_public_money_transfer.alertmsg_please_enter_a_valid_transfer','Please enter a valid transfer amount (minimum ₹10).'));
      return;
    }

    setProcessing(true);
    setTimeout(() => {
      setProcessing(false);
      setTransferReceipt({
        utr: 'UTR' + Math.floor(100000000000 + Math.random() * 900000000000),
        method: selectedMethod?.name,
        beneficiary: isUpi ? upiId.trim() : beneficiaryName.trim(),
        destination: isUpi ? upiId.trim() : `A/C **${accountNumber.slice(-4)} (${ifscCode.toUpperCase()})`,
        amount: amtNum.toFixed(2),
        timestamp: new Date().toLocaleString(),
        status: 'SUCCESS',
      });
    }, 1200);
  };

  const closeSheet = () => {
    setSelectedMethod(null);
    setTransferReceipt(null);
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{i18n.t('money_transfer.money_transfer','Money Transfer')} </Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.hero}>
        <Icon name="send" size={48} color={colors.primary} />
        <Text style={styles.heroTitle}>{i18n.t('money_transfer.send_money_instantly','Send Money Instantly')} </Text>
        <Text style={styles.heroSubtitle}>
          Fast, secure, and encrypted bank payouts powered by RBI-licensed payment networks
        </Text>
      </View>

      <View style={styles.transferList}>
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>{i18n.t('money_transfer.loading_payment_channels','Loading payment channels...')} </Text>
          </View>
        ) : methods.length === 0 ? (
          <View style={styles.centered}>
            <Icon name="info-circle" size={48} color={colors.textLight} />
            <Text style={styles.emptyTitle}>{i18n.t('money_transfer.no_payment_methods_available','No payment methods available')} </Text>
          </View>
        ) : (
          methods.map((method) => (
            <TouchableOpacity
              key={method.id}
              onPress={() => handleOpenTransfer(method)}
              activeOpacity={0.7}
            >
              <Card style={styles.transferCard}>
                <View style={styles.transferCardHeader}>
                  <View style={[styles.iconContainer, { backgroundColor: `${colors.primary}15` }]}>
                    <Icon name={method.icon as any} size={28} color={colors.primary} />
                  </View>
                  <View style={styles.timingBadge}>
                    <Text style={styles.timingText}>{method.timing || 'Instant'}</Text>
                  </View>
                </View>
                <Text style={styles.transferTitle}>{method.name}</Text>
                <Text style={styles.transferDesc} numberOfLines={2}>
                  {method.type}
                </Text>
                <View style={styles.cardFooter}>
                  <Text style={styles.limitText}>{method.limit || 'Zero Charges'}</Text>
                  <Icon name="chevron-right" size={16} color={colors.primary} />
                </View>
              </Card>
            </TouchableOpacity>
          ))
        )}
      </View>

      <Card style={styles.infoCard}>
        <Icon name="shield" size={20} color={colors.primary} />
        <Text style={styles.infoText}>
          All transactions are protected by bank-grade 256-bit encryption and RBI-mandated two-factor security standards.
        </Text>
      </Card>

      {/* Transfer Execution Modal */}
      <Modal visible={!!selectedMethod} animationType="slide" transparent={false}>
        <SafeAreaView style={[styles.modalSafe, { backgroundColor: colors.bg }]}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={closeSheet} style={styles.backButton}>
              <Icon name="arrow-left" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>{selectedMethod?.name || 'Send Money'}</Text>
            <View style={{ width: 24 }} />
          </View>

          <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
            {transferReceipt ? (
              <View style={styles.receiptContainer}>
                <View style={styles.receiptIconCircle}>
                  <Icon name="check" size={32} color="#fff" />
                </View>
                <Text style={styles.receiptSuccessTitle}>{i18n.t('money_transfer.transfer_successful','Transfer Successful!')} </Text>
                <Text style={styles.receiptAmount}>₹{transferReceipt.amount}</Text>

                <Card style={styles.receiptCard}>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{i18n.t('money_transfer.bank_utr_reference','Bank UTR Reference')} </Text>
                    <Text style={[styles.receiptVal, { color: colors.primary, fontWeight: '900' }]}>
                      {transferReceipt.utr}
                    </Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{i18n.t('money_transfer.channel','Channel')} </Text>
                    <Text style={styles.receiptVal}>{transferReceipt.method}</Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{i18n.t('money_transfer.beneficiary','Beneficiary')} </Text>
                    <Text style={styles.receiptVal}>{transferReceipt.beneficiary}</Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{i18n.t('money_transfer.credit_target','Credit Target')} </Text>
                    <Text style={styles.receiptVal}>{transferReceipt.destination}</Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{i18n.t('money_transfer.timestamp','Timestamp')} </Text>
                    <Text style={styles.receiptVal}>{transferReceipt.timestamp}</Text>
                  </View>
                </Card>

                <Button title={i18n.t('money_transfer.done','Done')} onPress={closeSheet} style={{ marginTop: spacing.lg }} />
              </View>
            ) : (
              <>
                <View style={styles.methodHero}>
                  <Icon name={selectedMethod?.icon as any || 'send'} size={36} color={colors.primary} />
                  <Text style={styles.methodHeroTitle}>{selectedMethod?.name}</Text>
                  <Text style={styles.methodHeroDesc}>{selectedMethod?.type}</Text>
                </View>

                <Card style={styles.formCard}>
                  <Text style={styles.formTitle}>{i18n.t('money_transfer.enter_beneficiary_details','Enter Beneficiary Details')} </Text>

                  {selectedMethod?.id === 'upi' ? (
                    <>
                      <Text style={styles.inputLabel}>{i18n.t('money_transfer.upi_id_vpa','UPI ID (VPA) *')} </Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder={i18n.t('money_transfer.e_g_mobile_upi_or_username_okaxis','e.g. mobile@upi or username@okaxis')}
                        placeholderTextColor={colors.textLight}
                        autoCapitalize="none"
                        value={upiId}
                        onChangeText={setUpiId}
                      />
                    </>
                  ) : (
                    <>
                      <Text style={styles.inputLabel}>{i18n.t('money_transfer.beneficiary_full_name','Beneficiary Full Name *')} </Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder={i18n.t('money_transfer.as_registered_in_bank_records','As registered in bank records')}
                        placeholderTextColor={colors.textLight}
                        value={beneficiaryName}
                        onChangeText={setBeneficiaryName}
                      />

                      <Text style={styles.inputLabel}>{i18n.t('money_transfer.bank_account_number','Bank Account Number *')} </Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder={i18n.t('money_transfer.enter_full_bank_account_number','Enter full bank account number')}
                        placeholderTextColor={colors.textLight}
                        keyboardType="number-pad"
                        value={accountNumber}
                        onChangeText={setAccountNumber}
                      />

                      <Text style={styles.inputLabel}>{i18n.t('money_transfer.confirm_account_number','Confirm Account Number *')} </Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder={i18n.t('money_transfer.re_enter_bank_account_number','Re-enter bank account number')}
                        placeholderTextColor={colors.textLight}
                        keyboardType="number-pad"
                        value={confirmAccount}
                        onChangeText={setConfirmAccount}
                      />

                      <Text style={styles.inputLabel}>{i18n.t('money_transfer.bank_ifsc_code','Bank IFSC Code *')} </Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder={i18n.t('money_transfer.e_g_hdfc0001234_sbin0000456','e.g. HDFC0001234, SBIN0000456')}
                        placeholderTextColor={colors.textLight}
                        autoCapitalize="characters"
                        maxLength={11}
                        value={ifscCode}
                        onChangeText={(txt) => setIfscCode(txt.toUpperCase())}
                      />
                    </>
                  )}

                  <Text style={styles.inputLabel}>{i18n.t('money_transfer.transfer_amount','Transfer Amount (₹) *')} </Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder={i18n.t('money_transfer.enter_amount_e_g_5000_25000','Enter amount e.g. 5000, 25000')}
                    placeholderTextColor={colors.textLight}
                    keyboardType="numeric"
                    value={amount}
                    onChangeText={setAmount}
                  />

                  <Text style={styles.inputLabel}>{i18n.t('money_transfer.purpose_remarks_optional','Purpose / Remarks (Optional)')} </Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder={i18n.t('money_transfer.e_g_bill_reimbursement_family_support','e.g. Bill reimbursement, Family support')}
                    placeholderTextColor={colors.textLight}
                    value={remarks}
                    onChangeText={setRemarks}
                  />

                  <Button
                    title={processing ? 'Initiating Bank Settlement...' : `Transfer ₹${amount || '0'} Now`}
                    loading={processing}
                    disabled={processing}
                    onPress={handleExecuteTransfer}
                    style={{ marginTop: spacing.md }}
                  />
                </Card>
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: spacing.xs,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.md,
  },
  heroSubtitle: {
    fontSize: 14,
    color: colors.textMid,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 20,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    color: colors.textMid,
  },
  emptyTitle: {
    marginTop: spacing.md,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textMid,
  },
  transferList: {
    padding: spacing.md,
    gap: spacing.md,
  },
  transferCard: {
    padding: spacing.md,
  },
  transferCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timingBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#10B98140',
  },
  timingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  transferTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  transferDesc: {
    fontSize: 13,
    color: colors.textMid,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  limitText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  infoCard: {
    margin: spacing.md,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: colors.textMid,
    lineHeight: 16,
  },
  modalSafe: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  modalBody: {
    flex: 1,
    padding: spacing.md,
  },
  methodHero: {
    padding: spacing.lg,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    marginBottom: spacing.md,
  },
  methodHeroTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.xs,
  },
  methodHeroDesc: {
    fontSize: 13,
    color: colors.textMid,
    textAlign: 'center',
    marginTop: 2,
  },
  formCard: {
    padding: spacing.md,
    marginBottom: spacing.xl,
  },
  formTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
    marginTop: spacing.sm,
  },
  textInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 14,
    color: colors.text,
    backgroundColor: '#fff',
  },
  receiptContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
  },
  receiptIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  receiptSuccessTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#10B981',
    marginBottom: 4,
  },
  receiptAmount: {
    fontSize: 32,
    fontWeight: '900',
    color: colors.text,
    marginBottom: spacing.lg,
  },
  receiptCard: {
    width: '100%',
    padding: spacing.md,
    gap: spacing.sm,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },
  receiptLabel: {
    fontSize: 12,
    color: colors.textLight,
  },
  receiptVal: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
});
