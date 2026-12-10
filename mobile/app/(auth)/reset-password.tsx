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
import { resetPassword } from '../../services/auth.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function ResetPasswordScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const params = useLocalSearchParams<{ token?: string }>();
  const [token, setToken] = useState(params.token || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    if (!token.trim()) {
      Alert.alert(i18n.t('app_auth_reset_password.alert_required','Required'), i18n.t('app_auth_reset_password.alertmsg_please_enter_your_reset_token','Please enter your reset token received in email.'));
      return;
    }
    if (!password || password.length < 6) {
      Alert.alert(i18n.t('app_auth_reset_password.alert_required','Required'), i18n.t('app_auth_reset_password.alertmsg_password_must_be_at_least_6_ch','Password must be at least 6 characters long.'));
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert(i18n.t('app_auth_reset_password.alert_mismatch','Mismatch'), i18n.t('app_auth_reset_password.alertmsg_passwords_do_not_match','Passwords do not match.'));
      return;
    }

    setLoading(true);
    try {
      await resetPassword(token.trim(), password);
      Alert.alert(i18n.t('app_auth_reset_password.alert_success','Success'), i18n.t('app_auth_reset_password.alertmsg_your_password_has_been_reset_s','Your password has been reset successfully. Please log in with your new password.'), [
        {
          text: 'Go to Login',
          onPress: () => router.replace('/(auth)/login' as any),
        },
      ]);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to reset password. Please verify your token.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('reset_password.account_recovery','ACCOUNT RECOVERY')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('reset_password.reset_password','Reset Password')} </Text>
        </View>
      </View>

      <Card style={styles.card}>
        <Text style={styles.cardTitle}>{i18n.t('reset_password.set_new_password','Set New Password')} </Text>
        <Text style={styles.cardSubtitle}>
          Enter the reset code sent to your email and choose a secure new password.
        </Text>

        <Text style={styles.inputLabel}>{i18n.t('reset_password.reset_token_code','Reset Token / Code *')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('reset_password.paste_token_from_email','Paste token from email')}
          placeholderTextColor={colors.textLight}
          value={token}
          onChangeText={setToken}
        />

        <Text style={[styles.inputLabel, { marginTop: spacing.sm }]}>{i18n.t('reset_password.new_password','New Password *')} </Text>
        <View style={styles.passwordWrap}>
          <TextInput
            style={[styles.textInput, { flex: 1, borderWidth: 0, marginBottom: 0 }]}
            placeholder={i18n.t('reset_password.min_6_characters','Min. 6 characters')}
            placeholderTextColor={colors.textLight}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
          />
          <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={{ padding: 8 }}>
            <Icon name={showPassword ? 'eye-off' : 'eye'} size={18} color={colors.textLight} />
          </TouchableOpacity>
        </View>

        <Text style={[styles.inputLabel, { marginTop: spacing.sm }]}>{i18n.t('reset_password.confirm_new_password','Confirm New Password *')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('reset_password.re_enter_new_password','Re-enter new password')}
          placeholderTextColor={colors.textLight}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry={!showPassword}
        />

        <Button
          title={i18n.t('reset_password.update_password','Update Password')}
          onPress={handleReset}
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
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    paddingRight: 4,
    marginBottom: spacing.xs,
  },
});
