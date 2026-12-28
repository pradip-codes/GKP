import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { FloatingInput } from '../../components/FloatingInput';
import { OtpVerify } from '../../components/OtpVerify';
import { AadhaarVerify } from '../../components/AadhaarVerify';
import { registerUser, loginWithPassword, sendRegistrationOtp, verifyRegistrationOtp, sendMobileOtp, verifyMobileOtp } from '../../services/auth.service';
import { PARTNER_HOME } from '../../utils/appAccess';
import { useAuth } from '../../contexts/AuthContext';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

const STEPS = ['Personal', 'Business', 'Bank', 'KYC'];

const COMPANY_TYPES = [
  { label: 'Individual', value: 'individual' },
  { label: 'Proprietorship', value: 'proprietorship' },
  { label: 'Partnership', value: 'partnership' },
  { label: 'Private Limited Company', value: 'pvt_ltd' },
];

const INDIAN_BANKS = [
  'State Bank of India',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Punjab National Bank',
  'Bank of Baroda',
  'IDFC First Bank',
  'Yes Bank',
  'Federal Bank',
  'RBL Bank',
  'IndusInd Bank',
  'Union Bank of India',
  'Canara Bank',
  'Bank of India',
  'Central Bank of India',
  'Indian Bank',
  'UCO Bank',
  'Bank of Maharashtra',
  'Punjab & Sind Bank',
];

export default function RegisterScreen() {
  useTranslation(); // subscribe to language changes
  const { loginSession } = useAuth();
  const { colors, isDark } = useTheme();
  const primary = colors.primary; // text, icons and borders
  const primaryFill = '#0D5CAB'; // behind white text, in light and dark mode

  const [showWelcome, setShowWelcome] = useState(true);
  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form State
  const [form, setForm] = useState({
    // Step 0: Personal
    firstName: '',
    lastName: '',
    email: '',
    mobile: '',
    password: '',
    confirmPassword: '',
    referralCode: '',
    // Step 1: Business
    companyType: '',
    companyName: '',
    currentAddress: '',
    pincode: '',
    city: '',
    // Step 2: Bank
    bankName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    accountHolderName: '',
    // Step 3: KYC
    pan: '',
    aadhaar: '',
    termsAgreed: true,
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [successData, setSuccessData] = useState<any>(null);
  const [picker, setPicker] = useState<'bank' | 'companyType' | null>(null);
  // Values that passed OTP; editing the field afterwards means verifying again
  const [verifiedMobile, setVerifiedMobile] = useState('');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [emailProof, setEmailProof] = useState<string | undefined>();
  const needsCompanyName = !!form.companyType && form.companyType !== 'individual';
  const pickerOptions = picker === 'companyType' ? COMPANY_TYPES : INDIAN_BANKS.map((b) => ({ label: b, value: b }));
  const pickerField = picker === 'companyType' ? 'companyType' : 'bankName';
  const mobile = form.mobile.trim();
  const email = form.email.trim().toLowerCase();
  const mobileValid = /^[6-9]\d{9}$/.test(mobile);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  // Asked only when the email already belongs to an invited team member
  const [otpVisible, setOtpVisible] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpMessage, setOtpMessage] = useState<string | null>(null);

  const updateField = (field: string, val: any) => {
    setForm((prev) => ({ ...prev, [field]: val }));
    setErrorMsg(null);
  };

  // Step Validation
  const validateStep = (stepIdx: number): boolean => {
    if (stepIdx === 0) {
      if (!form.firstName.trim()) {
        setErrorMsg('Please enter your first name');
        return false;
      }
      if (!mobileValid) {
        setErrorMsg('Please enter a valid 10-digit mobile number');
        return false;
      }
      if (verifiedMobile !== mobile) {
        setErrorMsg('Please verify your mobile number with OTP');
        return false;
      }
      if (!emailValid) {
        setErrorMsg('Please enter a valid email address');
        return false;
      }
      if (verifiedEmail !== email) {
        setErrorMsg('Please verify your email address with OTP');
        return false;
      }
      if (!form.password || form.password.length < 6) {
        setErrorMsg('Password must be at least 6 characters');
        return false;
      }
      if (form.password !== form.confirmPassword) {
        setErrorMsg('Passwords do not match');
        return false;
      }
    } else if (stepIdx === 1) {
      if (!form.companyType) {
        setErrorMsg('Please select your entity / company type');
        return false;
      }
      if (needsCompanyName && !form.companyName.trim()) {
        setErrorMsg('Please enter your company name');
        return false;
      }
      if (!form.currentAddress.trim()) {
        setErrorMsg('Please enter your current address');
        return false;
      }
      if (!form.pincode.trim() || form.pincode.trim().length !== 6) {
        setErrorMsg('Please enter a valid 6-digit PIN code');
        return false;
      }
    } else if (stepIdx === 2) {
      if (!form.bankName.trim()) {
        setErrorMsg('Please enter your bank name');
        return false;
      }
      if (!form.accountNumber.trim()) {
        setErrorMsg('Please enter your bank account number');
        return false;
      }
      if (form.confirmAccountNumber && form.accountNumber !== form.confirmAccountNumber) {
        setErrorMsg('Account numbers do not match');
        return false;
      }
      if (!form.ifsc.trim() || form.ifsc.trim().length < 4) {
        setErrorMsg('Please enter a valid IFSC code');
        return false;
      }
    } else if (stepIdx === 3) {
      if (!form.pan.trim() || form.pan.trim().length !== 10) {
        setErrorMsg('Please enter a valid 10-character PAN number');
        return false;
      }
      if (!form.termsAgreed) {
        setErrorMsg('You must agree to the Terms & Conditions to proceed');
        return false;
      }
    }
    setErrorMsg(null);
    return true;
  };

  const handleNext = () => {
    if (validateStep(currentStep)) {
      if (currentStep < STEPS.length - 1) {
        setCurrentStep((prev) => prev + 1);
      } else {
        handleSubmit();
      }
    }
  };

  const handlePrev = () => {
    setErrorMsg(null);
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    } else {
      router.replace('/(auth)/login');
    }
  };

  const requestOtp = async () => {
    setOtpLoading(true);
    setOtpMessage(null);
    try {
      await sendRegistrationOtp(form.email.trim().toLowerCase());
      setOtpMessage(`Enter the 6-digit OTP sent to ${form.email.trim().toLowerCase()}`);
    } catch (err: any) {
      setOtpMessage(err.message || 'Could not send the OTP. Please try again.');
    } finally {
      setOtpLoading(false);
    }
  };

  const confirmOtp = async () => {
    setOtpLoading(true);
    try {
      const res = await verifyRegistrationOtp(form.email.trim().toLowerCase(), otp);
      setOtpVisible(false);
      setOtp('');
      await handleSubmit(res?.email_proof);
    } catch (err: any) {
      setOtpMessage(err.message || 'Incorrect OTP. Please try again.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleSubmit = async (newEmailProof?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const payload = {
        first_name: form.firstName.trim(),
        last_name: form.lastName.trim(),
        email: form.email.trim().toLowerCase(),
        mobile: form.mobile.trim(),
        password: form.password,
        role: 'PARTNER',
        company_type: form.companyType,
        // An individual trades under their own name
        company_name: needsCompanyName ? form.companyName.trim() : `${form.firstName} ${form.lastName}`.trim(),
        current_address: form.currentAddress.trim(),
        business_location: form.city.trim() || form.currentAddress.trim(),
        pincode: form.pincode.trim(),
        city: form.city.trim(),
        bank_name: form.bankName.trim(),
        account_number: form.accountNumber.trim(),
        ifsc_code: form.ifsc.trim().toUpperCase(),
        account_holder_name: form.accountHolderName.trim() || `${form.firstName} ${form.lastName}`,
        pan: form.pan.trim().toUpperCase(),
        aadhaar: form.aadhaar.trim() || undefined,
        aadhaar_number: form.aadhaar.trim() || undefined,
        referral_code: form.referralCode.trim() || undefined,
        email_proof: newEmailProof || emailProof,
      };

      const res = await registerUser(payload);
      if (res?.success) {
        // Open the panel at once; the server gives limited access until the team activates the
        // account. If signing in fails, the confirmation screen is shown instead.
        const login = await loginWithPassword(payload.email, form.password).catch(() => null);
        if (login?.token && login?.user) {
          await loginSession(login.user, login.token, login.refreshToken);
          router.replace(PARTNER_HOME as any);
        } else {
          setSuccessData(res.data || res.partner || res);
        }
      } else {
        setErrorMsg(res?.message || 'Registration failed');
      }
    } catch (err: any) {
      if (!newEmailProof && err?.errors?.some?.((e: any) => e.code === 'EMAIL_OTP_REQUIRED')) {
        setOtp('');
        setOtpVisible(true);
        requestOtp();
      } else {
        setErrorMsg(err.message || 'Registration error. Please check your details.');
      }
    } finally {
      setLoading(false);
    }
  };

  // ── WELCOME SCREEN (same layout as website PartnerRegister welcome step) ──
  if (showWelcome) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
        <View style={[styles.welcomePage, { backgroundColor: colors.bg }]}>
          {/* Logo */}
          <View style={styles.welcomeLogoWrap}>
            <Image
              source={require('../../assets/images/logo.webp')}
              style={styles.welcomeLogo}
              resizeMode="contain"
            />
          </View>

          {/* Header text */}
          <View style={styles.welcomeHeader}>
            <Text style={[styles.welcomeTitle, { color: colors.text }]}>
              Welcome to{' '}
              <Text style={{ color: primary }}>{i18n.t('register.gharkapaisa','GharKaPaisa')} </Text>
            </Text>
            <Text style={[styles.welcomeSubtitle, { color: colors.textLight }]}>
              India's Trusted Financial Partner Platform
            </Text>
            <Text style={[styles.welcomeDesc, { color: colors.textMid }]}>
              Start earning by offering Credit Cards, Loans, Insurance and Financial Services to your customers.
            </Text>
          </View>

          {/* Illustration — same asset as website welcome step */}
          <View style={styles.welcomeIllustration}>
            <Image
              source={require('../../assets/images/welcome-pg-bg.webp')}
              style={styles.welcomeIllustrationImg}
              resizeMode="contain"
            />
          </View>

          {/* Bottom actions */}
          <View style={styles.welcomeActions}>
            <TouchableOpacity
              style={[styles.welcomePrimaryBtn, { backgroundColor: primaryFill }]}
              onPress={() => setShowWelcome(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.welcomePrimaryBtnText}>{i18n.t('register.get_started','Get Started')} </Text>
              <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '800' }}> →</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.replace('/(auth)/login')}
              activeOpacity={0.7}
            >
              <Text style={[styles.welcomeLoginLink, { color: primary }]}>
                Already have an account? Sign In
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // ── SUCCESS CONFIRMATION SCREEN ──
  if (successData) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
        <ScrollView contentContainerStyle={styles.successScroll}>
          <View style={[styles.successCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.successIconCircle}>
              <Icon name="check-circle" size={40} color={primary} />
            </View>
            <Text style={[styles.successTitle, { color: colors.text }]}>{i18n.t('register.registration_submitted','Registration Submitted!')} </Text>
            <Text style={[styles.successSubtitle, { color: colors.textMid }]}>
              Your partner account has been created. Sign in to complete your KYC. Our team will review it and activate your account.
            </Text>

            {successData.partner_code && (
              <View style={[styles.codeBox, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}>
                <Text style={[styles.codeBoxLabel, { color: colors.textLight }]}>{i18n.t('register.your_partner_code','YOUR PARTNER CODE')} </Text>
                <Text style={[styles.codeBoxValue, { color: primary }]}>{successData.partner_code}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.primaryActionBtn, { backgroundColor: primaryFill }]}
              onPress={() => router.replace('/(auth)/login')}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryActionBtnText}>{i18n.t('register.sign_in','Sign In')} </Text>
              <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '800' }}> →</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* ── TOP NAV BAR ── */}
        <View style={[styles.navBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          <TouchableOpacity
            style={[styles.backNavBtn, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}
            onPress={handlePrev}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 13, color: colors.text }}>{currentStep === 0 ? '← Sign In' : '← Back'}</Text>
          </TouchableOpacity>

          <Image
            source={require('../../assets/images/logo.webp')}
            style={styles.headerLogo}
            resizeMode="contain"
          />

          <TouchableOpacity
            onPress={() => router.replace('/(auth)/login')}
            activeOpacity={0.7}
          >
            <Text style={[styles.signInLink, { color: primary }]}>{i18n.t('register.sign_in','Sign In')} </Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── HEADER CARD & STEP TIMELINE ── */}
          <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.badgeRow}>
              <View style={styles.partnerBadge}>
                <Text style={styles.partnerBadgeText}>{i18n.t('register.partner_program','Partner Program')} </Text>
              </View>
            </View>

            <Text style={[styles.mainTitle, { color: colors.text }]}>{i18n.t('register.register_as_partner_dsa','Register as Partner / DSA')} </Text>
            <Text style={[styles.mainSubtitle, { color: colors.textMid }]}>
              Earn top commissions, track leads in real-time, and expand your financial business
            </Text>

            {/* 4-Step Progress Indicator */}
            <View style={styles.stepProgressRow}>
              {STEPS.map((stepLabel, idx) => {
                const isActive = idx === currentStep;
                const isCompleted = idx < currentStep;

                return (
                  <React.Fragment key={stepLabel}>
                    <View style={styles.stepIndicatorNode}>
                      <View
                        style={[
                          styles.stepCircle,
                          {
                            backgroundColor: isActive
                              ? primaryFill
                              : isCompleted
                              ? '#2B7CD3'
                              : colors.bgSecondary,
                            borderColor: isActive
                              ? primary
                              : isCompleted
                              ? '#2B7CD3'
                              : colors.border,
                          },
                        ]}
                      >
                        {isCompleted ? (
                          <Icon name="check" size={12} color="#FFF" />
                        ) : (
                          <Text
                            style={[
                              styles.stepNumberText,
                              { color: isActive ? '#FFF' : colors.textLight },
                            ]}
                          >
                            {idx + 1}
                          </Text>
                        )}
                      </View>
                      <Text
                        style={[
                          styles.stepNodeLabel,
                          {
                            color: isActive
                              ? primary
                              : isCompleted
                              ? colors.text
                              : colors.textLight,
                            fontWeight: isActive ? '800' : '600',
                          },
                        ]}
                      >
                        {stepLabel}
                      </Text>
                    </View>

                    {idx < STEPS.length - 1 && (
                      <View
                        style={[
                          styles.stepLine,
                          {
                            backgroundColor: isCompleted ? '#2B7CD3' : colors.border,
                          },
                        ]}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </View>

            {/* Error Banner */}
            {errorMsg && (
              <View style={styles.errorBanner}>
                <Icon name="alert-circle" size={14} color={colors.error} />
                <Text style={styles.errorBannerText}>{errorMsg}</Text>
              </View>
            )}

            {/* ── STEP 0: Personal Details ── */}
            {currentStep === 0 && (
              <View style={styles.stepForm}>
                <Text style={[styles.stepSectionHeading, { color: colors.text }]}>{i18n.t('register.1_personal_information','1. Personal Information')} </Text>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <FloatingInput
                      label={i18n.t('register.first_name','First Name *')}
                      icon="person"
                      value={form.firstName}
                      onChangeText={(t) => updateField('firstName', t)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FloatingInput
                      label={i18n.t('register.last_name','Last Name')}
                      icon="person"
                      value={form.lastName}
                      onChangeText={(t) => updateField('lastName', t)}
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.mobile_number','Mobile Number *')}
                    icon="call"
                    prefix="+91"
                    value={form.mobile}
                    onChangeText={(t) => updateField('mobile', t.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={10}
                  />
                  <OtpVerify
                    key={mobile}
                    target={mobile}
                    valid={mobileValid}
                    verified={mobileValid && verifiedMobile === mobile}
                    send={sendMobileOtp}
                    verify={verifyMobileOtp}
                    onVerified={(value) => { setVerifiedMobile(value); setErrorMsg(null); }}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.email_address','Email Address *')}
                    icon="mail"
                    value={form.email}
                    onChangeText={(t) => updateField('email', t)}
                    autoCapitalize="none"
                    keyboardType="email-address"
                  />
                  <OtpVerify
                    key={email}
                    target={email}
                    valid={emailValid}
                    verified={emailValid && verifiedEmail === email}
                    send={sendRegistrationOtp}
                    verify={verifyRegistrationOtp}
                    onVerified={(value, res) => { setVerifiedEmail(value); setEmailProof(res?.email_proof); setErrorMsg(null); }}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.password_min_6_chars','Password (Min. 6 chars) *')}
                    icon="lock"
                    value={form.password}
                    onChangeText={(t) => updateField('password', t)}
                    secureTextEntry={!showPassword}
                    rightElement={
                      <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={{ padding: 6 }}>
                        <Icon name={showPassword ? 'eye' : 'eye-off'} size={15} color={colors.textLight} />
                      </TouchableOpacity>
                    }
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.confirm_password','Confirm Password *')}
                    icon="lock"
                    value={form.confirmPassword}
                    onChangeText={(t) => updateField('confirmPassword', t)}
                    secureTextEntry={!showConfirmPassword}
                    rightElement={
                      <TouchableOpacity onPress={() => setShowConfirmPassword(!showConfirmPassword)} style={{ padding: 6 }}>
                        <Icon name={showConfirmPassword ? 'eye' : 'eye-off'} size={15} color={colors.textLight} />
                      </TouchableOpacity>
                    }
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.referral_code_optional','Referral Code (Optional)')}
                    icon="gift"
                    value={form.referralCode}
                    onChangeText={(t) => updateField('referralCode', t)}
                    autoCapitalize="characters"
                  />
                </View>
              </View>
            )}

            {/* ── STEP 1: Business Details ── */}
            {currentStep === 1 && (
              <View style={styles.stepForm}>
                <Text style={[styles.stepSectionHeading, { color: colors.text }]}>{i18n.t('register.2_business_location','2. Business & Location')} </Text>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>{i18n.t('register.entity_company_type','Entity / Company Type')} *</Text>
                  <TouchableOpacity
                    style={[styles.dropdownTrigger, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}
                    onPress={() => setPicker('companyType')}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.dropdownText, { color: form.companyType ? colors.text : colors.textLight }]}>
                      {COMPANY_TYPES.find((c) => c.value === form.companyType)?.label || 'Select an option'}
                    </Text>
                    <Icon name="chevron-down" size={14} color={colors.textLight} />
                  </TouchableOpacity>
                </View>

                {needsCompanyName && (
                  <View style={styles.fieldGroup}>
                    <FloatingInput
                      label={`${i18n.t('register.company_agency_name','Company / Agency Name')} *`}
                      icon="storefront"
                      value={form.companyName}
                      onChangeText={(t) => updateField('companyName', t)}
                    />
                  </View>
                )}

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.office_current_address','Office / Current Address *')}
                    icon="location"
                    value={form.currentAddress}
                    onChangeText={(t) => updateField('currentAddress', t)}
                    multiline
                  />
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <FloatingInput
                      label={i18n.t('register.pin_code','PIN Code *')}
                      icon="map"
                      value={form.pincode}
                      onChangeText={(t) => updateField('pincode', t)}
                      keyboardType="number-pad"
                      maxLength={6}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FloatingInput
                      label={i18n.t('register.city','City')}
                      icon="location"
                      value={form.city}
                      onChangeText={(t) => updateField('city', t)}
                    />
                  </View>
                </View>
              </View>
            )}

            {/* ── STEP 2: Bank Details ── */}
            {currentStep === 2 && (
              <View style={styles.stepForm}>
                <Text style={[styles.stepSectionHeading, { color: colors.text }]}>{i18n.t('register.3_payout_bank_account','3. Payout & Bank Account')} </Text>
                <Text style={[styles.stepSubDesc, { color: colors.textMid }]}>
                  Your commissions will be directly deposited into this verified bank account.
                </Text>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>{i18n.t('register.bank_name','Bank Name *')} </Text>
                  <TouchableOpacity
                    style={[styles.dropdownTrigger, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}
                    onPress={() => setPicker('bank')}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.dropdownText, { color: form.bankName ? colors.text : colors.textLight }]}>
                      {form.bankName || 'Select your bank'}
                    </Text>
                    <Icon name="chevron-down" size={14} color={colors.textLight} />
                  </TouchableOpacity>
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.account_number','Account Number *')}
                    icon="wallet"
                    value={form.accountNumber}
                    onChangeText={(t) => updateField('accountNumber', t)}
                    keyboardType="number-pad"
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.confirm_account_number','Confirm Account Number')}
                    icon="wallet"
                    value={form.confirmAccountNumber}
                    onChangeText={(t) => updateField('confirmAccountNumber', t)}
                    keyboardType="number-pad"
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.ifsc_code','IFSC Code *')}
                    icon="pricetag"
                    value={form.ifsc}
                    onChangeText={(t) => updateField('ifsc', t)}
                    autoCapitalize="characters"
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.account_holder_name','Account Holder Name')}
                    icon="person"
                    value={form.accountHolderName}
                    onChangeText={(t) => updateField('accountHolderName', t)}
                  />
                </View>
              </View>
            )}

            {/* ── STEP 3: KYC Details ── */}
            {currentStep === 3 && (
              <View style={styles.stepForm}>
                <Text style={[styles.stepSectionHeading, { color: colors.text }]}>{i18n.t('register.4_identity_verification','4. Identity & Verification')} </Text>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.pan_card_number','PAN Card Number *')}
                    icon="id-card"
                    value={form.pan}
                    onChangeText={(t) => updateField('pan', t.toUpperCase())}
                    autoCapitalize="characters"
                    maxLength={10}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.aadhaar_card_number','Aadhaar Card Number')}
                    icon="finger-print"
                    value={form.aadhaar}
                    onChangeText={(t) => updateField('aadhaar', t)}
                    keyboardType="number-pad"
                    maxLength={12}
                  />
                  <AadhaarVerify key={form.aadhaar.trim()} aadhaar={form.aadhaar.trim()} identity={{ email: form.email.trim().toLowerCase(), email_proof: emailProof }} />
                </View>

                <View style={styles.fieldGroup}>
                  <FloatingInput
                    label={i18n.t('register.team_code_optional','Team Code (Optional)')}
                    icon="people"
                    value={form.referralCode}
                    onChangeText={(t) => updateField('referralCode', t)}
                    autoCapitalize="characters"
                  />
                </View>

                <TouchableOpacity
                  style={styles.termsRow}
                  onPress={() => updateField('termsAgreed', !form.termsAgreed)}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.checkbox,
                      {
                        backgroundColor: form.termsAgreed ? primaryFill : colors.bgSecondary,
                        borderColor: form.termsAgreed ? primary : colors.border,
                      },
                    ]}
                  >
                    {form.termsAgreed && <Icon name="check" size={11} color="#FFF" />}
                  </View>
                  <Text style={[styles.termsText, { color: colors.textMid }]}>
                    I confirm that the details provided are accurate and I agree to the{' '}
                    <Text style={{ color: primary, fontWeight: '700' }} onPress={() => router.push('/(public)/legal?doc=terms')}>{i18n.t('register.terms_conditions','Terms & Conditions')} </Text> and{' '}
                    <Text style={{ color: primary, fontWeight: '700' }} onPress={() => router.push('/(public)/legal?doc=privacy')}>{i18n.t('register.privacy_policy','Privacy Policy')} </Text>.
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── BOTTOM ACTIONS ROW ── */}
            <View style={styles.actionsRow}>
              {currentStep > 0 && (
                <TouchableOpacity
                  style={[styles.prevBtn, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}
                  onPress={handlePrev}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.prevBtnText, { color: colors.text }]}>{i18n.t('register.back','Back')} </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[styles.nextBtn, { backgroundColor: primaryFill }]}
                onPress={handleNext}
                disabled={loading}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <>
                    <Text style={styles.nextBtnText}>
                      {currentStep === STEPS.length - 1 ? 'Submit Registration' : 'Continue'}
                    </Text>
                    <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}> →</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        {/* ── BANK SELECTION MODAL ── */}
        {/* Email OTP */}
        <Modal visible={otpVisible} transparent animationType="fade" onRequestClose={() => setOtpVisible(false)}>
          <KeyboardAvoidingView behavior="padding" style={[styles.modalOverlay, { justifyContent: 'center', padding: 20 }]}>
            <View style={[styles.otpBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.otpHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Verify your email</Text>
                <TouchableOpacity onPress={() => setOtpVisible(false)} accessibilityLabel="Close" hitSlop={10}>
                  <Icon name="close" size={18} color={colors.text} />
                </TouchableOpacity>
              </View>
              <Text style={{ color: colors.text, fontSize: 13 }}>{otpMessage || 'Sending OTP...'}</Text>
              <TextInput
                value={otp}
                onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                accessibilityLabel="6-digit OTP"
                style={[styles.otpInput, { color: colors.text, borderColor: colors.border }]}
              />
              <TouchableOpacity
                onPress={confirmOtp}
                disabled={otpLoading || otp.length !== 6}
                style={[styles.otpButton, { backgroundColor: primaryFill, opacity: otpLoading || otp.length !== 6 ? 0.6 : 1 }]}
              >
                {otpLoading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryActionBtnText}>Verify OTP</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={requestOtp} disabled={otpLoading} style={{ alignItems: 'center', padding: 6 }}>
                <Text style={{ color: primary, fontWeight: '700' }}>Resend OTP</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        <Modal
          visible={picker !== null}
          transparent
          animationType="slide"
          onRequestClose={() => setPicker(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.bankModalBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>{picker === 'companyType' ? i18n.t('register.entity_company_type','Entity / Company Type') : i18n.t('register.select_bank','Select Bank')} </Text>
                <TouchableOpacity onPress={() => setPicker(null)}>
                  <Icon name="close" size={18} color={colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.bankList} showsVerticalScrollIndicator={false}>
                {pickerOptions.map((option) => (
                  <TouchableOpacity
                    key={option.value}
                    style={[
                      styles.bankOption,
                      { backgroundColor: colors.bgSecondary, borderColor: colors.border },
                      form[pickerField] === option.value && { backgroundColor: `${primary}15`, borderColor: primary },
                    ]}
                    onPress={() => {
                      updateField(pickerField, option.value);
                      setPicker(null);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.bankOptionText, { color: colors.text }]}>{option.label}</Text>
                    {form[pickerField] === option.value && <Icon name="check" size={16} color={primary} />}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  welcomePage: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 28,
  },
  welcomeLogoWrap: {
    alignItems: 'center',
    marginBottom: 20,
  },
  welcomeLogo: {
    width: 170,
    height: 46,
  },
  welcomeHeader: {
    alignItems: 'center',
    marginBottom: 12,
  },
  welcomeTitle: {
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 6,
  },
  welcomeSubtitle: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  welcomeDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  welcomeIllustration: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  welcomeIllustrationImg: {
    width: '100%',
    height: '100%',
    maxHeight: 320,
  },
  welcomeActions: {
    width: '100%',
    alignItems: 'center',
  },
  welcomePrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 52,
    borderRadius: 14,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  welcomePrimaryBtnText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '800',
  },
  welcomeLoginLink: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 14,
  },
  navBar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  backNavBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  headerLogo: {
    width: 130,
    height: 36,
  },
  signInLink: {
    fontSize: 13,
    fontWeight: '800',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  formCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  badgeRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  partnerBadge: {
    backgroundColor: '#E8F1FA',
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  partnerBadgeText: {
    color: '#083E7A',
    fontSize: 11.5,
    fontWeight: '800',
  },
  mainTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  mainSubtitle: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
    marginBottom: 20,
  },
  stepProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
    paddingHorizontal: 4,
  },
  stepIndicatorNode: {
    alignItems: 'center',
    gap: 4,
  },
  stepCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: {
    fontSize: 12,
    fontWeight: '800',
  },
  stepNodeLabel: {
    fontSize: 10.5,
  },
  stepLine: {
    flex: 1,
    height: 2,
    marginHorizontal: 4,
    marginBottom: 16,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 16,
  },
  errorBannerText: {
    flex: 1,
    color: '#991B1B',
    fontSize: 12.5,
    fontWeight: '600',
  },
  stepForm: {
    gap: 14,
  },
  stepSectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 4,
  },
  stepSubDesc: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: -4,
    marginBottom: 6,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 13.5,
    fontWeight: '500',
  },
  inputWithPrefix: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  prefixText: {
    fontSize: 13.5,
    fontWeight: '700',
    marginRight: 6,
  },
  textInputInPrefix: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  passwordInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 6,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  termsText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 24,
  },
  prevBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prevBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 12,
    shadowColor: '#0D5CAB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 3,
  },
  nextBtnText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '800',
  },
  successScroll: {
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
  },
  successCard: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
  },
  successIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#E8F1FA',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successTitle: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 6,
  },
  successSubtitle: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  codeBox: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    marginBottom: 20,
  },
  codeBoxLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  codeBoxValue: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 1,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 48,
    borderRadius: 12,
  },
  primaryActionBtnText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '800',
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  dropdownText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  otpBox: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 14 },
  otpHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  otpInput: { borderWidth: 1, borderRadius: 10, height: 48, fontSize: 20, letterSpacing: 8, textAlign: 'center' },
  otpButton: { height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  bankModalBox: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '70%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  bankList: {
    padding: 12,
  },
  bankOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
  },
  bankOptionText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
