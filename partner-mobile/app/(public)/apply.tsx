import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import {
  sendCardApplicationOtp,
  verifyCardApplicationOtp,
  submitCardApplication,
} from '../../services/application.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';


type Step = 'details' | 'otp' | 'success';

export default function InstantApplyScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const params = useLocalSearchParams<{
    partnerCode?: string;
    partner_code?: string;
    productId?: string;
    product_id?: string;
    token?: string;
    productName?: string;
    product_name?: string;
    bankName?: string;
    bank_name?: string;
    category?: string;
  }>();

  const productName = params.productName || params.product_name || 'Credit Card';
  const bankName = params.bankName || params.bank_name || 'Bank';
  const category = params.category || 'credit_card';

  const [step, setStep] = useState<Step>('details');
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [otpTimer, setOtpTimer] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successApp, setSuccessApp] = useState<any>(null);

  useEffect(() => {
    if (otpTimer <= 0) return undefined;
    const t = setTimeout(() => setOtpTimer((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [otpTimer]);

  const handleSendOtp = async () => {
    setErrorMsg('');
    if (!customerName.trim()) {
      setErrorMsg('Enter your name.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setErrorMsg('Enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      const res = await sendCardApplicationOtp(mobile);
      if (res?.success === false) throw new Error(res.message || 'Could not send OTP. Try again.');
      setOtp('');
      setOtpTimer(120);
      setStep('otp');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not send OTP. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await sendCardApplicationOtp(mobile);
      if (res?.success === false) throw new Error(res.message || 'Could not resend OTP. Try again.');
      setOtp('');
      setOtpTimer(120);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend OTP. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg('');
    if (!/^\d{6}$/.test(otp)) {
      setErrorMsg('Enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const verifyRes = await verifyCardApplicationOtp(mobile, otp);
      if (verifyRes?.success === false) {
        throw new Error(verifyRes.message || 'Incorrect OTP. Try again.');
      }

      // OTP verified — save the application (same as website flow)
      const submitRes = await submitCardApplication({
        customerName: customerName.trim(),
        mobile,
        bankName,
        cardName: productName,
        category,
      });
      const appData = submitRes?.data;
      if (!appData) {
        throw new Error('Could not save your application. Try again.');
      }
      setSuccessApp(appData);
      setStep('success');
    } catch (err: any) {
      setErrorMsg(err?.message || 'OTP verification failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const headerTitle =
    step === 'success' ? 'Mobile verified' : 'Continue your application';
  const headerSub =
    step === 'details'
      ? productName
      : step === 'otp'
        ? `OTP sent to +91 ${mobile}`
        : 'Taking you to the application…';

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.bg }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.card }]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Icon name="chevron-left" size={24} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>{headerTitle}</Text>
            <Text style={[styles.headerSub, { color: colors.textMid }]} numberOfLines={1}>{headerSub}</Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[styles.body, { maxWidth: 560, width: '100%', alignSelf: 'center' }]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Product card */}
          <View style={[styles.productCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.productIcon, { backgroundColor: colors.teal }]}>
              <Icon name="card" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.productName, { color: colors.text }]} numberOfLines={1}>{productName}</Text>
              <Text style={[styles.productBank, { color: colors.textMid }]}>{bankName}</Text>
            </View>
          </View>

          {errorMsg ? (
            <View style={[styles.errorBox, { backgroundColor: colors.errorSoft, borderColor: colors.error }]}>
              <Icon name="alert-circle" size={14} color={colors.error} />
              <Text style={[styles.errorText, { color: colors.error }]}>{errorMsg}</Text>
            </View>
          ) : null}

          {step === 'details' && (
            <View style={[styles.form, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.fieldLabel, { color: colors.textMid }]}>{i18n.t('apply.name','Name')} </Text>
              <TextInput
                style={[styles.fieldInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={customerName}
                onChangeText={setCustomerName}
                placeholder={i18n.t('apply.your_name','Your name')}
                placeholderTextColor={colors.textLight}
                autoComplete="name"
              />

              <Text style={[styles.fieldLabel, { color: colors.textMid, marginTop: spacing.sm }]}>{i18n.t('apply.mobile_number','Mobile number')} </Text>
              <View style={styles.mobileRow}>
                <View style={[styles.prefixBox, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
                  <Text style={[styles.prefixText, { color: colors.textMid }]}>+91</Text>
                </View>
                <TextInput
                  style={[styles.fieldInput, { flex: 1, marginBottom: 0, backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                  value={mobile}
                  onChangeText={(t) => setMobile(t.replace(/\D/g, '').slice(0, 10))}
                  placeholder={i18n.t('apply.10_digit_mobile_number','10-digit mobile number')}
                  placeholderTextColor={colors.textLight}
                  keyboardType="phone-pad"
                  maxLength={10}
                  autoComplete="tel"
                />
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.teal }, loading && { opacity: 0.7 }]}
                onPress={handleSendOtp}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>{i18n.t('apply.send_otp','Send OTP')} </Text>
                )}
              </TouchableOpacity>

              <View style={styles.lockNote}>
                <Icon name="lock" size={11} color={colors.textLight} />
                <Text style={[styles.lockNoteText, { color: colors.textLight }]}>{i18n.t('apply.mobile_verification_is_required_to_continue','Mobile verification is required to continue.')} </Text>
              </View>
            </View>
          )}

          {step === 'otp' && (
            <View style={[styles.form, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.fieldLabel, { color: colors.textMid }]}>{i18n.t('apply.6_digit_otp','6-digit OTP')} </Text>
              <TextInput
                style={[styles.fieldInput, styles.otpInput, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.text }]}
                value={otp}
                onChangeText={(t) => setOtp(t.replace(/\D/g, '').slice(0, 6))}
                placeholder={i18n.t('apply.enter_otp','Enter OTP')}
                placeholderTextColor={colors.textLight}
                keyboardType="number-pad"
                maxLength={6}
                autoComplete="sms-otp"
              />

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.teal }, loading && { opacity: 0.7 }]}
                onPress={handleVerifyOtp}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>{i18n.t('apply.verify_and_continue','Verify and continue')} </Text>
                )}
              </TouchableOpacity>

              <View style={styles.otpFooter}>
                <TouchableOpacity
                  onPress={() => {
                    setStep('details');
                    setErrorMsg('');
                    setOtp('');
                  }}
                >
                  <Text style={[styles.linkText, { color: colors.primary }]}>{i18n.t('apply.change_number','Change number')} </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.back()}>
                  <Text style={[styles.linkText, { color: colors.error }]}>{i18n.t('apply.cancel','Cancel')} </Text>
                </TouchableOpacity>
                {otpTimer > 0 ? (
                  <Text style={[styles.timerText, { color: colors.textLight }]}>Resend in {otpTimer}s</Text>
                ) : (
                  <TouchableOpacity onPress={handleResendOtp} disabled={loading}>
                    <Text style={[styles.linkText, { color: colors.primary }]}>{i18n.t('apply.resend_otp','Resend OTP')} </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {step === 'success' && successApp && (
            <View style={[styles.successBox, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 8, padding: spacing.lg }]}>
              <View style={styles.successIcon}>
                <Icon name="check-circle" size={44} color={colors.success} />
              </View>
              <Text style={[styles.successTitle, { color: colors.text }]}>{i18n.t('apply.application_submitted','Application Submitted!')} </Text>
              <Text style={[styles.successSub, { color: colors.textMid }]}>
                Your {productName} application has been recorded successfully.
              </Text>
              <View style={[styles.refBox, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
                <Text style={[styles.refLabel, { color: colors.primary }]}>{i18n.t('apply.application_number','APPLICATION NUMBER')} </Text>
                <Text style={[styles.refNumber, { color: colors.text }]}>
                  {successApp.app_number || successApp.id || 'Pending'}
                </Text>
              </View>
              <Text style={[styles.nextSteps, { color: colors.textMid }]}>
                Next Step: Keep your PAN & Aadhaar ready. Our bank relationship manager will contact you for verification.
              </Text>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.teal, width: '100%', marginTop: spacing.md }]}
                onPress={() => router.replace('/(public)/track-application' as any)}
              >
                <Text style={styles.primaryBtnText}>{i18n.t('apply.track_application_status','Track Application Status')} </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
  },
  backBtn: { marginRight: spacing.sm, padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSub: { fontSize: 12, marginTop: 2 },
  body: { padding: spacing.md, paddingBottom: spacing.xl },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  productIcon: {
    width: 42,
    height: 42,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productName: { fontSize: 14, fontWeight: '800' },
  productBank: { fontSize: 11, marginTop: 2 },
  form: {
    borderRadius: 8,
    borderWidth: 1,
    padding: spacing.md,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: spacing.xs,
  },
  fieldInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 13,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: spacing.sm,
  },
  mobileRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md, gap: 8 },
  prefixBox: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    justifyContent: 'center',
  },
  prefixText: { fontSize: 14, fontWeight: '700' },
  otpInput: { letterSpacing: 6, textAlign: 'center', fontSize: 18, fontWeight: '800' },
  primaryBtn: {
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  lockNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.md,
  },
  lockNoteText: { fontSize: 11 },
  otpFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
  },
  linkText: { fontSize: 12, fontWeight: '700' },
  timerText: { fontSize: 12 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  errorText: { flex: 1, fontSize: 12 },
  successBox: { alignItems: 'center', paddingVertical: spacing.lg },
  successIcon: { marginBottom: spacing.sm },
  successTitle: { fontSize: 20, fontWeight: '900' },
  successSub: { fontSize: 13, marginTop: 6, textAlign: 'center' },
  refBox: {
    borderRadius: 8,
    borderWidth: 1,
    padding: spacing.md,
    alignItems: 'center',
    marginTop: spacing.lg,
    width: '100%',
  },
  refLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  refNumber: { fontSize: 20, fontWeight: '900', marginTop: 4, letterSpacing: 1 },
  nextSteps: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: spacing.md,
    lineHeight: 18,
  },
});
