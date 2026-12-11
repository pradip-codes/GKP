import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Card, Button, StatusBadge, ErrorState } from '../../components';
import { Icon } from '../../components/Icon';
import SuperAdminProfileView from '../../components/SuperAdminProfileView';
import PartnerProfileView from '../../components/PartnerProfileView';
import {
  updateProfile,
  requestEmailChange,
  verifyEmailChange,
  requestMobileChange,
  verifyMobileChange,
} from '../../services/auth.service';
import { fetchPartnerProfile } from '../../services/partner.service';
import apiClient from '../../services/api';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function ProfileScreen() {
  const { userRole, isSuperAdmin, isPartner } = useAuth();
  if (isSuperAdmin || userRole === 'SUPER_ADMIN') {
    return <SuperAdminProfileView defaultTab="profile" />;
  }
  if (isPartner || userRole === 'PARTNER' || userRole === 'TEAM_MEMBER') {
    return <PartnerProfileView />;
  }
  return <StandardProfileScreen />;
}

function StandardProfileScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const { user, userRole, logout, reloadUser } = useAuth();
  const [partner, setPartner] = useState<any>(null);

  const isPartnerRole = userRole === 'PARTNER' || userRole === 'TEAM_MEMBER';
  const [bio, setBio] = useState<any>(null);
  const [bioLoading, setBioLoading] = useState(false);

  const loadBiometricStatus = async () => {
    if (isPartnerRole) return;
    setBioLoading(true);
    try {
      const res = await apiClient.get('/attendance/enrollment/status');
      setBio(res.data?.data || res.data || null);
    } catch {
      setBio({ status: 'UNKNOWN', is_enrolled: false, message: 'Biometric status unavailable' });
    } finally {
      setBioLoading(false);
    }
  };

  useEffect(() => {
    if (!isPartnerRole) {
      loadBiometricStatus();
    }
  }, [isPartnerRole]);

  useEffect(() => {
    if (!isPartnerRole) return;
    fetchPartnerProfile()
      .then((res: any) => {
        const data = res?.data || res;
        if (data && (data.id || data.partner_code)) setPartner(data);
      })
      .catch(() => {});
  }, [isPartnerRole]);

  const displayName = partner
    ? `${partner.first_name || ''} ${partner.last_name || ''}`.trim() || user?.full_name || user?.name || 'User Profile'
    : user?.full_name || user?.name || 'User Profile';
  const displayEmail = partner?.email || user?.email || 'N/A';
  const displayMobile = partner?.mobile || user?.mobile || 'N/A';
  const displayInitial = (displayName || 'U')[0].toUpperCase();

  // Profile Edit State
  const [fullName, setFullName] = useState(user?.full_name || user?.name || '');
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Email Change Modal State
  const [emailModalVisible, setEmailModalVisible] = useState(false);
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [newEmail, setNewEmail] = useState('');
  const [oldEmailOtp, setOldEmailOtp] = useState('');
  const [newEmailOtp, setNewEmailOtp] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);

  // Mobile Change Modal State
  const [mobileModalVisible, setMobileModalVisible] = useState(false);
  const [mobileStep, setMobileStep] = useState<'request' | 'verify'>('request');
  const [newMobile, setNewMobile] = useState('');
  const [oldMobileOtp, setOldMobileOtp] = useState('');
  const [newMobileOtp, setNewMobileOtp] = useState('');
  const [mobileLoading, setMobileLoading] = useState(false);

  // Update Full Name
  const handleSaveProfile = async () => {
    if (!fullName.trim()) {
      Alert.alert(i18n.t('app_app_profile.alert_validation_error','Validation Error'), i18n.t('app_app_profile.alertmsg_full_name_cannot_be_empty','Full Name cannot be empty.'));
      return;
    }

    setUpdating(true);
    setUpdateError(null);

    try {
      await updateProfile({ fullName: fullName.trim() });
      await reloadUser();
      Alert.alert(i18n.t('app_app_profile.alert_success','Success'), i18n.t('app_app_profile.alertmsg_profile_updated_successfully','Profile updated successfully.'));
    } catch (err: any) {
      let msg = 'Failed to update profile.';
      if (err.response?.status === 429) {
        msg = 'Too many requests. Please wait a moment and try again.';
      } else if (err.message) {
        msg = err.message;
      }
      setUpdateError(msg);
    } finally {
      setUpdating(false);
    }
  };

  // Handle Email Change Flow
  const handleRequestEmailChange = async () => {
    if (!newEmail.trim() || !newEmail.includes('@')) {
      Alert.alert(i18n.t('app_app_profile.alert_validation_error','Validation Error'), i18n.t('app_app_profile.alertmsg_please_enter_a_valid_email_add','Please enter a valid email address.'));
      return;
    }
    setEmailLoading(true);
    try {
      const res = await requestEmailChange(newEmail.trim());
      Alert.alert('Codes Sent', res.message || 'Verification codes sent to old and new email addresses.');
      setEmailStep('verify');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to request email change.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleVerifyEmailChange = async () => {
    if (!oldEmailOtp.trim() || !newEmailOtp.trim()) {
      Alert.alert(i18n.t('app_app_profile.alert_validation_error','Validation Error'), i18n.t('app_app_profile.alertmsg_please_enter_both_otp_codes','Please enter both OTP codes.'));
      return;
    }
    setEmailLoading(true);
    try {
      await verifyEmailChange(oldEmailOtp.trim(), newEmailOtp.trim());
      await reloadUser();
      Alert.alert(i18n.t('app_app_profile.alert_success','Success'), i18n.t('app_app_profile.alertmsg_email_address_updated_successf','Email address updated successfully.'));
      setEmailModalVisible(false);
      setEmailStep('request');
      setNewEmail('');
      setOldEmailOtp('');
      setNewEmailOtp('');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Invalid verification codes.');
    } finally {
      setEmailLoading(false);
    }
  };

  // Handle Mobile Change Flow
  const handleRequestMobileChange = async () => {
    if (!newMobile.trim() || newMobile.trim().length < 10) {
      Alert.alert(i18n.t('app_app_profile.alert_validation_error','Validation Error'), i18n.t('app_app_profile.alertmsg_please_enter_a_valid_10_digit','Please enter a valid 10-digit mobile number.'));
      return;
    }
    setMobileLoading(true);
    try {
      const res = await requestMobileChange(newMobile.trim());
      Alert.alert('Codes Sent', res.message || 'Verification codes sent to old and new mobile numbers.');
      setMobileStep('verify');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to request mobile change.');
    } finally {
      setMobileLoading(false);
    }
  };

  const handleVerifyMobileChange = async () => {
    if (!oldMobileOtp.trim() || !newMobileOtp.trim()) {
      Alert.alert(i18n.t('app_app_profile.alert_validation_error','Validation Error'), i18n.t('app_app_profile.alertmsg_please_enter_both_otp_codes','Please enter both OTP codes.'));
      return;
    }
    setMobileLoading(true);
    try {
      await verifyMobileChange(oldMobileOtp.trim(), newMobileOtp.trim());
      await reloadUser();
      Alert.alert(i18n.t('app_app_profile.alert_success','Success'), i18n.t('app_app_profile.alertmsg_mobile_number_updated_successf','Mobile number updated successfully.'));
      setMobileModalVisible(false);
      setMobileStep('request');
      setNewMobile('');
      setOldMobileOtp('');
      setNewMobileOtp('');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Invalid verification codes.');
    } finally {
      setMobileLoading(false);
    }
  };

  // Properly cancel an in-progress email/mobile change — resets step and clears entered values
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

  const handleLogout = () => {
    Alert.alert(i18n.t('app_app_profile.alert_sign_out','Sign Out'), i18n.t('app_app_profile.alertmsg_are_you_sure_you_want_to_sign','Are you sure you want to sign out?'), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Header Avatar Section */}
      <View style={styles.avatarSection}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{displayInitial}</Text>
        </View>
        <Text style={styles.name}>{displayName}</Text>
        {partner?.partner_code ? <Text style={styles.partnerCode}>{partner.partner_code}</Text> : null}
        <StatusBadge status={userRole || 'User'} />
      </View>

      {/* Editable Profile Information */}
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{i18n.t('profile.editable_profile_information','Editable Profile Information')} </Text>

        <Text style={styles.inputLabel}>{i18n.t('profile.full_name','Full Name')} </Text>
        <TextInput
          style={styles.textInput}
          value={fullName}
          onChangeText={setFullName}
          placeholder={i18n.t('profile.enter_full_name','Enter full name...')}
          placeholderTextColor={colors.textLight}
        />

        {updateError && <ErrorState message={updateError} onRetry={handleSaveProfile} />}

        <View style={styles.btnRow}>
          <Button
            title={updating ? 'Saving...' : 'Save Changes'}
            onPress={handleSaveProfile}
            loading={updating}
            disabled={updating}
          />
        </View>
      </Card>

      {/* Verified Contact Details (OTP Change Flow) */}
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{i18n.t('profile.contact_identifiers_otp_protected','Contact Identifiers (OTP Protected)')} </Text>

        <View style={styles.contactRow}>
          <View style={styles.contactInfo}>
            <Text style={styles.label}>{i18n.t('profile.email_address','Email Address')} </Text>
            <Text style={styles.val}>{displayEmail}</Text>
          </View>
          <TouchableOpacity style={styles.changeBtn} onPress={() => setEmailModalVisible(true)}>
            <Text style={styles.changeBtnText}>{i18n.t('profile.change_email','Change Email')} </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.contactRow}>
          <View style={styles.contactInfo}>
            <Text style={styles.label}>{i18n.t('profile.mobile_number','Mobile Number')} </Text>
            <Text style={styles.val}>{displayMobile}</Text>
          </View>
          <TouchableOpacity style={styles.changeBtn} onPress={() => setMobileModalVisible(true)}>
            <Text style={styles.changeBtnText}>{i18n.t('profile.change_mobile','Change Mobile')} </Text>
          </TouchableOpacity>
        </View>
      </Card>

      {/* Read-Only System Details */}
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{i18n.t('profile.system_authorization_scope_read_only','System Authorization & Scope (Read-Only)')} </Text>

        <View style={styles.row}>
          <Text style={styles.label}>{i18n.t('profile.role_level','Role / Level:')} </Text>
          <Text style={styles.valBold}>{userRole}</Text>
        </View>

        {(partner?.partner_code || user?.partner_code) ? (
          <View style={styles.row}>
            <Text style={styles.label}>{i18n.t('profile.partner_code','Partner Code:')} </Text>
            <Text style={styles.valBold}>{partner?.partner_code || user?.partner_code}</Text>
          </View>
        ) : null}

        {partner?.company_name ? (
          <View style={styles.row}>
            <Text style={styles.label}>{i18n.t('profile.company','Company:')} </Text>
            <Text style={styles.val}>{partner.company_name}</Text>
          </View>
        ) : null}

        {partner?.kyc_status ? (
          <View style={styles.row}>
            <Text style={styles.label}>{i18n.t('profile.kyc_status','KYC Status:')} </Text>
            <Text style={styles.valBold}>{String(partner.kyc_status).replace(/_/g, ' ')}</Text>
          </View>
        ) : null}

        {partner?.account_status || partner?.bank_name ? (
          <View style={styles.row}>
            <Text style={styles.label}>{i18n.t('profile.payout_account','Payout Account:')} </Text>
            <Text style={styles.val}>
              {partner.bank_name ? `${partner.bank_name} · ` : ''}{partner.account_number || partner.ifsc_code || ''}
            </Text>
          </View>
        ) : null}

        {user?.department ? (
          <View style={styles.row}>
            <Text style={styles.label}>{i18n.t('profile.department','Department:')} </Text>
            <Text style={styles.val}>{user.department}</Text>
          </View>
        ) : null}

        {user?.designation ? (
          <View style={styles.row}>
            <Text style={styles.label}>{i18n.t('profile.designation','Designation:')} </Text>
            <Text style={styles.val}>{user.designation}</Text>
          </View>
        ) : null}

        {((user as any)?.employee_code || (user as any)?.employee_id) ? (
          <View style={styles.row}>
            <Text style={styles.label}>Employee Code:</Text>
            <Text style={styles.valBold}>{(user as any)?.employee_code || (user as any)?.employee_id}</Text>
          </View>
        ) : null}

        <View style={styles.row}>
          <Text style={styles.label}>{i18n.t('profile.account_status','Account Status:')} </Text>
          <Text style={styles.val}>{partner?.account_status || user?.status || 'Active'}</Text>
        </View>

        {Array.isArray((user as any)?.assigned_banks || (user as any)?.permissions?.assigned_banks) &&
          ((user as any)?.assigned_banks || (user as any)?.permissions?.assigned_banks).length > 0 && (
          <View style={{ marginTop: spacing.sm }}>
            <Text style={styles.label}>Assigned Banks</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {((user as any)?.assigned_banks || (user as any)?.permissions?.assigned_banks).map((b: any, idx: number) => (
                <View key={idx} style={{ backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                    {b.name || b.bank_name || b.short_code || b.code}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </Card>

      {/* Biometric Verification Status (Web AdminProfile parity for staff/operators/HR) */}
      {!isPartnerRole && (
        <Card style={styles.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xs }}>
            <Text style={styles.sectionTitle}>Face Verification (Biometric)</Text>
            <TouchableOpacity style={styles.changeBtn} onPress={loadBiometricStatus} disabled={bioLoading}>
              <Text style={styles.changeBtnText}>{bioLoading ? 'Checking...' : 'Recheck'}</Text>
            </TouchableOpacity>
          </View>
          {(() => {
            const bioStatus = String(bio?.status || (bio?.is_enrolled ? 'ACTIVE' : 'NOT_ENROLLED')).toUpperCase();
            const bioVerified = Boolean(bio?.is_enrolled) || ['ACTIVE', 'ENROLLED', 'VERIFIED', 'COMPLETED'].includes(bioStatus);
            return (
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name={bioVerified ? 'checkmark-circle' : 'finger-print'} size={20} color={bioVerified ? '#10B981' : '#F59E0B'} />
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                    {bioVerified ? 'Face Verified' : 'Not Enrolled'}
                  </Text>
                  <View style={{ backgroundColor: bioVerified ? '#10B98122' : '#F59E0B22', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: bioVerified ? '#10B981' : '#F59E0B' }}>{bioStatus}</Text>
                  </View>
                </View>
                <Text style={{ fontSize: 12, color: colors.textMid, lineHeight: 17 }}>
                  {bio?.message || (bioVerified
                    ? 'Biometric reference enrolled for attendance verification.'
                    : 'Complete face enrollment to enable biometric attendance verification.')}
                </Text>
              </View>
            );
          })()}
        </Card>
      )}

      {/* Security Navigation Link */}
      <Card style={styles.card}>
        <TouchableOpacity style={styles.securityRow} onPress={() => router.push('/security')}>
          <View style={styles.securityInfo}>
            <Icon name="shield" size={18} color={colors.primary} />
            <View>
              <Text style={styles.securityTitle}>{i18n.t('profile.security_active_sessions','Security & Active Sessions')} </Text>
              <Text style={styles.securitySub}>{i18n.t('profile.change_password_view_active_devices_sessions','Change password, view active devices & sessions')} </Text>
            </View>
          </View>
          <Icon name="chevron-right" size={16} color={colors.textLight} />
        </TouchableOpacity>
      </Card>

      {/* Sign Out Action Button */}
      <Button title={i18n.t('profile.sign_out_of_session','Sign Out of Session')} onPress={handleLogout} variant="danger" style={{ marginTop: spacing.md, marginBottom: spacing.xl }} />

      {/* Change Email Modal */}
      <Modal visible={emailModalVisible} transparent animationType="fade" onRequestClose={closeEmailModal}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{i18n.t('profile.change_email_address','Change Email Address')} </Text>
            {emailStep === 'request' ? (
              <View>
                <Text style={styles.modalSub}>Enter your new email address. Verification codes will be sent to both old and new addresses.</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder={i18n.t('profile.new_email_address','New Email Address')}
                  placeholderTextColor={colors.textLight}
                  value={newEmail}
                  onChangeText={setNewEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeEmailModal}>
                    <Text style={styles.modalCancelText}>{i18n.t('profile.cancel','Cancel')} </Text>
                  </TouchableOpacity>
                  <Button title={emailLoading ? 'Sending...' : 'Send Codes'} onPress={handleRequestEmailChange} loading={emailLoading} />
                </View>
              </View>
            ) : (
              <View>
                <Text style={styles.modalSub}>{i18n.t('profile.enter_otp_sent_to_your_current_email_and_otp_sen','Enter OTP sent to your CURRENT email and OTP sent to your NEW email.')} </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder={i18n.t('profile.old_email_otp','Old Email OTP')}
                  placeholderTextColor={colors.textLight}
                  value={oldEmailOtp}
                  onChangeText={setOldEmailOtp}
                  keyboardType="number-pad"
                />
                <TextInput
                  style={styles.modalInput}
                  placeholder={i18n.t('profile.new_email_otp','New Email OTP')}
                  placeholderTextColor={colors.textLight}
                  value={newEmailOtp}
                  onChangeText={setNewEmailOtp}
                  keyboardType="number-pad"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeEmailModal}>
                    <Text style={styles.modalCancelText}>{i18n.t('profile.cancel','Cancel')} </Text>
                  </TouchableOpacity>
                  <Button title={emailLoading ? 'Verifying...' : 'Verify & Update'} onPress={handleVerifyEmailChange} loading={emailLoading} />
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Change Mobile Modal */}
      <Modal visible={mobileModalVisible} transparent animationType="fade" onRequestClose={closeMobileModal}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{i18n.t('profile.change_mobile_number','Change Mobile Number')} </Text>
            {mobileStep === 'request' ? (
              <View>
                <Text style={styles.modalSub}>{i18n.t('profile.enter_your_new_10_digit_mobile_number_verificati','Enter your new 10-digit mobile number. Verification codes will be sent via SMS.')} </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder={i18n.t('profile.new_10_digit_mobile','New 10-Digit Mobile')}
                  placeholderTextColor={colors.textLight}
                  value={newMobile}
                  onChangeText={setNewMobile}
                  keyboardType="phone-pad"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeMobileModal}>
                    <Text style={styles.modalCancelText}>{i18n.t('profile.cancel','Cancel')} </Text>
                  </TouchableOpacity>
                  <Button title={mobileLoading ? 'Sending...' : 'Send Codes'} onPress={handleRequestMobileChange} loading={mobileLoading} />
                </View>
              </View>
            ) : (
              <View>
                <Text style={styles.modalSub}>{i18n.t('profile.enter_sms_otp_sent_to_your_current_mobile_and_sm','Enter SMS OTP sent to your CURRENT mobile and SMS OTP sent to your NEW mobile.')} </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder={i18n.t('profile.old_mobile_sms_otp','Old Mobile SMS OTP')}
                  placeholderTextColor={colors.textLight}
                  value={oldMobileOtp}
                  onChangeText={setOldMobileOtp}
                  keyboardType="number-pad"
                />
                <TextInput
                  style={styles.modalInput}
                  placeholder={i18n.t('profile.new_mobile_sms_otp','New Mobile SMS OTP')}
                  placeholderTextColor={colors.textLight}
                  value={newMobileOtp}
                  onChangeText={setNewMobileOtp}
                  keyboardType="number-pad"
                />
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={closeMobileModal}>
                    <Text style={styles.modalCancelText}>{i18n.t('profile.cancel','Cancel')} </Text>
                  </TouchableOpacity>
                  <Button title={mobileLoading ? 'Verifying...' : 'Verify & Update'} onPress={handleVerifyMobileChange} loading={mobileLoading} />
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: spacing.md,
    paddingTop: spacing.lg,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  avatarText: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.extrabold,
    color: '#FFF',
  },
  name: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 4,
  },
  partnerCode: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.primary,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  card: {
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textLight,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  inputLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textMid,
    marginBottom: 4,
  },
  textInput: {
    height: 44,
    backgroundColor: colors.inputBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    fontSize: typography.sizes.sm,
    color: colors.text,
    marginBottom: spacing.sm,
  },
  btnRow: {
    marginTop: spacing.xs,
  },
  contactRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },
  contactInfo: {
    flex: 1,
  },
  label: {
    fontSize: 10,
    color: colors.textLight,
  },
  val: {
    fontSize: typography.sizes.xs,
    color: colors.text,
    fontWeight: typography.weights.semibold,
    marginTop: 2,
  },
  valBold: {
    fontSize: typography.sizes.xs,
    color: colors.primary,
    fontWeight: typography.weights.bold,
    marginTop: 2,
  },
  changeBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSecondary,
  },
  changeBtnText: {
    fontSize: 11,
    color: colors.primary,
    fontWeight: typography.weights.semibold,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },
  securityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  securityInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  securityTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  securitySub: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalContent: {
    width: '100%',
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
  },
  modalTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  modalSub: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: spacing.md,
    lineHeight: 18,
  },
  modalInput: {
    height: 44,
    backgroundColor: colors.inputBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    fontSize: typography.sizes.sm,
    color: colors.text,
    marginBottom: spacing.sm,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  modalCancelBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  modalCancelText: {
    fontSize: typography.sizes.sm,
    color: colors.textMid,
  },
});
