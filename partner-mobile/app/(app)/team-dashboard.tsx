import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { Icon } from '../../components/Icon';
import { fetchEmployeeProfile } from '../../services/partner.service';
import { useTheme } from '../../contexts/ThemeContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function TeamDashboardScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const { user, logout } = useAuth();

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [employeeData, setEmployeeData] = useState<any>(null);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const res = await fetchEmployeeProfile();
      if (res.success) {
        setEmployeeData(res.data || res);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load team member workspace');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>{i18n.t('team_dashboard.loading_team_workspace','Loading Team Workspace...')} </Text>
      </View>
    );
  }

  const emp = employeeData?.employee || user || {};

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => loadDashboard(true)} colors={[colors.primary]} />
      }
    >
      {/* Header Card */}
      <View style={styles.headerCard}>
        <View style={styles.headerLeft}>
          <Text style={styles.welcomeSubtitle}>{i18n.t('team_dashboard.team_member_workspace','TEAM MEMBER WORKSPACE')} </Text>
          <Text style={styles.welcomeTitle}>{user?.full_name || 'Team Member'}</Text>
          <Text style={styles.designationText}>
            Designation: {user?.designation || emp.designation || 'Team Member'}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>{emp.activation_status || 'ACTIVE'}</Text>
          </View>
          <TouchableOpacity
            style={[styles.logoutBtn, { borderColor: colors.error }]}
            onPress={async () => {
              await logout();
              router.replace('/(auth)/login');
            }}
            activeOpacity={0.7}
          >
            <Icon name="log-out" size={14} color={colors.error} />
            <Text style={[styles.logoutText, { color: colors.error }]}>{i18n.t('team_dashboard.logout','Logout')} </Text>
          </TouchableOpacity>
        </View>
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {/* Quick Actions */}
      <Text style={styles.sectionTitle}>{i18n.t('team_dashboard.quick_actions','Quick Actions')} </Text>
      <View style={styles.quickActionGrid}>
        <TouchableOpacity style={styles.actionTile} onPress={() => router.push({ pathname: '/products', params: { category: 'credit_card', company: '', type: '' } } as any)}>
          <View style={[styles.actionIconBg, { backgroundColor: '#EEF2FF' }]}>
            <Icon name="user-plus" size={20} color="#4F46E5" />
          </View>
          <Text style={styles.actionTileText}>{i18n.t('team_dashboard.punch_lead','Punch Lead')} </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionTile} onPress={() => router.push('/leads')}>
          <View style={[styles.actionIconBg, { backgroundColor: '#F3E8FF' }]}>
            <Icon name="list" size={20} color="#9333EA" />
          </View>
          <Text style={styles.actionTileText}>{i18n.t('team_dashboard.my_leads','My Leads')} </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionTile} onPress={() => router.push('/(app)/partner-applications')}>
          <View style={[styles.actionIconBg, { backgroundColor: '#ECFDF5' }]}>
            <Icon name="file-text" size={20} color="#10B981" />
          </View>
          <Text style={styles.actionTileText}>{i18n.t('team_dashboard.applications','Applications')} </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionTile} onPress={() => router.push('/products')}>
          <View style={[styles.actionIconBg, { backgroundColor: '#FEF3C7' }]}>
            <Icon name="grid" size={20} color="#D97706" />
          </View>
          <Text style={styles.actionTileText}>{i18n.t('team_dashboard.products','Products')} </Text>
        </TouchableOpacity>
      </View>

      {/* Assigned Activity KPIs */}
      <Text style={styles.sectionTitle}>{i18n.t('team_dashboard.my_activity_overview','My Activity Overview')} </Text>
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>{i18n.t('team_dashboard.assigned_leads','Assigned Leads')} </Text>
          <Text style={styles.kpiValue}>{emp.leads_count || 0}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>{i18n.t('team_dashboard.total_applications','Total Applications')} </Text>
          <Text style={styles.kpiValue}>{emp.total_applications || 0}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: colors.primary }]}>{i18n.t('team_dashboard.approved_cards','Approved Cards')} </Text>
          <Text style={[styles.kpiValue, { color: colors.primary }]}>{emp.approved_applications || 0}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: '#D97706' }]}>{i18n.t('team_dashboard.active_members','Active Members')} </Text>
          <Text style={[styles.kpiValue, { color: '#D97706' }]}>{emp.active_members || 0}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  contentContainer: {
    padding: spacing.md,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
  },
  loadingText: {
    marginTop: spacing.sm,
    fontSize: typography.sizes.sm,
    color: '#64748B',
  },
  headerCard: {
    backgroundColor: isDark ? colors.cardElevated : colors.navy,
    borderRadius: 8,
    padding: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerLeft: {
    flex: 1,
  },
  welcomeSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 1,
  },
  welcomeTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 2,
  },
  designationText: {
    fontSize: typography.sizes.xs,
    color: '#CBD5E1',
    marginTop: 2,
  },
  statusBadge: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  logoutText: {
    fontSize: 11,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.md,
  },
  errorText: {
    fontSize: typography.sizes.xs,
    color: colors.error,
    marginLeft: spacing.xs,
    flex: 1,
  },
  sectionTitle: {
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
  },
  quickActionGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  actionTile: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: spacing.sm,
    alignItems: 'center',
    width: '23%',
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionIconBg: {
    width: 42,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  actionTileText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  kpiCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: spacing.md,
    width: '48%',
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiLabel: {
    fontSize: typography.sizes.xs,
    color: '#64748B',
    fontWeight: '500',
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    marginTop: 4,
  },
});
