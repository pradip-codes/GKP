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
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import apiClient from '../services/api';
import { fetchPartnerProfile } from '../services/partner.service';
import { resolveMediaUrl } from '../services/messenger.service';
import {
  changePassword,
  requestEmailChange,
  verifyEmailChange,
  requestMobileChange,
  verifyMobileChange,
} from '../services/auth.service';

type TabId = 'personal' | 'professional' | 'bank' | 'security';

const TABS: { id: TabId; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'personal', label: 'Personal Details', icon: 'person-outline' },
  { id: 'professional', label: 'Business Details', icon: 'briefcase-outline' },
  { id: 'bank', label: 'Bank Details', icon: 'business-outline' },
  { id: 'security', label: 'Security & Access', icon: 'shield-checkmark-outline' },
];

export default function PartnerProfileView() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const { isDark } = useTheme();
  const C = isDark ? darkColors : lightThemeColors;
  const styles = useMemo(() => createThemedStyles(isDark, C, isWide), [isDark, C, isWide]);
  const { user, logout, reloadUser } = useAuth();

  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('personal');
  const [imgError, setImgError] = useState(false);

  // Edit Profile & Bank Modal
  const [isEditing, setIsEditing] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editForm, setEditForm] = useState({
    first_name: '',
    last_name: '',
    company_name: '',
    company_type: '',
    gst_number: '',
    current_address: '',
    pincode: '',
    account_holder_name: '',
    bank_name: '',
    account_number: '',
    ifsc_code: '',
    upi_id: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Change Password Form
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [changingPass, setChangingPass] = useState(false);

  // OTP Protected Email / Mobile Change
  const [emailModalVisible, setEmailModalVisible] = useState(false);
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [newEmail, setNewEmail] = useState('');
  const [oldEmailOtp, setOldEmailOtp] = useState('');
  const [newEmailOtp, setNewEmailOtp] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);

  const [mobileModalVisible, setMobileModalVisible] = useState(false);
  const [mobileStep, setMobileStep] = useState<'request' | 'verify'>('request');
  const [newMobile, setNewMobile] = useState('');
  const [oldMobileOtp, setOldMobileOtp] = useState('');
  const [newMobileOtp, setNewMobileOtp] = useState('');
  const [mobileLoading, setMobileLoading] = useState(false);

  const loadProfile = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const res: any = await fetchPartnerProfile();
      const data = res?.data || res;
      if (data) {
        setProfile(data);
        setImgError(false);
        setEditForm({
          first_name: data.first_name || '',
          last_name: data.last_name || '',
          company_name: data.company_name || '',
          company_type: data.company_type || '',
          gst_number: data.gst_number || '',
          current_address: data.current_address || '',
          pincode: data.pincode || '',
          account_holder_name: data.account_holder_name || '',
          bank_name: data.bank_name || '',
          account_number: data.account_number || '',
          ifsc_code: data.ifsc_code || '',
          upi_id: data.upi_id || '',
        });
      }
    } catch {
      // Fallback handled cleanly
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const validateField = (name: string, val: string) => {
    let err = '';
    if (name === 'pincode' && val && !/^[1-9][0-9]{5}$/.test(val)) {
      err = 'Invalid pincode (should be 6 digits)';
    } else if (
      name === 'gst_number' &&
      val &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val)
    ) {
      err = 'Invalid GST format (e.g. 22AAAAA0000A1Z5)';
    } else if (name === 'ifsc_code' && val && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(val)) {
      err = 'Invalid IFSC code (e.g. HDFC0001234)';
    } else if (name === 'upi_id' && val && !/^[\w.-]+@[\w.-]+$/.test(val)) {
      err = 'Invalid UPI ID (e.g. username@upi)';
    }
    setErrors((prev) => ({ ...prev, [name]: err }));
  };

  const handleInputChange = (name: keyof typeof editForm, val: string) => {
    setEditForm((prev) => ({ ...prev, [name]: val }));
    validateField(name, val);
  };

  const hasErrors = Object.values(errors).some((e) => e !== '');

  const handleSaveProfileEdit = async () => {
    if (hasErrors) {
      Alert.alert('Validation Error', 'Please correct all validation errors before saving.');
      return;
    }
    if (!profile?.id) return;
    setEditLoading(true);
    try {
      await apiClient.put(`/Partners/${profile.id}/profile`, editForm);
      await loadProfile();
      await reloadUser();
      setIsEditing(false);
      Alert.alert('Success', 'Profile and bank details updated successfully!');
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to update profile');
    } finally {
      setEditLoading(false);
    }
  };

  const handlePickPhoto = async (endpoint: '/partner/profile/photo' | '/partner/profile/logo', field: 'photo' | 'logo') => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Allow photo library access to upload an image.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const fd = new FormData();
        fd.append(field, {
          uri: asset.uri,
          name: field === 'photo' ? 'partner_profile.png' : 'company_logo.png',
          type: asset.mimeType || 'image/png',
        } as any);
        await apiClient.post(endpoint, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        await loadProfile();
        await reloadUser();
        Alert.alert(
          'Success',
          field === 'photo' ? 'Profile photo updated!' : 'Company logo updated!'
        );
      }
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.response?.data?.message || 'Failed to upload image');
    }
  };

  const handlePasswordUpdate = async () => {
    if (!oldPassword || !newPassword || !confirmPassword) {
      Alert.alert('Validation Error', 'Fill in all password fields.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Validation Error', 'New passwords do not match.');
      return;
    }
    setChangingPass(true);
    try {
      await changePassword({ oldPassword, newPassword });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('Success', 'Password updated successfully!');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Unable to update password.');
    } finally {
      setChangingPass(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/login' as any);
        },
      },
    ]);
  };

  // Email & Mobile OTP Helpers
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
    setNewMobile('');
    setOldMobileOtp('');
    setNewMobileOtp('');
  };

  const handleRequestEmailChange = async () => {
    if (!newEmail.trim() || !newEmail.includes('@')) {
      Alert.alert('Validation Error', 'Enter a valid email address.');
      return;
    }
    setEmailLoading(true);
    try {
      const res = await requestEmailChange(newEmail.trim());
      Alert.alert('Codes Sent', res.message || 'Verification codes sent.');
      setEmailStep('verify');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to request email change.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleVerifyEmailChange = async () => {
    if (!oldEmailOtp.trim() || !newEmailOtp.trim()) {
      Alert.alert('Validation Error', 'Enter both OTP codes.');
      return;
    }
    setEmailLoading(true);
    try {
      await verifyEmailChange(oldEmailOtp.trim(), newEmailOtp.trim());
      await reloadUser();
      await loadProfile();
      closeEmailModal();
      Alert.alert('Success', 'Email updated successfully.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Invalid verification codes.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleRequestMobileChange = async () => {
    if (!newMobile.trim() || newMobile.trim().length < 10) {
      Alert.alert('Validation Error', 'Enter a valid 10-digit mobile number.');
      return;
    }
    setMobileLoading(true);
    try {
      const res = await requestMobileChange(newMobile.trim());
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
      Alert.alert('Validation Error', 'Enter both OTP codes.');
      return;
    }
    setMobileLoading(true);
    try {
      await verifyMobileChange(oldMobileOtp.trim(), newMobileOtp.trim());
      await reloadUser();
      await loadProfile();
      closeMobileModal();
      Alert.alert('Success', 'Mobile number updated successfully.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Invalid verification codes.');
    } finally {
      setMobileLoading(false);
    }
  };

  const p = profile || {};
  const fullName =
    `${p.first_name || ''} ${p.last_name || ''}`.trim() ||
    user?.full_name ||
    user?.name ||
    'Partner';
  const partnerCode = p.partner_code || p.Partner_code || user?.partner_code || 'GKP';
  const kycStatus = String(p.kyc_status || user?.kyc_status || 'pending').toLowerCase();
  const isKycApproved = kycStatus === 'approved';
  const isBankVerified = p.bank_verified === true;
  const avatarUri =
    (p.profile_photo_url || user?.profile_photo_url)
      ? resolveMediaUrl(p.profile_photo_url || user?.profile_photo_url)
      : null;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={C.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Partner Profile Hub</Text>
          <Text style={styles.headerSubtitle}>Personal, business, bank &amp; security</Text>
        </View>
        <TouchableOpacity onPress={() => setIsEditing(true)} style={styles.editTopBtn}>
          <Ionicons name="create-outline" size={16} color={C.primary} />
          <Text style={styles.editTopBtnText}>Edit</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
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
              onRefresh={() => loadProfile(true)}
              colors={[C.primary]}
              tintColor={C.primary}
            />
          }
        >
          {/* Banner Header Card */}
          <View style={styles.bannerCard}>
            <View style={styles.bannerBand}>
              <View style={styles.bannerAccent} />
            </View>
            <View style={styles.bannerBody}>
              <TouchableOpacity
                style={styles.avatarWrap}
                onPress={() => handlePickPhoto('/partner/profile/photo', 'photo')}
              >
                <View style={styles.avatar}>
                  {avatarUri && !imgError ? (
                    <Image
                      source={{ uri: avatarUri }}
                      style={styles.avatarImg}
                      onError={() => setImgError(true)}
                    />
                  ) : (
                    <Ionicons name="person" size={44} color={C.primary} />
                  )}
                </View>
                <View style={styles.cameraBadge}>
                  <Ionicons name="camera" size={14} color="#FFFFFF" />
                </View>
              </TouchableOpacity>

              <View style={styles.bannerIdentity}>
                <Text style={styles.bannerName}>{fullName}</Text>
                <View style={styles.badgeRow}>
                  <View style={styles.codeBadge}>
                    <Text style={styles.codeBadgeText}>{partnerCode}</Text>
                  </View>
                  <View
                    style={[
                      styles.kycPill,
                      {
                        backgroundColor: isKycApproved
                          ? C.successSoft
                          : kycStatus === 'rejected'
                          ? C.errorSoft
                          : C.warningSoft,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.kycPillText,
                        {
                          color: isKycApproved
                            ? isDark
                              ? C.accent
                              : '#15803D'
                            : kycStatus === 'rejected'
                            ? C.error
                            : C.warning,
                        },
                      ]}
                    >
                      KYC: {kycStatus}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Tabs + Content */}
          <View style={styles.mainLayout}>
            <ScrollView
              horizontal={!isWide}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={isWide ? styles.sidebarTabs : styles.mobileTabsRow}
            >
              {TABS.map((t) => {
                const active = activeTab === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.tabBtn, active && styles.tabBtnActive]}
                    onPress={() => setActiveTab(t.id)}
                  >
                    <Ionicons
                      name={t.icon}
                      size={17}
                      color={active ? '#FFFFFF' : C.textMid}
                    />
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={{ flex: 1, width: '100%' }}>
              {/* TAB 1: PERSONAL DETAILS */}
              {activeTab === 'personal' && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Personal Information</Text>

                  <View style={styles.fieldRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>EMAIL ADDRESS</Text>
                      <Text style={styles.fieldValue}>{p.email || user?.email || '—'}</Text>
                    </View>
                    <TouchableOpacity onPress={() => setEmailModalVisible(true)}>
                      <Text style={styles.linkText}>Change</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.fieldRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>MOBILE NUMBER</Text>
                      <Text style={styles.fieldValue}>{p.mobile || user?.mobile || '—'}</Text>
                    </View>
                    <TouchableOpacity onPress={() => setMobileModalVisible(true)}>
                      <Text style={styles.linkText}>Change</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.fieldRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>RESIDENTIAL ADDRESS</Text>
                      <Text style={styles.fieldValue}>{p.current_address || '—'}</Text>
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>PINCODE</Text>
                      <Text style={styles.fieldValue}>{p.pincode || '—'}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>KYC STATUS</Text>
                      <Text
                        style={[
                          styles.fieldValue,
                          {
                            textTransform: 'capitalize',
                            color: isKycApproved
                              ? isDark
                                ? C.accent
                                : '#15803D'
                              : C.warning,
                          },
                        ]}
                      >
                        {kycStatus}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* TAB 2: BUSINESS DETAILS */}
              {activeTab === 'professional' && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Business Details</Text>

                  <TouchableOpacity
                    style={styles.logoBox}
                    onPress={() => handlePickPhoto('/partner/profile/logo', 'logo')}
                  >
                    {p.company_logo_url ? (
                      <Image
                        source={{ uri: resolveMediaUrl(p.company_logo_url) || p.company_logo_url }}
                        style={styles.logoImg}
                        resizeMode="contain"
                      />
                    ) : (
                      <View style={{ alignItems: 'center', gap: 4 }}>
                        <Ionicons name="business-outline" size={26} color={C.textLight} />
                        <Text style={styles.logoHint}>Tap to Upload Company Logo</Text>
                      </View>
                    )}
                  </TouchableOpacity>

                  <View style={styles.fieldRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>COMPANY / AGENCY NAME</Text>
                      <Text style={styles.fieldValue}>
                        {p.company_name || 'Individual Freelancer'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>ENTITY TYPE</Text>
                      <Text style={styles.fieldValue}>
                        {p.company_type || 'Sole Proprietor'}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>GST NUMBER</Text>
                      <Text style={styles.fieldValue}>
                        {p.gst_number || 'Not Registered'}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* TAB 3: BANK DETAILS */}
              {activeTab === 'bank' && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Bank Account for Payouts</Text>
                  <View style={styles.bankPanel}>
                    <View style={styles.bankTopRow}>
                      <View style={styles.bankIconCircle}>
                        <Ionicons name="business" size={22} color={C.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bankName}>{p.bank_name || 'No Bank Linked'}</Text>
                        <Text style={styles.bankSub}>Payout Account</Text>
                      </View>
                      {p.bank_verified !== undefined && (
                        <View
                          style={[
                            styles.kycPill,
                            { backgroundColor: isBankVerified ? C.successSoft : C.warningSoft },
                          ]}
                        >
                          <Text
                            style={[
                              styles.kycPillText,
                              {
                                color: isBankVerified
                                  ? isDark
                                    ? C.accent
                                    : '#15803D'
                                  : C.warning,
                              },
                            ]}
                          >
                            {isBankVerified ? 'Verified' : 'Pending Verification'}
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.bankDivider} />

                    <View style={styles.twoCol}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>ACCOUNT NUMBER</Text>
                        <Text style={styles.fieldValue}>{p.account_number || '—'}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>IFSC CODE</Text>
                        <Text style={styles.fieldValue}>{p.ifsc_code || '—'}</Text>
                      </View>
                    </View>

                    <View>
                      <Text style={styles.fieldLabel}>ACCOUNT HOLDER NAME</Text>
                      <Text style={styles.fieldValue}>{p.account_holder_name || fullName}</Text>
                    </View>

                    {p.upi_id ? (
                      <View>
                        <Text style={styles.fieldLabel}>UPI ID</Text>
                        <Text style={styles.fieldValue}>{p.upi_id}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              )}

              {/* TAB 4: SECURITY & ACCESS */}
              {activeTab === 'security' && (
                <View style={styles.card}>
                  <View style={styles.cardHeadBetween}>
                    <Text style={styles.cardTitle}>Security Settings</Text>
                    <TouchableOpacity onPress={() => setShowPass((s) => !s)}>
                      <Text style={styles.linkText}>{showPass ? 'Hide' : 'Show'}</Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.inputLabel}>Current Password</Text>
                  <TextInput
                    style={styles.input}
                    value={oldPassword}
                    onChangeText={setOldPassword}
                    secureTextEntry={!showPass}
                    placeholder="Enter current password"
                    placeholderTextColor={C.textLight}
                  />

                  <Text style={styles.inputLabel}>New Password</Text>
                  <TextInput
                    style={styles.input}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry={!showPass}
                    placeholder="Enter new password"
                    placeholderTextColor={C.textLight}
                  />

                  <Text style={styles.inputLabel}>Confirm New Password</Text>
                  <TextInput
                    style={styles.input}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showPass}
                    placeholder="Re-enter new password"
                    placeholderTextColor={C.textLight}
                  />

                  <TouchableOpacity
                    style={[styles.primaryBtn, changingPass && { opacity: 0.6 }]}
                    onPress={handlePasswordUpdate}
                    disabled={changingPass}
                  >
                    <Text style={styles.primaryBtnText}>
                      {changingPass ? 'Updating...' : 'Update Password'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.navRowBtn}
                    onPress={() => router.push('/(app)/security' as any)}
                  >
                    <Ionicons name="phone-portrait-outline" size={18} color={C.primary} />
                    <Text style={styles.navRowText}>Active Devices &amp; Sessions</Text>
                    <Ionicons name="chevron-forward" size={16} color={C.textLight} />
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
                    <Ionicons name="log-out-outline" size={18} color={C.error} />
                    <Text style={styles.logoutBtnText}>Sign Out of Session</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      )}

      {/* Edit Account & Bank Details Modal */}
      <Modal
        visible={isEditing}
        transparent
        animationType="slide"
        onRequestClose={() => setIsEditing(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Edit Account &amp; Bank Details</Text>
                <Text style={styles.modalSub}>
                  {isKycApproved
                    ? 'Name, company & GST locked via approved KYC'
                    : 'Update personal, business & payout details'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsEditing(false)}>
                <Ionicons name="close" size={22} color={C.textMid} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              <View style={{ gap: 10, paddingBottom: 16 }}>
                <Text style={styles.inputLabel}>First Name</Text>
                <TextInput
                  style={[styles.input, isKycApproved && styles.inputDisabled]}
                  value={editForm.first_name}
                  editable={!isKycApproved}
                  onChangeText={(v) => handleInputChange('first_name', v)}
                />

                <Text style={styles.inputLabel}>Last Name</Text>
                <TextInput
                  style={[styles.input, isKycApproved && styles.inputDisabled]}
                  value={editForm.last_name}
                  editable={!isKycApproved}
                  onChangeText={(v) => handleInputChange('last_name', v)}
                />

                <Text style={styles.inputLabel}>Company / Agency Name</Text>
                <TextInput
                  style={[styles.input, isKycApproved && styles.inputDisabled]}
                  value={editForm.company_name}
                  editable={!isKycApproved}
                  onChangeText={(v) => handleInputChange('company_name', v)}
                />

                <Text style={styles.inputLabel}>GST Number</Text>
                <TextInput
                  style={[styles.input, isKycApproved && styles.inputDisabled]}
                  value={editForm.gst_number}
                  editable={!isKycApproved}
                  autoCapitalize="characters"
                  onChangeText={(v) => handleInputChange('gst_number', v.toUpperCase())}
                />
                {errors.gst_number ? <Text style={styles.errTxt}>{errors.gst_number}</Text> : null}

                <Text style={styles.inputLabel}>Residential Address</Text>
                <TextInput
                  style={styles.input}
                  value={editForm.current_address}
                  onChangeText={(v) => handleInputChange('current_address', v)}
                />

                <Text style={styles.inputLabel}>Pincode</Text>
                <TextInput
                  style={styles.input}
                  value={editForm.pincode}
                  keyboardType="numeric"
                  onChangeText={(v) => handleInputChange('pincode', v)}
                />
                {errors.pincode ? <Text style={styles.errTxt}>{errors.pincode}</Text> : null}

                <Text style={styles.inputLabel}>Account Holder Name</Text>
                <TextInput
                  style={[styles.input, isBankVerified && styles.inputDisabled]}
                  value={editForm.account_holder_name}
                  editable={!isBankVerified}
                  onChangeText={(v) => handleInputChange('account_holder_name', v)}
                />

                <Text style={styles.inputLabel}>Bank Name</Text>
                <TextInput
                  style={[styles.input, isBankVerified && styles.inputDisabled]}
                  value={editForm.bank_name}
                  editable={!isBankVerified}
                  onChangeText={(v) => handleInputChange('bank_name', v)}
                />

                <Text style={styles.inputLabel}>IFSC Code</Text>
                <TextInput
                  style={[styles.input, isBankVerified && styles.inputDisabled]}
                  value={editForm.ifsc_code}
                  editable={!isBankVerified}
                  autoCapitalize="characters"
                  onChangeText={(v) => handleInputChange('ifsc_code', v.toUpperCase())}
                />
                {errors.ifsc_code ? <Text style={styles.errTxt}>{errors.ifsc_code}</Text> : null}

                <Text style={styles.inputLabel}>Account Number</Text>
                <TextInput
                  style={[styles.input, isBankVerified && styles.inputDisabled]}
                  value={editForm.account_number}
                  editable={!isBankVerified}
                  keyboardType="numeric"
                  onChangeText={(v) => handleInputChange('account_number', v)}
                />

                <Text style={styles.inputLabel}>UPI ID (Optional)</Text>
                <TextInput
                  style={styles.input}
                  value={editForm.upi_id}
                  autoCapitalize="none"
                  onChangeText={(v) => handleInputChange('upi_id', v)}
                />
                {errors.upi_id ? <Text style={styles.errTxt}>{errors.upi_id}</Text> : null}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsEditing(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, marginTop: 0 }, (editLoading || hasErrors) && { opacity: 0.6 }]}
                onPress={handleSaveProfileEdit}
                disabled={editLoading || hasErrors}
              >
                <Text style={styles.primaryBtnText}>
                  {editLoading ? 'Saving...' : 'Save Profile & Bank'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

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
                  Verification codes will be sent to both your current and new email addresses.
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
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={closeEmailModal}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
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
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={closeEmailModal}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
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
                  Verification codes will be sent via SMS to your old and new numbers.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="New 10-Digit Mobile"
                  placeholderTextColor={C.textLight}
                  value={newMobile}
                  onChangeText={setNewMobile}
                  keyboardType="phone-pad"
                />
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={closeMobileModal}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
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
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={closeMobileModal}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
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
    container: { flex: 1, backgroundColor: C.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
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
    headerTitle: { fontSize: 17, fontWeight: '700', color: C.text },
    headerSubtitle: { fontSize: 12, color: C.textMid },
    editTopBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: C.primarySoft,
      borderWidth: 1,
      borderColor: C.primary,
    },
    editTopBtnText: { fontSize: 12.5, fontWeight: '700', color: C.primary },
    scroll: { flex: 1 },
    scrollContent: {
      padding: spacing.md,
      paddingBottom: 40,
      gap: 16,
      maxWidth: 960,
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
    bannerBand: { height: 104, backgroundColor: C.primary, overflow: 'hidden' },
    bannerAccent: {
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
      marginTop: -44,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-end',
      gap: 14,
    },
    avatarWrap: { position: 'relative' },
    avatar: {
      width: 88,
      height: 88,
      borderRadius: 44,
      backgroundColor: C.bgSecondary,
      borderWidth: 4,
      borderColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    avatarImg: { width: '100%', height: '100%' },
    cameraBadge: {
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
    bannerIdentity: { flex: 1, minWidth: 180, gap: 6 },
    bannerName: { fontSize: 20, fontWeight: '800', color: C.text },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    codeBadge: {
      backgroundColor: C.primarySoft,
      borderWidth: 1,
      borderColor: C.primary + '40',
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    codeBadgeText: { fontSize: 12, fontWeight: '800', color: C.primary },
    kycPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
    kycPillText: { fontSize: 11.5, fontWeight: '800', textTransform: 'capitalize' },
    mainLayout: { flexDirection: isWide ? 'row' : 'column', gap: 14 },
    sidebarTabs: { width: 220, gap: 6 },
    mobileTabsRow: { gap: 8, paddingVertical: 2 },
    tabBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    tabBtnActive: { backgroundColor: C.primary, borderColor: C.primary },
    tabText: { fontSize: 13, fontWeight: '700', color: C.textMid },
    tabTextActive: { color: '#FFFFFF' },
    card: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 18,
      gap: 12,
    },
    cardTitle: { fontSize: 16, fontWeight: '800', color: C.text },
    cardHeadBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    fieldRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: 10,
      borderBottomWidth: 1,
      borderBottomColor: C.borderLight,
    },
    fieldLabel: {
      fontSize: 10.5,
      fontWeight: '700',
      color: C.textLight,
      letterSpacing: 0.5,
      marginBottom: 3,
    },
    fieldValue: { fontSize: 14, fontWeight: '600', color: C.text },
    twoCol: { flexDirection: 'row', gap: 14 },
    linkText: { fontSize: 12.5, fontWeight: '700', color: C.primary },
    logoBox: {
      height: 96,
      borderRadius: 14,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: C.border,
      backgroundColor: C.bgSecondary,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 8,
    },
    logoImg: { width: '100%', height: '100%' },
    logoHint: { fontSize: 12, fontWeight: '700', color: C.textLight },
    bankPanel: {
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 14,
      padding: 14,
      gap: 12,
    },
    bankTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    bankIconCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bankName: { fontSize: 15, fontWeight: '700', color: C.text },
    bankSub: { fontSize: 12, color: C.textMid },
    bankDivider: { height: 1, backgroundColor: C.border },
    inputLabel: { fontSize: 12, fontWeight: '600', color: C.textMid },
    input: {
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13.5,
      color: C.text,
    },
    inputDisabled: { opacity: 0.6 },
    errTxt: { fontSize: 11, color: C.error, fontWeight: '700' },
    primaryBtn: {
      backgroundColor: C.primary,
      borderRadius: 10,
      paddingVertical: 12,
      paddingHorizontal: 18,
      alignItems: 'center',
      marginTop: 4,
    },
    primaryBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
    navRowBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 12,
      padding: 13,
      marginTop: 4,
    },
    navRowText: { flex: 1, fontSize: 13.5, fontWeight: '700', color: C.text },
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: C.errorSoft,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(248,113,113,0.35)' : '#FECACA',
      borderRadius: 10,
      paddingVertical: 12,
    },
    logoutBtnText: { fontSize: 13.5, fontWeight: '700', color: C.error },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.55)',
      justifyContent: 'center',
      paddingHorizontal: 18,
    },
    modalSheet: {
      backgroundColor: C.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: C.border,
      padding: 18,
      maxWidth: 520,
      width: '100%',
      alignSelf: 'center',
      gap: 12,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      paddingBottom: 10,
      gap: 10,
    },
    modalTitle: { fontSize: 16, fontWeight: '800', color: C.text },
    modalSub: { fontSize: 12, color: C.textMid, marginTop: 2 },
    modalActions: { flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 4 },
    cancelBtn: {
      paddingHorizontal: 16,
      paddingVertical: 11,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bgSecondary,
    },
    cancelBtnText: { fontSize: 13, fontWeight: '700', color: C.textMid },
  });
