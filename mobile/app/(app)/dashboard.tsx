import React from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { StatusBadge } from '../../components/StatusBadge';
import { ThemeToggle } from '../../components/ThemeToggle';
import { Icon } from '../../components/Icon';
import PartnerDashboardScreen from './partner-dashboard';
import TeamDashboardScreen from './team-dashboard';
import EmployeeDashboardScreen from './employee-dashboard';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function DashboardScreen() {
  useTranslation(); // subscribe to language changes
  const { user, userRole, userDesignation, reloadUser, logout } = useAuth();
  const { colors, isDark } = useTheme();
  const [refreshing, setRefreshing] = React.useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await reloadUser();
    setRefreshing(false);
  };

  // If PARTNER role, render full Partner Workspace
  if (userRole === 'PARTNER') {
    return <PartnerDashboardScreen />;
  }

  // If EMPLOYEE without operational designation, render Employee Personal Dashboard
  if (userRole === 'EMPLOYEE' && !userDesignation) {
    return <EmployeeDashboardScreen />;
  }

  // If TEAM_MEMBER without operational designation, render Team Workspace
  if (userRole === 'TEAM_MEMBER' && !userDesignation) {
    return <TeamDashboardScreen />;
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      {/* User Greeting & Header */}
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(user?.full_name || user?.email || 'U')[0].toUpperCase()}</Text>
        </View>
        <View style={styles.headerTextContainer}>
          <Text style={[styles.greeting, { color: colors.textLight }]}>{i18n.t('dashboard.welcome_back','Welcome back,')} </Text>
          <Text style={[styles.userName, { color: colors.text }]}>{user?.full_name || user?.name || user?.email}</Text>
          <View style={styles.roleContainer}>
            <StatusBadge status={userRole} />
            {userDesignation ? <Text style={[styles.designationText, { color: colors.textMid }]}> • {userDesignation}</Text> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ThemeToggle size="sm" />
          <TouchableOpacity
            style={styles.logoutBtn}
            onPress={async () => {
              await logout();
              router.replace('/(auth)/login');
            }}
            activeOpacity={0.7}
          >
            <Icon name="log-out" size={15} color={colors.error} />
            <Text style={[styles.logoutText, { color: colors.error }]}>{i18n.t('dashboard.logout','Logout')} </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Role-Specific Overview Banner */}
      <Card style={styles.bannerCard}>
        <Text style={styles.bannerTitle}>{i18n.t('dashboard.gharkapaisa_operational_hub','GharKaPaisa Operational Hub')} </Text>
        <Text style={styles.bannerText}>
          {userRole === 'EMPLOYEE' && `Department: ${user?.department || 'Operations'}`}
          {['ADMIN', 'SUPER_ADMIN'].includes(userRole as string) && 'System Administrative & Queue Manager'}
        </Text>
      </Card>

      {/* Designation-Based Queue Box */}
      {userDesignation ? (
        <Card style={styles.queueCard}>
          <Text style={styles.queueTitle}>{i18n.t('dashboard.assigned_operational_queue','Assigned Operational Queue')} </Text>
          <Text style={styles.queueDesc}>Active Workspace Queue: {userDesignation}</Text>
          <Button
            title={i18n.t('dashboard.open_operational_queue','Open Operational Queue')}
            onPress={() => router.push('/(app)/op-queue')}
            variant="outline"
            style={{ marginTop: spacing.sm }}
          />
        </Card>
      ) : null}

      {/* Action Quick Launch */}
      <Card>
        <Text style={styles.cardHeader}>{i18n.t('dashboard.quick_actions','Quick Actions')} </Text>
        <View style={styles.actionGrid}>
          {userDesignation ? (
            <Button
              title={i18n.t('dashboard.operational_queue_desk','Operational Queue Desk')}
              onPress={() => router.push('/(app)/op-queue')}
              style={styles.actionBtn}
            />
          ) : null}
          <Button
            title={i18n.t('dashboard.all_applications','All Applications')}
            onPress={() => router.push('/(app)/applications')}
            variant={userDesignation ? 'secondary' : 'primary'}
            style={styles.actionBtn}
          />
          <Button
            title={i18n.t('dashboard.leads_customers','Leads & Customers')}
            onPress={() => router.push('/(app)/leads')}
            variant="secondary"
            style={styles.actionBtn}
          />
          <Button
            title={i18n.t('dashboard.notifications','Notifications')}
            onPress={() => router.push('/(app)/notifications')}
            variant="secondary"
            style={styles.actionBtn}
          />
          <Button
            title={i18n.t('dashboard.my_profile','My Profile')}
            onPress={() => router.push('/(app)/profile')}
            variant="outline"
            style={styles.actionBtn}
          />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: 90,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  avatarText: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: '#FFF',
  },
  headerTextContainer: {
    flex: 1,
  },
  greeting: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
  },
  userName: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  roleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  designationText: {
    fontSize: typography.sizes.xs,
    color: colors.textMid,
  },
  bannerCard: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  bannerTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: '#FFF',
    marginBottom: 4,
  },
  bannerText: {
    fontSize: typography.sizes.xs,
    color: '#E0E7FF',
  },
  cardHeader: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: spacing.sm,
  },
  queueCard: {
    borderColor: colors.warning,
  },
  queueTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.warning,
  },
  queueDesc: {
    fontSize: typography.sizes.xs,
    color: colors.textMid,
    marginTop: 2,
  },
  actionGrid: {
    gap: spacing.xs,
  },
  actionBtn: {
    marginTop: spacing.xs,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.bg,
  },
  logoutText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
});
