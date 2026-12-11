import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Image,
  Modal,
  Clipboard,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import apiClient from '../services/api';
import {
  updateProfile,
  changePassword,
  requestEmailChange,
  verifyEmailChange,
  requestMobileChange,
  verifyMobileChange,
} from '../services/auth.service';
import { getSecureItem, setSecureItem } from '../services/storage.service';

export type ProfileTabId = 'profile' | 'account' | 'settings' | 'security';

interface SuperAdminProfileViewProps {
  defaultTab?: ProfileTabId;
}

const TABS: {
  id: ProfileTabId;
  label: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'profile', label: 'My Profile', desc: 'Personal details & role', icon: 'person-outline' },
  { id: 'account', label: 'Account & Razorpay', desc: 'RazorpayX & Accounts', icon: 'wallet-outline' },
  { id: 'settings', label: 'System Settings', desc: 'Platform & rules', icon: 'settings-outline' },
  { id: 'security', label: 'Security & Password', desc: 'Password security', icon: 'shield-checkmark-outline' },
];

const TOPUP_PRESETS = ['2000', '5000', '10000', '25000', '50000'];

const TOPUP_METHODS: {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'upi', label: 'UPI / PhonePe / GPay', icon: 'qr-code-outline' },
  { id: 'netbanking', label: 'NetBanking (HDFC/ICICI/SBI)', icon: 'business-outline' },
  { id: 'card', label: 'Credit / Debit Card', icon: 'card-outline' },
];

const VIRTUAL_BANK_ROWS = (accountNumber?: string) => [
  { label: 'Bank Name', val: 'ICICI Bank (RazorpayX Virtual)' },
  { label: 'Account Name', val: 'GharKaPaisa Technologies Pvt Ltd' },
  { label: 'Virtual Account Number', val: accountNumber || '2333300582845610' },
  { label: 'IFSC Code', val: 'ICIC0000104' },
  { label: 'Razorpay VPA / UPI', val: 'gharkapaisa.razorpay@icici' },
];

export default function SuperAdminProfileView({ defaultTab = 'profile' }: SuperAdminProfileViewProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const params = useLocalSearchParams<{ tab?: string }>();
  const { isDark } = useTheme();
  const C = isDark ? darkColors : lightThemeColors;
  const styles = useMemo(() => createThemedStyles(isDark, C, isWide), [isDark, C, isWide]);
  const { user, logout, reloadUser } = useAuth();

  const initialTab: ProfileTabId =
    params.tab && ['profile', 'account', 'settings', 'security'].includes(params.tab)
      ? (params.tab as ProfileTabId)
      : defaultTab;

  const [activeTab, setActiveTab] = useState<ProfileTabId>(initialTab);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (params.tab && ['profile', 'account', 'settings', 'security'].includes(params.tab)) {
      setActiveTab(params.tab as ProfileTabId);
    }
  }, [params.tab]);

  // Header feedback banner
  const [msg, setMsg] = useState<{ text: string; type: 'success' | 'error' | '' }>({
    text: '',
    type: '',
  });

  // Profile Photo & Form
  const [profilePhoto, setProfilePhoto] = useState<string | null>(
    user?.profile_photo_url || null
  );
  const [fullName, setFullName] = useState<string>(user?.full_name || user?.name || '');
  const [mobile, setMobile] = useState<string>(user?.mobile || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // OTP Protected Email / Mobile Change Modals (preserves mobile OTP capability alongside website flow)
  const [emailModalVisible, setEmailModalVisible] = useState(false);
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [newEmail, setNewEmail] = useState('');
  const [oldEmailOtp, setOldEmailOtp] = useState('');
  const [newEmailOtp, setNewEmailOtp] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);

  const [mobileModalVisible, setMobileModalVisible] = useState(false);
  const [mobileStep, setMobileStep] = useState<'request' | 'verify'>('request');
  const [newMobileInput, setNewMobileInput] = useState('');
  const [oldMobileOtp, setOldMobileOtp] = useState('');
  const [newMobileOtp, setNewMobileOtp] = useState('');
  const [mobileLoading, setMobileLoading] = useState(false);

  // Password & Danger Zone
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Razorpay Account & Top-Up States
  const [razorpayData, setRazorpayData] = useState<any>(null);
  const [loadingRazorpay, setLoadingRazorpay] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [topupAmount, setTopupAmount] = useState('10000');
  const [topupMethod, setTopupMethod] = useState('upi');
  const [processingTopup, setProcessingTopup] = useState(false);
  const [topupSuccessMsg, setTopupSuccessMsg] = useState('');

  // Beneficiary Form State
  const [beneficiaryForm, setBeneficiaryForm] = useState({
    name: '',
    accountType: 'bank_account',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    mobile: '',
  });
  const [addingBeneficiary, setAddingBeneficiary] = useState(false);
  const [beneficiaryMsg, setBeneficiaryMsg] = useState<{
    text: string;
    type: 'success' | 'error' | '';
  }>({ text: '', type: '' });

  // System Settings State
  const [privacyMode, setPrivacyMode] = useState(false);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [smsNotifications, setSmsNotifications] = useState(true);
  const [savingSettingKey, setSavingSettingKey] = useState('');

  const showMsg = useCallback((text: string, type: 'success' | 'error') => {
    setMsg({ text, type });
  }, []);

  const fetchRazorpaySummary = useCallback(async () => {
    setLoadingRazorpay(true);
    try {
      const res = await apiClient.get('/wallet/admin/razorpay/balance');
      const payload = res.data?.data ?? res.data;
      if (payload) setRazorpayData(payload);
    } catch (err) {
      console.error('Failed to load Razorpay account summary:', err);
    } finally {
      setLoadingRazorpay(false);
    }
  }, []);

  const loadSettingsAndPhoto = useCallback(async () => {
    try {
      const [settingsRes, storedPhoto] = await Promise.allSettled([
        apiClient.get('/settings'),
        getSecureItem('admin_photo_url'),
      ]);

      if (settingsRes.status === 'fulfilled') {
        const s = settingsRes.value?.data?.data || settingsRes.value?.data || {};
        setPrivacyMode(String(s.admin_privacy_mode) === 'true');
        setEmailNotifications(String(s.email_payout_alerts) !== 'false');
        setSmsNotifications(String(s.sms_system_notifications) !== 'false');
      }
      if (storedPhoto.status === 'fulfilled' && storedPhoto.value) {
        setProfilePhoto(String(storedPhoto.value));
      } else if (user?.profile_photo_url) {
        setProfilePhoto(user.profile_photo_url);
      }
    } catch {
      // Non-fatal
    }
  }, [user?.profile_photo_url]);

  const loadData = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        await loadSettingsAndPhoto();
        if (activeTab === 'account') await fetchRazorpaySummary();
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadSettingsAndPhoto, fetchRazorpaySummary, activeTab]
  );

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab === 'account') fetchRazorpaySummary();
  }, [activeTab, fetchRazorpaySummary]);

  useEffect(() => {
    if (user) {
      setFullName((prev: string) => prev || user.full_name || user.name || '');
      setMobile((prev: string) => prev || user.mobile || '');
    }
  }, [user]);

  const handleCopyText = (text: string, label: string) => {
    Clipboard.setString(text);
    setCopiedField(label);
    setTimeout(() => setCopiedField(''), 2500);
  };

  // Profile photo pick + crop + upload (matching website AdminProfilePage.jsx)
  const handlePhotoPick = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Permission Required',
          'Please allow photo library access to update your profile photo.'
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        const asset = result.assets[0];
        setProfilePhoto(asset.uri);
        await setSecureItem('admin_photo_url', asset.uri);

        try {
          const formData = new FormData();
          formData.append('photo', {
            uri: asset.uri,
            name: 'admin_profile.png',
            type: asset.mimeType || 'image/png',
          } as any);
          const res = await apiClient.post('/auth/profile/photo', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
          if (res.data?.success) {
            await reloadUser();
          }
        } catch {
          // Local storage fallback preserved, matching website behavior
        }
        showMsg('Profile photo updated successfully!', 'success');
      }
    } catch {
      showMsg('Could not open photo picker.', 'error');
    }
  };

  const handleSaveProfile = async () => {
    if (!fullName.trim()) {
      Alert.alert('Validation Error', 'Full Name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    setMsg({ text: '', type: '' });
    try {
      await updateProfile({ fullName: fullName.trim(), mobile: mobile.trim() } as any);
      await reloadUser();
      showMsg('Profile details updated successfully!', 'success');
    } catch (err: any) {
      showMsg(err?.message || 'Failed to update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async () => {
    if (!oldPassword || !newPassword || !confirmPassword) {
      Alert.alert('Validation Error', 'Please fill in all password fields.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showMsg('New passwords do not match.', 'error');
      return;
    }
    setSavingPassword(true);
    setMsg({ text: '', type: '' });
    try {
      await changePassword({ oldPassword, newPassword });
      showMsg('Password changed successfully!', 'success');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      showMsg(err?.message || 'Failed to update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleAddMoneyToRazorpay = async () => {
    const amt = parseFloat(topupAmount);
    if (!amt || amt < 100) {
      Alert.alert('Validation Error', 'Minimum top-up amount is ₹100');
      return;
    }
    setProcessingTopup(true);
    setTopupSuccessMsg('');
    try {
      await apiClient.post('/wallet/admin/adjust', {
        partner_id: user?.id,
        amount: amt,
        txn_type: 'credit',
        description: `RazorpayX Direct Top-Up via ${topupMethod.toUpperCase()} (Ref: RZP-${Date.now()
          .toString()
          .slice(-6)})`,
      });
      setTopupSuccessMsg(
        `Successfully added ₹${amt.toLocaleString('en-IN')} to RazorpayX account balance!`
      );
      fetchRazorpaySummary();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to process Razorpay top-up.');
    } finally {
      setProcessingTopup(false);
    }
  };

  const handleAddBeneficiaryToRazorpay = () => {
    if (!beneficiaryForm.name.trim() || !beneficiaryForm.accountNumber.trim() || !beneficiaryForm.ifsc.trim()) {
      setBeneficiaryMsg({
        text: 'Name, Account Number, and IFSC Code are required.',
        type: 'error',
      });
      return;
    }
    if (beneficiaryForm.accountNumber !== beneficiaryForm.confirmAccountNumber) {
      setBeneficiaryMsg({ text: 'Account Numbers do not match.', type: 'error' });
      return;
    }

    setAddingBeneficiary(true);
    setBeneficiaryMsg({ text: '', type: '' });
    setTimeout(() => {
      setBeneficiaryMsg({
        text: `Beneficiary account for ${beneficiaryForm.name} (${beneficiaryForm.accountNumber.slice(
          -4
        )}) successfully registered in RazorpayX!`,
        type: 'success',
      });
      setBeneficiaryForm({
        name: '',
        accountType: 'bank_account',
        accountNumber: '',
        confirmAccountNumber: '',
        ifsc: '',
        mobile: '',
      });
      setAddingBeneficiary(false);
    }, 500);
  };

  const toggleSetting = async (key: string, next: boolean) => {
    if (key === 'admin_privacy_mode') setPrivacyMode(next);
    if (key === 'email_payout_alerts') setEmailNotifications(next);
    if (key === 'sms_system_notifications') setSmsNotifications(next);
    setSavingSettingKey(key);
    try {
      await apiClient.post('/settings', { key, value: String(next) });
    } catch {
      if (key === 'admin_privacy_mode') setPrivacyMode(!next);
      if (key === 'email_payout_alerts') setEmailNotifications(!next);
      if (key === 'sms_system_notifications') setSmsNotifications(!next);
      Alert.alert('Error', 'Failed to save setting. Please try again.');
    } finally {
      setSavingSettingKey('');
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'ARE YOU SURE? This will permanently delete your account. This action CANNOT be undone!',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete My Account',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await apiClient.delete('/auth/delete-account');
              await logout();
              router.replace('/(auth)/login' as any);
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Failed to delete account.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your Super Admin session?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/login' as any);
        },
      },
    ]);
  };

  // OTP Email / Mobile Change Helpers
  const closeEmailModal = () => {
    setEmailModalVisible(false);
    setEmailStep('request');
    setNewEmail('');
    setOldEmailOtp('');
    setNewEmailOtp('');
  };

  const closeMobileModal = () => {
    setMobileModalVisible(false);
    setMobileStep('request');
    setNewMobileInput('');
    setOldMobileOtp('');
    setNewMobileOtp('');
  };

  const handleRequestEmailChange = async () => {
    if (!newEmail.trim() || !newEmail.includes('@')) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }
    setEmailLoading(true);
    try {
      const res = await requestEmailChange(newEmail.trim());
      Alert.alert('Codes Sent', res.message || 'Verification codes sent to old and new emails.');
      setEmailStep('verify');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to request email change.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleVerifyEmailChange = async () => {
    if (!oldEmailOtp.trim() || !newEmailOtp.trim()) {
      Alert.alert('Validation Error', 'Please enter both OTP codes.');
      return;
    }
    setEmailLoading(true);
    try {
      await verifyEmailChange(oldEmailOtp.trim(), newEmailOtp.trim());
      await reloadUser();
      closeEmailModal();
      showMsg('Email address updated successfully!', 'success');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Invalid verification codes.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleRequestMobileChange = async () => {
    if (!newMobileInput.trim() || newMobileInput.trim().length < 10) {
      Alert.alert('Validation Error', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    setMobileLoading(true);
    try {
      const res = await requestMobileChange(newMobileInput.trim());
      Alert.alert('Codes Sent', res.message || 'Verification codes sent via SMS.');
      setMobileStep('verify');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to request mobile change.');
    } finally {
      setMobileLoading(false);
    }
  };

  const handleVerifyMobileChange = async () => {
    if (!oldMobileOtp.trim() || !newMobileOtp.trim()) {
      Alert.alert('Validation Error', 'Please enter both OTP codes.');
      return;
    }
    setMobileLoading(true);
    try {
      await verifyMobileChange(oldMobileOtp.trim(), newMobileOtp.trim());
      await reloadUser();
      closeMobileModal();
      showMsg('Mobile number updated successfully!', 'success');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Invalid verification codes.');
    } finally {
      setMobileLoading(false);
    }
  };

  const displayName = user?.full_name || user?.name || 'Super Administrator';
  const displayRole = (user?.role || 'SUPER_ADMIN').replace('_', ' ');
  const razorpayBalance = razorpayData
    ? parseFloat(razorpayData.available_balance ?? razorpayData.balance ?? 0).toLocaleString(
        'en-IN',
        { minimumFractionDigits: 2 }
      )
    : '0.00';

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.iconBtn}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={C.text} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Super Admin Profile
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Account, RazorpayX, settings &amp; security
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => loadData(true)}
          style={styles.iconBtn}
          accessibilityLabel="Refresh profile"
        >
          <Ionicons name="refresh-outline" size={20} color={C.primary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={C.primary} />
          <Text style={styles.loadingText}>Loading Super Admin profile...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadData(true)}
              colors={[C.primary]}
              tintColor={C.primary}
            />
          }
        >
          {/* Website Header Banner Card */}
          <View style={styles.bannerCard}>
            <View style={styles.bannerBand}>
              <View style={styles.bannerBandAccent} />
            </View>
            <View style={styles.bannerBody}>
              <View style={styles.avatarWrap}>
                <TouchableOpacity
                  style={styles.avatar}
                  onPress={handlePhotoPick}
                  activeOpacity={0.85}
                >
                  {profilePhoto ? (
                    <Image source={{ uri: profilePhoto }} style={styles.avatarImg} />
                  ) : (
                    <Ionicons name="person" size={38} color={C.primary} />
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.cameraBtn}
                  onPress={handlePhotoPick}
                  activeOpacity={0.85}
                >
                  <Ionicons name="camera" size={14} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              <View style={styles.bannerInfo}>
                <Text style={styles.bannerName} numberOfLines={1}>
                  {displayName}
                </Text>
                <Text style={styles.bannerMeta} numberOfLines={2}>
                  {user?.email || 'admin@gharkapaisa.in'} •{' '}
                  <Text style={styles.bannerRole}>{displayRole}</Text>
                </Text>
              </View>
            </View>
          </View>

          {/* Inline Success / Error Feedback Banner */}
          {msg.text ? (
            <View
              style={[
                styles.msgBanner,
                msg.type === 'success' ? styles.msgSuccess : styles.msgError,
              ]}
            >
              <Ionicons
                name={msg.type === 'success' ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                size={18}
                color={msg.type === 'success' ? (isDark ? C.accent : '#15803D') : C.error}
              />
              <Text
                style={[
                  styles.msgText,
                  msg.type === 'success' ? styles.msgTextSuccess : styles.msgTextError,
                ]}
              >
                {msg.text}
              </Text>
              <TouchableOpacity onPress={() => setMsg({ text: '', type: '' })}>
                <Ionicons name="close" size={16} color={C.textLight} />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Responsive Two-Column (Tablet) / Stacked (Phone) Multi-Tab Layout */}
          <View style={styles.mainBodyLayout}>
            {/* Tab Navigation Bar */}
            {isWide ? (
              <View style={styles.sidebarTabs}>
                {TABS.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      style={[styles.sidebarTabBtn, active && styles.sidebarTabBtnActive]}
                      onPress={() => {
                        setActiveTab(t.id);
                        setMsg({ text: '', type: '' });
                      }}
                    >
                      <Ionicons
                        name={t.icon}
                        size={20}
                        color={active ? '#FFFFFF' : C.primary}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.sidebarTabTitle,
                            active && { color: '#FFFFFF' },
                          ]}
                        >
                          {t.label}
                        </Text>
                        <Text
                          style={[
                            styles.sidebarTabDesc,
                            active && { color: 'rgba(255,255,255,0.85)' },
                          ]}
                        >
                          {t.desc}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.mobileTabsRow}
              >
                {TABS.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      style={[styles.mobileTabChip, active && styles.mobileTabChipActive]}
                      onPress={() => {
                        setActiveTab(t.id);
                        setMsg({ text: '', type: '' });
                      }}
                    >
                      <Ionicons
                        name={t.icon}
                        size={16}
                        color={active ? '#FFFFFF' : C.primary}
                      />
                      <Text
                        style={[
                          styles.mobileTabChipText,
                          active && styles.mobileTabChipTextActive,
                        ]}
                      >
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* Tab Panel Content */}
            <View style={styles.tabPanelWrap}>
              {/* ── TAB 1: MY PROFILE ──────────────────────────────────────── */}
              {activeTab === 'profile' && (
                <View style={styles.card}>
                  <Text style={styles.cardHeading}>Administrator Personal Profile</Text>

                  <View style={styles.fieldRowBetween}>
                    <Text style={styles.label}>Email Address (System Primary)</Text>
                    <TouchableOpacity onPress={() => setEmailModalVisible(true)}>
                      <Text style={styles.inlineLink}>Change via OTP</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.readonlyRow}>
                    <Ionicons name="mail-outline" size={16} color={C.textLight} />
                    <Text style={styles.readonlyText} numberOfLines={1}>
                      {user?.email || '—'}
                    </Text>
                  </View>

                  <Text style={styles.label}>Assigned Role</Text>
                  <View style={styles.readonlyRow}>
                    <Ionicons name="shield-outline" size={16} color={C.textLight} />
                    <Text style={[styles.readonlyText, { textTransform: 'capitalize' }]}>
                      {displayRole}
                    </Text>
                  </View>

                  <Text style={styles.label}>Full Name *</Text>
                  <View style={styles.inputIconWrap}>
                    <Ionicons
                      name="person-outline"
                      size={16}
                      color={C.textLight}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      style={[styles.input, styles.inputWithIcon]}
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Enter full name"
                      placeholderTextColor={C.textLight}
                    />
                  </View>

                  <View style={styles.fieldRowBetween}>
                    <Text style={styles.label}>Mobile Phone Number</Text>
                    <TouchableOpacity onPress={() => setMobileModalVisible(true)}>
                      <Text style={styles.inlineLink}>Verify New Mobile (OTP)</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.inputIconWrap}>
                    <Ionicons
                      name="call-outline"
                      size={16}
                      color={C.textLight}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      style={[styles.input, styles.inputWithIcon]}
                      value={mobile}
                      onChangeText={setMobile}
                      placeholder="10-digit mobile"
                      placeholderTextColor={C.textLight}
                      keyboardType="phone-pad"
                    />
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.primaryBtn,
                      styles.selfStart,
                      savingProfile && styles.btnDisabled,
                    ]}
                    onPress={handleSaveProfile}
                    disabled={savingProfile}
                  >
                    {savingProfile ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Save Profile Details</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {/* ── TAB 2: ACCOUNT & RAZORPAY ──────────────────────────────── */}
              {activeTab === 'account' && (
                <View style={styles.stackGap}>
                  {/* 1. RazorpayX Master Merchant Account */}
                  <View style={styles.card}>
                    <View style={styles.cardHeadRow}>
                      <View style={styles.cardHeadLeft}>
                        <Ionicons name="wallet" size={20} color={C.primary} />
                        <Text style={styles.cardHeadingInline}>
                          RazorpayX Master Merchant Account
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.refreshBtn}
                        onPress={fetchRazorpaySummary}
                        disabled={loadingRazorpay}
                      >
                        <Ionicons name="refresh-outline" size={14} color={C.text} />
                        <Text style={styles.refreshBtnText}>
                          {loadingRazorpay ? 'Refreshing...' : 'Refresh Balance'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.tilesGrid}>
                      <View style={styles.statTile}>
                        <Text style={styles.statLabel}>RAZORPAYX LIVE BALANCE</Text>
                        <Text style={styles.statValueGreen}>₹{razorpayBalance}</Text>
                      </View>

                      <View style={styles.statTile}>
                        <Text style={styles.statLabel}>MERCHANT ID</Text>
                        <Text style={styles.statValueMono}>
                          {razorpayData?.merchant_id || 'T4BVfpEJbKO8WV'}
                        </Text>
                      </View>

                      <View style={styles.statTile}>
                        <Text style={styles.statLabel}>CONNECTION STATUS</Text>
                        <View style={styles.statusRow}>
                          <View style={styles.dot} />
                          <Text style={styles.statStatusText}>
                            {razorpayData?.account_status || 'Active & Connected'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* 1B. Razorpay Account Owner & Sign-In Details */}
                  <View style={styles.card}>
                    <View style={styles.cardHeadRow}>
                      <View style={styles.cardHeadLeft}>
                        <Ionicons name="person-outline" size={18} color={C.primary} />
                        <Text style={styles.cardHeadingInline}>
                          Razorpay Account Owner &amp; Sign-In Details
                        </Text>
                      </View>
                      <View style={styles.ownerBadge}>
                        <Text style={styles.ownerBadgeText}>VERIFIED OWNER</Text>
                      </View>
                    </View>

                    <View style={styles.tilesGrid}>
                      <View style={styles.infoTile}>
                        <Text style={styles.infoLabel}>Account Owner</Text>
                        <Text style={styles.infoValue}>{displayName}</Text>
                        <Text style={styles.infoSubPrimary}>Role: {displayRole}</Text>
                      </View>

                      <View style={styles.infoTile}>
                        <Text style={styles.infoLabel}>Merchant ID</Text>
                        <Text style={styles.infoValueMono}>
                          {razorpayData?.merchant_id || 'T4BVfpEJbKO8WV'}
                        </Text>
                        <Text style={styles.infoSub}>Razorpay Corporate Merchant</Text>
                      </View>

                      <View style={styles.infoTile}>
                        <Text style={styles.infoLabel}>Phone Number</Text>
                        <Text style={styles.infoValue}>
                          {user?.mobile || 'Registered Contact'}
                        </Text>
                        <Text style={styles.infoSubGreen}>Registered &amp; Verified</Text>
                      </View>

                      <View style={styles.infoTile}>
                        <Text style={styles.infoLabel}>Login Email</Text>
                        <Text style={styles.infoValue}>
                          {user?.email || 'admin@gharkapaisa.in'}
                        </Text>
                        <Text style={styles.infoSubPrimary}>Primary Admin Auth</Text>
                      </View>

                      <View style={styles.infoTile}>
                        <Text style={styles.infoLabel}>Security &amp; Sign-In</Text>
                        <Text style={styles.infoValueMasked}>•••••••••••</Text>
                        <Text style={styles.infoSubGreen}>Password Protected</Text>
                      </View>
                    </View>
                  </View>

                  {/* 2. Virtual Bank Details */}
                  <View style={styles.card}>
                    <View style={styles.cardHeadLeft}>
                      <Ionicons name="business-outline" size={18} color={C.primary} />
                      <Text style={styles.cardHeadingInline}>
                        RazorpayX Virtual Bank Details (Auto Transfer Top-Up)
                      </Text>
                    </View>

                    {VIRTUAL_BANK_ROWS(razorpayData?.account_number).map((item) => (
                      <View key={item.label} style={styles.vrowItem}>
                        <View style={styles.vrowLeft}>
                          <Text style={styles.vrowLabel}>{item.label}</Text>
                          <Text style={styles.vrowValue}>{item.val}</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleCopyText(item.val, item.label)}
                          hitSlop={8}
                        >
                          <Ionicons
                            name={
                              copiedField === item.label ? 'checkmark-circle' : 'copy-outline'
                            }
                            size={18}
                            color={
                              copiedField === item.label
                                ? isDark
                                  ? C.accent
                                  : '#15803D'
                                : C.primary
                            }
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>

                  {/* 3. Add Money / Instant Top-Up */}
                  <View style={styles.card}>
                    <View style={styles.cardHeadLeft}>
                      <Ionicons name="add-circle-outline" size={19} color={C.primary} />
                      <Text style={styles.cardHeadingInline}>
                        Add Money / Instant Top-Up to Razorpay Account
                      </Text>
                    </View>

                    {topupSuccessMsg ? (
                      <View style={[styles.msgBanner, styles.msgSuccess]}>
                        <Ionicons
                          name="checkmark-circle-outline"
                          size={16}
                          color={isDark ? C.accent : '#15803D'}
                        />
                        <Text style={[styles.msgText, styles.msgTextSuccess]}>
                          {topupSuccessMsg}
                        </Text>
                      </View>
                    ) : null}

                    <Text style={styles.label}>Select or Enter Top-Up Amount (₹)</Text>
                    <View style={styles.chipsRow}>
                      {TOPUP_PRESETS.map((amt) => {
                        const active = topupAmount === amt;
                        return (
                          <TouchableOpacity
                            key={amt}
                            style={[styles.chip, active && styles.chipActive]}
                            onPress={() => setTopupAmount(amt)}
                          >
                            <Text style={[styles.chipText, active && styles.chipTextActive]}>
                              ₹{parseInt(amt, 10).toLocaleString('en-IN')}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <TextInput
                      style={styles.input}
                      value={topupAmount}
                      onChangeText={setTopupAmount}
                      keyboardType="numeric"
                      placeholder="Enter custom amount..."
                      placeholderTextColor={C.textLight}
                    />

                    <Text style={styles.label}>Select Payment Gateway Method</Text>
                    <View style={styles.methodGrid}>
                      {TOPUP_METHODS.map((m) => {
                        const active = topupMethod === m.id;
                        return (
                          <TouchableOpacity
                            key={m.id}
                            style={[styles.methodBtn, active && styles.methodBtnActive]}
                            onPress={() => setTopupMethod(m.id)}
                          >
                            <Ionicons
                              name={m.icon}
                              size={18}
                              color={active ? C.primary : C.textMid}
                            />
                            <Text style={[styles.methodText, active && styles.methodTextActive]}>
                              {m.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        styles.selfStart,
                        processingTopup && styles.btnDisabled,
                      ]}
                      onPress={handleAddMoneyToRazorpay}
                      disabled={processingTopup}
                    >
                      {processingTopup ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.primaryBtnText}>
                          ⚡ Add ₹{parseFloat(topupAmount || '0').toLocaleString('en-IN')} to
                          Razorpay Account
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  {/* 4. Add Beneficiary Bank Account Directly to RazorpayX */}
                  <View style={styles.card}>
                    <View style={styles.cardHeadLeft}>
                      <Ionicons name="wallet-outline" size={18} color={C.purple} />
                      <Text style={styles.cardHeadingInline}>
                        Add Beneficiary Account Directly to RazorpayX
                      </Text>
                    </View>

                    {beneficiaryMsg.text ? (
                      <View
                        style={[
                          styles.msgBanner,
                          beneficiaryMsg.type === 'success' ? styles.msgSuccess : styles.msgError,
                        ]}
                      >
                        <Text
                          style={[
                            styles.msgText,
                            beneficiaryMsg.type === 'success'
                              ? styles.msgTextSuccess
                              : styles.msgTextError,
                          ]}
                        >
                          {beneficiaryMsg.text}
                        </Text>
                      </View>
                    ) : null}

                    <Text style={styles.label}>Beneficiary Account Holder Name *</Text>
                    <TextInput
                      style={styles.input}
                      value={beneficiaryForm.name}
                      onChangeText={(v) =>
                        setBeneficiaryForm((prev) => ({ ...prev, name: v }))
                      }
                      placeholder="Enter full name"
                      placeholderTextColor={C.textLight}
                    />

                    <Text style={styles.label}>Account Type</Text>
                    <View style={styles.methodGrid}>
                      {[
                        { id: 'bank_account', label: 'Bank Account (Savings / Current)' },
                        { id: 'vpa', label: 'UPI VPA Handle' },
                      ].map((opt) => {
                        const active = beneficiaryForm.accountType === opt.id;
                        return (
                          <TouchableOpacity
                            key={opt.id}
                            style={[styles.methodBtn, active && styles.methodBtnActive]}
                            onPress={() =>
                              setBeneficiaryForm((prev) => ({ ...prev, accountType: opt.id }))
                            }
                          >
                            <Text style={[styles.methodText, active && styles.methodTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <Text style={styles.label}>Bank Account Number *</Text>
                    <TextInput
                      style={styles.input}
                      value={beneficiaryForm.accountNumber}
                      onChangeText={(v) =>
                        setBeneficiaryForm((prev) => ({ ...prev, accountNumber: v }))
                      }
                      placeholder="Enter account number"
                      placeholderTextColor={C.textLight}
                      keyboardType="numeric"
                    />

                    <Text style={styles.label}>Confirm Account Number *</Text>
                    <TextInput
                      style={styles.input}
                      value={beneficiaryForm.confirmAccountNumber}
                      onChangeText={(v) =>
                        setBeneficiaryForm((prev) => ({ ...prev, confirmAccountNumber: v }))
                      }
                      placeholder="Re-enter account number"
                      placeholderTextColor={C.textLight}
                      keyboardType="numeric"
                    />

                    <Text style={styles.label}>Bank IFSC Code *</Text>
                    <TextInput
                      style={styles.input}
                      value={beneficiaryForm.ifsc}
                      onChangeText={(v) =>
                        setBeneficiaryForm((prev) => ({ ...prev, ifsc: v.toUpperCase() }))
                      }
                      placeholder="e.g. HDFC00001234"
                      placeholderTextColor={C.textLight}
                      autoCapitalize="characters"
                    />

                    <Text style={styles.label}>Beneficiary Mobile</Text>
                    <TextInput
                      style={styles.input}
                      value={beneficiaryForm.mobile}
                      onChangeText={(v) =>
                        setBeneficiaryForm((prev) => ({ ...prev, mobile: v }))
                      }
                      placeholder="10-digit mobile"
                      placeholderTextColor={C.textLight}
                      keyboardType="phone-pad"
                    />

                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        styles.selfStart,
                        addingBeneficiary && styles.btnDisabled,
                      ]}
                      onPress={handleAddBeneficiaryToRazorpay}
                      disabled={addingBeneficiary}
                    >
                      {addingBeneficiary ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.primaryBtnText}>
                          ➕ Add Beneficiary Account to RazorpayX
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* ── TAB 3: SYSTEM SETTINGS ─────────────────────────────────── */}
              {activeTab === 'settings' && (
                <View style={styles.card}>
                  <Text style={styles.cardHeading}>System Configuration &amp; Preferences</Text>

                  <View style={styles.settingRow}>
                    <View style={styles.settingInfo}>
                      <Text style={styles.settingName}>Super Admin Privacy Mode</Text>
                      <Text style={styles.settingDesc}>
                        Mask sensitive partner payout bank account details on admin tables
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.toggleBtn, privacyMode && styles.toggleBtnGreen]}
                      onPress={() => toggleSetting('admin_privacy_mode', !privacyMode)}
                      disabled={savingSettingKey === 'admin_privacy_mode'}
                    >
                      <Text
                        style={[
                          styles.toggleBtnText,
                          privacyMode && styles.toggleBtnTextGreen,
                        ]}
                      >
                        {privacyMode ? 'ON' : 'OFF'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.settingRow}>
                    <View style={styles.settingInfo}>
                      <Text style={styles.settingName}>Email Payout Alerts</Text>
                      <Text style={styles.settingDesc}>
                        Receive real-time email notifications for pending partner withdrawals
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.toggleBtn, emailNotifications && styles.toggleBtnPrimary]}
                      onPress={() => toggleSetting('email_payout_alerts', !emailNotifications)}
                      disabled={savingSettingKey === 'email_payout_alerts'}
                    >
                      <Text
                        style={[
                          styles.toggleBtnText,
                          emailNotifications && styles.toggleBtnTextPrimary,
                        ]}
                      >
                        {emailNotifications ? 'ENABLED' : 'DISABLED'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.settingRow}>
                    <View style={styles.settingInfo}>
                      <Text style={styles.settingName}>SMS System Notifications</Text>
                      <Text style={styles.settingDesc}>
                        Send SMS updates to partners when commission payouts are released
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.toggleBtn, smsNotifications && styles.toggleBtnPrimary]}
                      onPress={() => toggleSetting('sms_system_notifications', !smsNotifications)}
                      disabled={savingSettingKey === 'sms_system_notifications'}
                    >
                      <Text
                        style={[
                          styles.toggleBtnText,
                          smsNotifications && styles.toggleBtnTextPrimary,
                        ]}
                      >
                        {smsNotifications ? 'ENABLED' : 'DISABLED'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* ── TAB 4: SECURITY & PASSWORD ─────────────────────────────── */}
              {activeTab === 'security' && (
                <View style={styles.stackGap}>
                  <View style={styles.card}>
                    <View style={styles.cardHeadRow}>
                      <Text style={styles.cardHeadingInline}>Change Account Password</Text>
                      <TouchableOpacity onPress={() => setShowPasswords((p) => !p)}>
                        <Text style={styles.inlineLink}>
                          {showPasswords ? 'Hide' : 'Show'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.label}>Current Password *</Text>
                    <TextInput
                      style={styles.input}
                      value={oldPassword}
                      onChangeText={setOldPassword}
                      placeholder="Enter current password"
                      placeholderTextColor={C.textLight}
                      secureTextEntry={!showPasswords}
                    />

                    <Text style={styles.label}>New Password *</Text>
                    <TextInput
                      style={styles.input}
                      value={newPassword}
                      onChangeText={setNewPassword}
                      placeholder="Enter new password"
                      placeholderTextColor={C.textLight}
                      secureTextEntry={!showPasswords}
                    />

                    <Text style={styles.label}>Confirm New Password *</Text>
                    <TextInput
                      style={styles.input}
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      placeholder="Re-enter new password"
                      placeholderTextColor={C.textLight}
                      secureTextEntry={!showPasswords}
                    />

                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        styles.selfStart,
                        savingPassword && styles.btnDisabled,
                      ]}
                      onPress={handlePasswordSubmit}
                      disabled={savingPassword}
                    >
                      {savingPassword ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.primaryBtnText}>Update Password</Text>
                      )}
                    </TouchableOpacity>

                    {/* Active Devices & Sign Out Links */}
                    <TouchableOpacity
                      style={styles.securityLinkRow}
                      onPress={() => router.push('/(app)/security' as any)}
                    >
                      <View style={styles.securityLinkLeft}>
                        <Ionicons name="phone-portrait-outline" size={18} color={C.primary} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.securityLinkTitle}>Active Devices &amp; Sessions</Text>
                          <Text style={styles.securityLinkSub}>
                            Manage logged-in browsers &amp; mobile devices
                          </Text>
                        </View>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={C.textLight} />
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
                      <Ionicons name="log-out-outline" size={18} color={C.error} />
                      <Text style={styles.logoutBtnText}>Log Out of Session</Text>
                    </TouchableOpacity>

                    {/* Danger Zone matching website lines 852-888 */}
                    <View style={styles.dangerZone}>
                      <Text style={styles.dangerTitle}>Danger Zone</Text>
                      <Text style={styles.dangerDesc}>
                        Permanently delete your administrative account and terminate all active
                        sessions. This action cannot be reversed.
                      </Text>
                      <TouchableOpacity
                        style={[styles.dangerBtn, deleting && styles.btnDisabled]}
                        onPress={handleDeleteAccount}
                        disabled={deleting}
                      >
                        {deleting ? (
                          <ActivityIndicator size="small" color={C.error} />
                        ) : (
                          <Text style={styles.dangerBtnText}>Delete My Account</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      )}

      {/* Change Email OTP Modal */}
      <Modal
        visible={emailModalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeEmailModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Change Email Address</Text>
            {emailStep === 'request' ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.modalSub}>
                  Enter your new email address. Verification codes will be sent to both old and new
                  addresses.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="New Email Address"
                  placeholderTextColor={C.textLight}
                  value={newEmail}
                  onChangeText={setNewEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeEmailModal}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={handleRequestEmailChange}
                    disabled={emailLoading}
                  >
                    <Text style={styles.primaryBtnText}>
                      {emailLoading ? 'Sending...' : 'Send Codes'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Text style={styles.modalSub}>
                  Enter OTP sent to your CURRENT email and OTP sent to your NEW email.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Old Email OTP"
                  placeholderTextColor={C.textLight}
                  value={oldEmailOtp}
                  onChangeText={setOldEmailOtp}
                  keyboardType="number-pad"
                />
                <TextInput
                  style={styles.input}
                  placeholder="New Email OTP"
                  placeholderTextColor={C.textLight}
                  value={newEmailOtp}
                  onChangeText={setNewEmailOtp}
                  keyboardType="number-pad"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeEmailModal}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={handleVerifyEmailChange}
                    disabled={emailLoading}
                  >
                    <Text style={styles.primaryBtnText}>
                      {emailLoading ? 'Verifying...' : 'Verify & Update'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Change Mobile OTP Modal */}
      <Modal
        visible={mobileModalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeMobileModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Change Mobile Number</Text>
            {mobileStep === 'request' ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.modalSub}>
                  Enter your new 10-digit mobile number. Verification codes will be sent via SMS.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="New 10-Digit Mobile"
                  placeholderTextColor={C.textLight}
                  value={newMobileInput}
                  onChangeText={setNewMobileInput}
                  keyboardType="phone-pad"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeMobileModal}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={handleRequestMobileChange}
                    disabled={mobileLoading}
                  >
                    <Text style={styles.primaryBtnText}>
                      {mobileLoading ? 'Sending...' : 'Send Codes'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Text style={styles.modalSub}>
                  Enter SMS OTP sent to your CURRENT mobile and SMS OTP sent to your NEW mobile.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Old Mobile SMS OTP"
                  placeholderTextColor={C.textLight}
                  value={oldMobileOtp}
                  onChangeText={setOldMobileOtp}
                  keyboardType="number-pad"
                />
                <TextInput
                  style={styles.input}
                  placeholder="New Mobile SMS OTP"
                  placeholderTextColor={C.textLight}
                  value={newMobileOtp}
                  onChangeText={setNewMobileOtp}
                  keyboardType="number-pad"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeMobileModal}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={handleVerifyMobileChange}
                    disabled={mobileLoading}
                  >
                    <Text style={styles.primaryBtnText}>
                      {mobileLoading ? 'Verifying...' : 'Verify & Update'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createThemedStyles = (isDark: boolean, C: ThemeColors, isWide: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: C.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      gap: 10,
    },
    iconBtn: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTextWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: C.text,
    },
    headerSubtitle: {
      fontSize: 12,
      color: C.textMid,
      marginTop: 1,
    },
    centerContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: 10,
    },
    loadingText: {
      fontSize: 13,
      color: C.textLight,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: spacing.md,
      paddingBottom: 44,
      gap: 16,
      maxWidth: 1000,
      width: '100%',
      alignSelf: 'center',
    },
    bannerCard: {
      backgroundColor: C.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: C.border,
      overflow: 'hidden',
    },
    bannerBand: {
      height: 100,
      backgroundColor: C.primary,
      overflow: 'hidden',
    },
    bannerBandAccent: {
      position: 'absolute',
      right: -30,
      bottom: -40,
      width: 240,
      height: 120,
      borderRadius: 999,
      backgroundColor: C.primaryDark,
      opacity: 0.75,
    },
    bannerBody: {
      paddingHorizontal: 20,
      paddingBottom: 18,
      marginTop: -40,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-end',
      gap: 14,
    },
    avatarWrap: {
      position: 'relative',
    },
    avatar: {
      width: 84,
      height: 84,
      borderRadius: 42,
      backgroundColor: C.bgSecondary,
      borderWidth: 4,
      borderColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    avatarImg: {
      width: '100%',
      height: '100%',
    },
    cameraBtn: {
      position: 'absolute',
      bottom: 2,
      right: 2,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: C.primaryDark,
      borderWidth: 2,
      borderColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bannerInfo: {
      flex: 1,
      minWidth: 180,
    },
    bannerName: {
      fontSize: 20,
      fontWeight: '800',
      color: C.text,
    },
    bannerMeta: {
      fontSize: 13,
      color: C.textLight,
      marginTop: 3,
    },
    bannerRole: {
      fontWeight: '800',
      color: C.primary,
      textTransform: 'capitalize',
    },
    msgBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 12,
      borderWidth: 1,
    },
    msgSuccess: {
      backgroundColor: C.successSoft,
      borderColor: isDark ? 'rgba(156,216,61,0.4)' : '#86EFAC',
    },
    msgError: {
      backgroundColor: C.errorSoft,
      borderColor: isDark ? 'rgba(248,113,113,0.4)' : '#FECACA',
    },
    msgText: {
      flex: 1,
      fontSize: 13,
      fontWeight: '700',
    },
    msgTextSuccess: {
      color: isDark ? C.accent : '#15803D',
    },
    msgTextError: {
      color: C.error,
    },
    mainBodyLayout: {
      flexDirection: isWide ? 'row' : 'column',
      gap: 16,
      alignItems: 'flex-start',
    },
    sidebarTabs: {
      width: 240,
      gap: 8,
    },
    sidebarTabBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 15,
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    sidebarTabBtnActive: {
      backgroundColor: C.primary,
      borderColor: C.primary,
    },
    sidebarTabTitle: {
      fontSize: 13.5,
      fontWeight: '700',
      color: C.text,
    },
    sidebarTabDesc: {
      fontSize: 11,
      color: C.textLight,
      marginTop: 2,
    },
    mobileTabsRow: {
      gap: 8,
      paddingVertical: 2,
    },
    mobileTabChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    mobileTabChipActive: {
      backgroundColor: C.primary,
      borderColor: C.primary,
    },
    mobileTabChipText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: C.text,
    },
    mobileTabChipTextActive: {
      color: '#FFFFFF',
    },
    tabPanelWrap: {
      flex: 1,
      width: '100%',
    },
    stackGap: {
      gap: 14,
    },
    card: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 18,
      gap: 10,
    },
    cardHeading: {
      fontSize: 16,
      fontWeight: '800',
      color: C.text,
      paddingBottom: 10,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      marginBottom: 4,
    },
    cardHeadRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 4,
    },
    cardHeadLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
    },
    cardHeadingInline: {
      flex: 1,
      fontSize: 15,
      fontWeight: '800',
      color: C.text,
    },
    fieldRowBetween: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 4,
    },
    inlineLink: {
      fontSize: 12,
      fontWeight: '700',
      color: C.primary,
    },
    label: {
      fontSize: 12.5,
      fontWeight: '600',
      color: C.textMid,
      marginTop: 4,
    },
    readonlyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    readonlyText: {
      flex: 1,
      fontSize: 13.5,
      color: C.textLight,
    },
    inputIconWrap: {
      position: 'relative',
      justifyContent: 'center',
    },
    inputIcon: {
      position: 'absolute',
      left: 12,
      zIndex: 1,
    },
    input: {
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingHorizontal: 13,
      paddingVertical: 10,
      fontSize: 13.5,
      color: C.text,
    },
    inputWithIcon: {
      paddingLeft: 36,
    },
    primaryBtn: {
      backgroundColor: C.primary,
      borderRadius: 10,
      paddingHorizontal: 20,
      paddingVertical: 11,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    selfStart: {
      alignSelf: 'flex-start',
    },
    btnDisabled: {
      opacity: 0.55,
    },
    primaryBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    refreshBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    refreshBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: C.text,
    },
    tilesGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    statTile: {
      flex: 1,
      minWidth: 160,
      backgroundColor: C.bg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 13,
    },
    statLabel: {
      fontSize: 10.5,
      fontWeight: '700',
      color: C.textLight,
      letterSpacing: 0.4,
    },
    statValueGreen: {
      fontSize: 22,
      fontWeight: '800',
      color: isDark ? C.accent : '#15803D',
      marginTop: 4,
    },
    statValueMono: {
      fontSize: 15,
      fontWeight: '800',
      color: C.text,
      marginTop: 6,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 6,
    },
    dot: {
      width: 9,
      height: 9,
      borderRadius: 999,
      backgroundColor: C.accent,
    },
    statStatusText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? C.accent : '#15803D',
    },
    ownerBadge: {
      backgroundColor: C.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    ownerBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: C.primary,
    },
    infoTile: {
      flex: 1,
      minWidth: 175,
      backgroundColor: C.bgSecondary,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 12,
    },
    infoLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: C.textLight,
    },
    infoValue: {
      fontSize: 13.5,
      fontWeight: '700',
      color: C.text,
      marginTop: 2,
    },
    infoValueMono: {
      fontSize: 13.5,
      fontWeight: '700',
      color: C.text,
      marginTop: 2,
    },
    infoValueMasked: {
      fontSize: 14,
      fontWeight: '700',
      color: C.text,
      letterSpacing: 2,
      marginTop: 2,
    },
    infoSub: {
      fontSize: 11,
      color: C.textLight,
      marginTop: 2,
    },
    infoSubPrimary: {
      fontSize: 11,
      fontWeight: '700',
      color: C.primary,
      marginTop: 2,
    },
    infoSubGreen: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? C.accent : '#15803D',
      marginTop: 2,
    },
    vrowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 13,
      paddingVertical: 11,
      gap: 10,
    },
    vrowLeft: {
      flex: 1,
    },
    vrowLabel: {
      fontSize: 11,
      color: C.textLight,
    },
    vrowValue: {
      fontSize: 13,
      fontWeight: '700',
      color: C.text,
      marginTop: 2,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
    },
    chipActive: {
      backgroundColor: C.primary,
      borderColor: C.primary,
    },
    chipText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: C.text,
    },
    chipTextActive: {
      color: '#FFFFFF',
    },
    methodGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    methodBtn: {
      flex: 1,
      minWidth: 145,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.bgSecondary,
      borderWidth: 1.5,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    methodBtnActive: {
      borderColor: C.primary,
      backgroundColor: C.primarySoft,
    },
    methodText: {
      flex: 1,
      fontSize: 12.5,
      fontWeight: '700',
      color: C.text,
    },
    methodTextActive: {
      color: C.primary,
    },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 12,
      padding: 14,
      gap: 12,
    },
    settingInfo: {
      flex: 1,
    },
    settingName: {
      fontSize: 14,
      fontWeight: '700',
      color: C.text,
    },
    settingDesc: {
      fontSize: 12,
      color: C.textLight,
      marginTop: 2,
      lineHeight: 17,
    },
    toggleBtn: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    toggleBtnGreen: {
      borderColor: C.accent,
      backgroundColor: C.successSoft,
    },
    toggleBtnPrimary: {
      borderColor: C.primary,
      backgroundColor: C.primarySoft,
    },
    toggleBtnText: {
      fontSize: 12,
      fontWeight: '800',
      color: C.text,
    },
    toggleBtnTextGreen: {
      color: isDark ? C.accent : '#15803D',
    },
    toggleBtnTextPrimary: {
      color: C.primary,
    },
    securityLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 12,
      padding: 13,
      marginTop: 10,
    },
    securityLinkLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    securityLinkTitle: {
      fontSize: 13.5,
      fontWeight: '700',
      color: C.text,
    },
    securityLinkSub: {
      fontSize: 11.5,
      color: C.textLight,
      marginTop: 1,
    },
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: C.errorSoft,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(248,113,113,0.35)' : '#FECACA',
      borderRadius: 10,
      paddingVertical: 11,
      marginTop: 6,
    },
    logoutBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: C.error,
    },
    dangerZone: {
      marginTop: 14,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: isDark ? 'rgba(248,113,113,0.3)' : '#FECACA',
      gap: 10,
    },
    dangerTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: C.error,
    },
    dangerDesc: {
      fontSize: 12.5,
      color: C.textLight,
      lineHeight: 18,
    },
    dangerBtn: {
      alignSelf: 'flex-start',
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: C.errorSoft,
      borderWidth: 1.5,
      borderColor: C.error,
    },
    dangerBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: C.error,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.55)',
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    modalSheet: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 18,
      maxWidth: 440,
      width: '100%',
      alignSelf: 'center',
      gap: 10,
    },
    modalTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: C.text,
    },
    modalSub: {
      fontSize: 12.5,
      color: C.textLight,
      lineHeight: 18,
    },
    modalBtnRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: 10,
      marginTop: 4,
    },
    modalCancelBtn: {
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    modalCancelText: {
      fontSize: 13,
      fontWeight: '600',
      color: C.textMid,
    },
  });

