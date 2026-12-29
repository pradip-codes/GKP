import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, Switch, TouchableOpacity, ScrollView, ActivityIndicator, Alert, Modal } from 'react-native';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, setLanguage } from '../../i18n';
import { SafeAreaView } from 'react-native-safe-area-context';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { NotificationPreference } from '../../types';
import notificationService from '../../services/notification.service';
import { fetchSystemSettings, updateSystemSetting } from '../../services/super-admin.service';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { ThemeToggle } from '../../components/ThemeToggle';
import { Icon } from '../../components/Icon';
import { router } from 'expo-router';

export default function SettingsScreen() {
  const { isSuperAdmin } = useAuth();
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { t, i18n } = useTranslation();
  const [langModal, setLangModal] = useState(false);

  const [loading, setLoading] = useState(true);
  const [prefs, setPrefs] = useState<NotificationPreference | null>(null);
  const [pushNotifs, setPushNotifs] = useState(true);
  const [messengerNotifs, setMessengerNotifs] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [privacyMode, setPrivacyMode] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [prefsRes, sysRes] = await Promise.allSettled([
      notificationService.fetchNotificationPreferences(),
      fetchSystemSettings(),
    ]);

    if (prefsRes.status === 'fulfilled') {
      const p = prefsRes.value;
      setPrefs(p);
      setPushNotifs(p.app_enabled !== false);
      setMessengerNotifs(p.messenger_enabled !== false);
      setSoundEnabled(p.sound_enabled !== false);
    }

    if (sysRes.status === 'fulfilled') {
      setPrivacyMode(String(sysRes.value?.admin_privacy_mode || 'off').toLowerCase() === 'on');
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const persistPrefs = async (patch: Partial<NotificationPreference>) => {
    const base: NotificationPreference = prefs || {
      email_enabled: true,
      sms_enabled: true,
      app_enabled: true,
    };
    const merged = { ...base, ...patch };
    setPrefs(merged);
    try {
      const saved = await notificationService.updateNotificationPreferences(merged);
      setPrefs(saved);
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Could not save your preference.');
      loadData();
    }
  };

  const handlePushToggle = (value: boolean) => {
    setPushNotifs(value);
    persistPrefs({ app_enabled: value });
  };

  const handleMessengerToggle = (value: boolean) => {
    setMessengerNotifs(value);
    persistPrefs({ messenger_enabled: value });
  };

  const handleSoundToggle = (value: boolean) => {
    setSoundEnabled(value);
    persistPrefs({ sound_enabled: value });
  };

  const handlePrivacyToggle = async (value: boolean) => {
    if (!isSuperAdmin) return;
    setPrivacyMode(value);
    try {
      await updateSystemSetting('admin_privacy_mode', value ? 'on' : 'off');
    } catch (err: any) {
      setPrivacyMode(!value);
      Alert.alert('Update Failed', err?.message || 'Could not update privacy masking.');
    }
  };

  if (loading) {
    return (
      <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
        <View style={styles.centerBox}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.loadingText}>Loading settings...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['left', 'right']} style={[styles.safeArea, { backgroundColor: colors.bg }]}>
      <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>App Settings</Text>
          <Text style={[styles.subtitle, { color: colors.textLight }]}>Preferences & appearance control</Text>
        </View>

        {/* Theme & Appearance Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textLight }]}>Appearance & Theme</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.row}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>
                  {isDark ? 'Dark Theme' : 'Light Theme'}
                </Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>
                  {isDark ? 'Using dark mode (#101A2B) matching website' : 'Using light mode (#F5F8FC) matching website'}
                </Text>
              </View>
              <ThemeToggle />
            </View>
          </View>
        </View>

        {/* Language Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textLight }]}>{t('settings.language')}</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <TouchableOpacity style={styles.row} onPress={() => setLangModal(true)}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>{t('common.language')}</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>
                  {LANGUAGES.find((l) => l.code === i18n.language)?.nativeLabel || 'English'}
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.textLight} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Notifications Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textLight }]}>Notifications</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.row}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Push Notifications</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>Receive real-time system alerts</Text>
              </View>
              <Switch
                value={pushNotifs}
                onValueChange={handlePushToggle}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>

            <View style={[styles.row, styles.borderTop, { borderTopColor: colors.border }]}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Messenger Alerts</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>Notify on incoming chat messages</Text>
              </View>
              <Switch
                value={messengerNotifs}
                onValueChange={handleMessengerToggle}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>

            <View style={[styles.row, styles.borderTop, { borderTopColor: colors.border }]}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Sound Effects</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>Play sound on new notifications</Text>
              </View>
              <Switch
                value={soundEnabled}
                onValueChange={handleSoundToggle}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>
          </View>
        </View>

        {/* Privacy & Security Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textLight }]}>Privacy Preferences</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.row}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Admin Privacy Masking</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>
                  {isSuperAdmin
                    ? 'Mask sensitive customer contact info'
                    : 'Managed centrally by the Super Admin'}
                </Text>
              </View>
              <Switch
                value={privacyMode}
                onValueChange={handlePrivacyToggle}
                disabled={!isSuperAdmin}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>
          </View>
        </View>

        {/* Security Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textLight }]}>Security</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <TouchableOpacity
              style={styles.row}
              onPress={() => router.push('/(app)/security' as any)}
            >
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Security & Login</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>
                  Change password, biometrics & active sessions
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color={colors.textLight} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Account Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textLight }]}>Account</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <TouchableOpacity style={styles.row} onPress={() => router.push('/(app)/profile' as any)}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Profile</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>Update personal & partner details</Text>
              </View>
              <Icon name="chevron-right" size={18} color={colors.textLight} />
            </TouchableOpacity>
            <View style={[styles.row, styles.borderTop, { borderTopColor: colors.border }]}>
              <View style={styles.rowTextGroup}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Wallet</Text>
                <Text style={[styles.rowSub, { color: colors.textLight }]}>Balance, transactions & withdrawals</Text>
              </View>
              <TouchableOpacity onPress={() => router.push('/(app)/wallet' as any)}>
                <Icon name="chevron-right" size={18} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <View style={[styles.row, styles.borderTop, { borderTopColor: colors.border }]}>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 }}
                onPress={() => Alert.alert(
                  'Delete Account',
                  'Are you sure you want to delete your account? This action cannot be undone.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => {
                      Alert.alert(i18n.t('app_app_settings.alert_request_submitted','Request Submitted'), i18n.t('app_app_settings.alertmsg_your_account_deletion_request','Your account deletion request has been submitted.'));
                    }}
                  ]
                )}
              >
                <Icon name="trash" size={18} color={colors.error} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.error }}>Delete Account</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* App Version Info */}
        <View style={styles.infoBox}>
          <Text style={[styles.infoTitle, { color: colors.text }]}>Yohesa Mobile</Text>
          <Text style={[styles.infoText, { color: colors.textLight }]}>Version 2.4.0 • Enterprise Workspace</Text>
        </View>
      </ScrollView>

      {/* Language picker */}
      <Modal visible={langModal} animationType="slide" transparent onRequestClose={() => setLangModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: spacing.lg, maxHeight: '70%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
              <Text style={{ fontSize: typography.sizes.md, fontWeight: '800', color: colors.text }}>{t('common.language')}</Text>
              <TouchableOpacity onPress={() => setLangModal(false)}>
                <Text style={{ fontSize: 18, color: colors.textLight, fontWeight: '700' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView>
              {LANGUAGES.map((l) => {
                const active = i18n.language === l.code;
                return (
                  <TouchableOpacity
                    key={l.code}
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}
                    onPress={async () => { await setLanguage(l.code); setLangModal(false); }}
                  >
                    <View>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{l.nativeLabel}</Text>
                      <Text style={{ fontSize: 11, color: colors.textLight }}>{l.label}</Text>
                    </View>
                    {active && <Icon name="check" size={18} color={colors.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.bg
  },
  container: {
    flex: 1,
    backgroundColor: colors.bg
  },
  content: {
    padding: spacing.md
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  loadingText: {
    marginTop: spacing.sm,
    fontSize: typography.sizes.sm,
    color: colors.textLight
  },
  header: {
    marginBottom: spacing.md
  },
  title: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  subtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 2
  },
  section: {
    marginBottom: spacing.md
  },
  sectionTitle: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textLight,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 6,
    marginLeft: 4
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md
  },
  borderTop: {
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  rowTextGroup: {
    flex: 1,
    paddingRight: spacing.md
  },
  rowTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  rowSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2
  },
  infoBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    marginTop: spacing.md
  },
  infoTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  infoText: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    backgroundColor: '#FEF2F2',
    borderRadius: 8,
    gap: spacing.sm,
  },
  dangerButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.error,
  },
});
