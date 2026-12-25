import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { FaqAccordion } from '../../components/FaqAccordion';
import { ThemeToggle } from '../../components/ThemeToggle';
import { useAuth } from '../../contexts/AuthContext';
import apiClient from '../../services/api';
import notificationService from '../../services/notification.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function PartnerSettingsScreen() {
  useTranslation(); // subscribe to language changes
  const { isDark,  colors  } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { logout } = useAuth();

  const [notifications, setNotifications] = useState(true);
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [smsAlerts, setSmsAlerts] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [prefs, setPrefs] = useState<any>(null);

  const [deleteLoading, setDeleteLoading] = useState(false);

  const loadPrefs = useCallback(async () => {
    try {
      const p = await notificationService.fetchNotificationPreferences();
      setPrefs(p);
      setNotifications(p.app_enabled !== false);
      setEmailAlerts(p.email_enabled !== false);
      setSmsAlerts(p.sms_enabled !== false);
      setSoundEnabled(p.sound_enabled !== false);
    } catch {
      // Non-fatal fallback
    }
  }, []);

  useEffect(() => {
    loadPrefs();
  }, [loadPrefs]);

  const updatePref = async (patch: Record<string, boolean>) => {
    const merged = { ...(prefs || { app_enabled: true, email_enabled: true, sms_enabled: true }), ...patch };
    setPrefs(merged);
    try {
      await notificationService.updateNotificationPreferences(merged);
    } catch {
      Alert.alert('Save Failed', 'Could not save notification preference.');
      loadPrefs();
    }
  };

  // Real account deletion — mirrors website SettingsPage (temporary deactivate or permanent delete)
  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'Choose deletion type:',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Temporary Deactivate',
          onPress: () => confirmDelete('temporary'),
        },
        {
          text: 'Delete Permanently',
          style: 'destructive',
          onPress: () => confirmDelete('permanent'),
        },
      ]
    );
  };

  const confirmDelete = (mode: 'temporary' | 'permanent') => {
    Alert.alert(
      mode === 'permanent' ? 'Permanent Deletion' : 'Deactivate Account',
      mode === 'permanent'
        ? 'ARE YOU SURE? Permanent deletion will remove your account and associated data. THIS CANNOT BE UNDONE!'
        : 'Are you sure you want to temporarily deactivate your account? Your profile data, wallet balance, and downline will remain safely saved.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: 'destructive',
          onPress: () => executeDelete(mode, false),
        },
      ]
    );
  };

  const executeDelete = async (mode: 'temporary' | 'permanent', convertTeamMembers: boolean) => {
    setDeleteLoading(true);
    try {
      const qs = convertTeamMembers ? `mode=${mode}&convert_team_members=true` : `mode=${mode}`;
      await apiClient.delete(`/auth/delete-account?${qs}`);
      Alert.alert('Done', 'Your account deletion request has been processed.');
      await logout?.();
      router.replace('/(auth)/login' as any);
    } catch (err: any) {
      const data = err.response?.data;
      if (data?.code === 'TEAM_MEMBERS_LINKED' && mode === 'permanent') {
        const count = data.team_member_count || 0;
        Alert.alert(
          'Team Members Linked',
          `${data.message}\n\nConvert ${count} team member account(s) to independent Partner accounts and permanently delete this account?`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Convert & Delete',
              style: 'destructive',
              onPress: () => executeDelete(mode, true),
            },
          ]
        );
      } else {
        Alert.alert('Error', data?.message || 'Failed to process account deletion request.');
      }
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTextCol}>
          <Text style={styles.headerTitle}>{i18n.t('partner_settings.partner_settings','Partner Settings')} </Text>
          <Text style={styles.headerSubtitle}>{i18n.t('partner_settings.manage_your_preferences','Manage your preferences')} </Text>
        </View>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.content}>
        <Text style={styles.sectionTitle}>Security</Text>
        <Card style={styles.settingCard} onPress={() => router.push('/(app)/security' as any)}>
          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <View style={styles.settingLeft}>
              <View style={[styles.settingIconBg, { backgroundColor: colors.primarySoft }]}>
                <Icon name="shield" size={16} color={colors.primary} />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingLabel}>Login History & Devices</Text>
                <Text style={styles.settingSublabel}>See recent logins and sign out other devices</Text>
              </View>
            </View>
            <Icon name="chevron-right" size={16} color={colors.textLight} />
          </View>
        </Card>
        <Text style={styles.sectionTitle}>Appearance</Text>
        <Card style={styles.settingCard}>
          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <View style={styles.settingLeft}>
              <View style={[styles.settingIconBg, { backgroundColor: colors.primarySoft }]}>
                <Icon name="sunny" size={16} color={colors.primary} />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingLabel}>Light / Dark Theme</Text>
                <Text style={styles.settingSublabel}>Switch between GharKaPaisa Light and Dark modes</Text>
              </View>
            </View>
            <ThemeToggle />
          </View>
        </Card>

        <Text style={styles.sectionTitle}>{i18n.t('partner_settings.notifications','Notifications')} </Text>
        <Card style={styles.settingCard}>
          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <View style={[styles.settingIconBg, { backgroundColor: colors.primarySoft }]}>
                <Icon name="bell" size={16} color={colors.primary} />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingLabel}>{i18n.t('partner_settings.push_notifications','Push Notifications')} </Text>
                <Text style={styles.settingSublabel}>{i18n.t('partner_settings.receive_real_time_alerts','Receive real-time alerts')} </Text>
              </View>
            </View>
            <Switch value={notifications} onValueChange={(v) => { setNotifications(v); updatePref({ app_enabled: v }); }} />
          </View>
          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <View style={[styles.settingIconBg, { backgroundColor: colors.successSoft }]}>
                <Icon name="mail" size={16} color={isDark ? colors.accent : '#15803D'} />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingLabel}>{i18n.t('partner_settings.email_alerts','Email Alerts')} </Text>
                <Text style={styles.settingSublabel}>{i18n.t('partner_settings.get_updates_via_email','Get updates via email')} </Text>
              </View>
            </View>
            <Switch value={emailAlerts} onValueChange={(v) => { setEmailAlerts(v); updatePref({ email_enabled: v }); }} />
          </View>
          <View style={styles.settingItem}>
            <View style={styles.settingLeft}>
              <View style={[styles.settingIconBg, { backgroundColor: colors.warningSoft }]}>
                <Icon name="message-square" size={16} color={colors.warning} />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingLabel}>{i18n.t('partner_settings.sms_alerts','SMS Alerts')} </Text>
                <Text style={styles.settingSublabel}>{i18n.t('partner_settings.get_sms_notifications','Get SMS notifications')} </Text>
              </View>
            </View>
            <Switch value={smsAlerts} onValueChange={(v) => { setSmsAlerts(v); updatePref({ sms_enabled: v }); }} />
          </View>
          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <View style={styles.settingLeft}>
              <View style={[styles.settingIconBg, { backgroundColor: colors.primarySoft }]}>
                <Icon name="volume-2" size={16} color={colors.primaryDark} />
              </View>
              <View style={styles.settingTextCol}>
                <Text style={styles.settingLabel}>{i18n.t('partner_settings.sound_effects','Sound Effects')} </Text>
                <Text style={styles.settingSublabel}>{i18n.t('partner_settings.play_sounds_for_alerts','Play sounds for alerts')} </Text>
              </View>
            </View>
            <Switch value={soundEnabled} onValueChange={(v) => { setSoundEnabled(v); updatePref({ sound_enabled: v }); }} />
          </View>
        </Card>

        <Text style={styles.sectionTitle}>{i18n.t('partner_settings.account','Account')} </Text>
        <Card style={styles.settingCard}>
          <TouchableOpacity style={[styles.dangerButton, { backgroundColor: colors.errorSoft }]} onPress={handleDeleteAccount} disabled={deleteLoading}>
            <View style={[styles.settingIconBg, { backgroundColor: '#FEE2E2' }]}>
              <Icon name="trash-2" size={16} color="#EF4444" />
            </View>
            <View style={styles.settingTextCol}>
              <Text style={styles.dangerButtonText}>{i18n.t('partner_settings.delete_account','Delete Account')} </Text>
              <Text style={styles.dangerSublabel}>{i18n.t('partner_settings.permanently_delete_your_account','Permanently delete your account')} </Text>
            </View>
          </TouchableOpacity>
        </Card>

        <Text style={styles.sectionTitle}>{i18n.t('partner_settings.help_faq','Help & FAQ')} </Text>
        <FaqAccordion categories={['general', 'partner', 'credit-cards', 'loans', 'insurance']} title={i18n.t('partner_settings.partner_help_faq','Partner Help & FAQ')} />
      </View>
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
  headerTextCol: {
    flex: 1,
    marginLeft: spacing.xs,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 2,
  },
  content: {
    padding: spacing.md,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.md,
  },
  settingCard: {
    marginBottom: spacing.md,
  },
  settingItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  settingIconBg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  settingTextCol: {
    flex: 1,
  },
  settingLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  settingSublabel: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: '#FEF2F2',
    borderRadius: 8,
    gap: spacing.md,
  },
  dangerButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.error,
  },
  dangerSublabel: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
});
