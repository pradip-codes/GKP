import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import apiClient from '../../services/api';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function VerifyEmailScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const params = useLocalSearchParams<{ token?: string; email?: string }>();
  const [token, setToken] = useState(params.token || '');
  const [email, setEmail] = useState(params.email || '');
  const [loading, setLoading] = useState(false);
  const [verified, setVerified] = useState(false);

  const handleVerify = async () => {
    if (!token.trim()) {
      Alert.alert(i18n.t('app_auth_verify_email.alert_required','Required'), i18n.t('app_auth_verify_email.alertmsg_please_enter_the_verification','Please enter the verification code or token.'));
      return;
    }

    setLoading(true);
    try {
      const res = await apiClient.post('/auth/verify-email', {
        token: token.trim(),
        email: email.trim() || undefined,
      });

      if (res?.data?.success || res?.status === 200) {
        setVerified(true);
      } else {
        Alert.alert('Verification Failed', res?.data?.message || 'Invalid or expired code.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Verification failed. Please check the code.');
    } finally {
      setLoading(false);
    }
  };

  if (verified) {
    return (
      <ScrollView contentContainerStyle={styles.successContainer}>
        <View style={styles.card}>
          <View style={{ alignItems: 'center', marginBottom: spacing.md }}>
            <Icon name="check-circle" size={56} color="#10B981" />
          </View>
          <Text style={styles.successTitle}>{i18n.t('verify_email.email_verified','Email Verified!')} </Text>
          <Text style={styles.successSub}>
            Your email has been verified. You can now access all partner services.
          </Text>

          <Button
            title={i18n.t('verify_email.proceed_to_sign_in','Proceed to Sign In')}
            onPress={() => router.replace('/(auth)/login' as any)}
            style={{ marginTop: spacing.lg }}
          />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('verify_email.security_compliance','SECURITY & COMPLIANCE')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('verify_email.verify_email_address','Verify Email Address')} </Text>
        </View>
      </View>

      <Card style={styles.card}>
        <Text style={styles.cardTitle}>{i18n.t('verify_email.enter_verification_code','Enter Verification Code')} </Text>
        <Text style={styles.cardSubtitle}>
          Please enter the OTP or verification token sent to {email || 'your registered email'}.
        </Text>

        <Text style={styles.inputLabel}>{i18n.t('verify_email.verification_code_token','Verification Code / Token *')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('verify_email.enter_code','Enter code')}
          placeholderTextColor={colors.textLight}
          value={token}
          onChangeText={setToken}
        />

        <Button
          title={i18n.t('verify_email.verify_email','Verify Email')}
          onPress={handleVerify}
          loading={loading}
          style={{ marginTop: spacing.md }}
        />
      </Card>
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: spacing.md,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textMid,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  card: {
    padding: spacing.lg,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 12,
    color: colors.textMid,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  successContainer: {
    flexGrow: 1,
    padding: spacing.lg,
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  successTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.text,
    textAlign: 'center',
  },
  successSub: {
    fontSize: 13,
    color: colors.textMid,
    marginTop: 4,
    textAlign: 'center',
  },
});
