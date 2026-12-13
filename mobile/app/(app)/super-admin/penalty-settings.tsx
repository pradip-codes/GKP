import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Switch,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Button } from '../../../components/Button';
import { Icon } from '../../../components/Icon';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

interface PenaltyRecord {
  id: string;
  attendance_id: string;
  employee_id: string;
  full_name: string;
  employee_code: string;
  check_out_time: string;
  penalty_amount: number;
  calculated_at: string;
  attendance_date: string;
}

export default function PenaltySettingsScreen() {
  useTranslation(); // subscribe to language changes
  const { colors: themeColors, isDark } = useTheme();
  const styles = createThemedStyles(themeColors, isDark);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [penaltyEnabled, setPenaltyEnabled] = useState(false);
  const [penalties, setPenalties] = useState<PenaltyRecord[]>([]);
  const [totalPenaltyAmount, setTotalPenaltyAmount] = useState(0);
  const [toggleLoading, setToggleLoading] = useState(false);

  const fetchPenaltyStatus = async () => {
    try {
      const response = await apiClient.get('/attendance/admin/penalty/status');
      setPenaltyEnabled(response.data?.data?.enabled || false);
    } catch (err: any) {
      console.error('Failed to fetch penalty status:', err);
    }
  };

  const fetchPenalties = async () => {
    try {
      const response = await apiClient.get('/attendance/admin/penalties', {
        params: { limit: 50 }
      });
      const penaltyList = response.data?.data?.penalties || [];
      setPenalties(penaltyList);
      const total = penaltyList.reduce((sum: number, p: PenaltyRecord) => sum + Number(p.penalty_amount || 0), 0);
      setTotalPenaltyAmount(total);
    } catch (err: any) {
      console.error('Failed to fetch penalties:', err);
    }
  };

  const loadAllData = async () => {
    setLoading(true);
    await Promise.all([fetchPenaltyStatus(), fetchPenalties()]);
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    loadAllData();
  }, []);

  const handleTogglePenalty = async (enabled: boolean) => {
    setToggleLoading(true);
    try {
      await apiClient.post('/attendance/admin/penalty/toggle', { enabled });
      setPenaltyEnabled(enabled);
      Alert.alert(
        'Success',
        `Penalty system ${enabled ? 'enabled' : 'disabled'} successfully`
      );
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to toggle penalty system');
      // Revert on error
      setPenaltyEnabled(!enabled);
    } finally {
      setToggleLoading(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadAllData();
  };

  const formatCurrency = (amount: number) => {
    return `₹${amount.toFixed(2)}`;
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const formatTime = (timeStr: string) => {
    const date = new Date(timeStr);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={themeColors.primary} />
        <Text style={styles.loadingText}>{i18n.t('penalty_settings.loading_penalty_settings','Loading penalty settings...')} </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[themeColors.primary]} />}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="arrow-left" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{i18n.t('penalty_settings.penalty_settings','Penalty Settings')} </Text>
        <View style={{ width: 24 }} />
      </View>

      {/* Penalty System Toggle */}
      <Card style={styles.toggleCard}>
        <View style={styles.toggleHeader}>
          <View style={styles.toggleInfo}>
            <Icon name="alert-triangle" size={24} color={colors.warning} />
            <View style={styles.toggleTextContainer}>
              <Text style={styles.toggleTitle}>{i18n.t('penalty_settings.late_attendance_penalty','Late Attendance Penalty')} </Text>
              <Text style={styles.toggleDescription}>
                Automatically deduct ₹50/hr (₹25/30min) for check-outs after 7 PM
              </Text>
            </View>
          </View>
          <Switch
            value={penaltyEnabled}
            onValueChange={handleTogglePenalty}
            disabled={toggleLoading}
            trackColor={{ false: colors.border, true: themeColors.primary }}
            thumbColor={penaltyEnabled ? '#fff' : colors.textLight}
          />
        </View>
        <View style={styles.statusBadge}>
          <Text style={[
            styles.statusText,
            { color: penaltyEnabled ? colors.success : colors.textLight }
          ]}>
            {penaltyEnabled ? 'ENABLED' : 'DISABLED'}
          </Text>
        </View>
      </Card>

      {/* Penalty Rules */}
      <Card style={styles.rulesCard}>
        <Text style={styles.sectionTitle}>{i18n.t('penalty_settings.penalty_rules','Penalty Rules')} </Text>
        <View style={styles.ruleItem}>
          <Icon name="clock" size={16} color={themeColors.primary} />
          <Text style={styles.ruleText}>{i18n.t('penalty_settings.penalty_applies_after_7_00_pm_check_out','Penalty applies after 7:00 PM check-out')} </Text>
        </View>
        <View style={styles.ruleItem}>
          <Icon name="clock" size={16} color={themeColors.primary} />
          <Text style={styles.ruleText}>{i18n.t('penalty_settings.50_per_hour_after_7_pm','₹50 per hour after 7 PM')} </Text>
        </View>
        <View style={styles.ruleItem}>
          <Icon name="clock" size={16} color={themeColors.primary} />
          <Text style={styles.ruleText}>{i18n.t('penalty_settings.25_per_30_minutes_after_7_pm','₹25 per 30 minutes after 7 PM')} </Text>
        </View>
        <View style={styles.ruleItem}>
          <Icon name="wallet" size={16} color={themeColors.primary} />
          <Text style={styles.ruleText}>{i18n.t('penalty_settings.deduction_logged_in_wallet_transactions','Deduction logged in wallet transactions')} </Text>
        </View>
      </Card>

      {/* Penalty Summary */}
      <Card style={styles.summaryCard}>
        <Text style={styles.sectionTitle}>{i18n.t('penalty_settings.penalty_summary','Penalty Summary')} </Text>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>{i18n.t('penalty_settings.total_penalties_applied','Total Penalties Applied')} </Text>
          <Text style={styles.summaryValue}>{penalties.length}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>{i18n.t('penalty_settings.total_amount_deducted','Total Amount Deducted')} </Text>
          <Text style={[styles.summaryValue, { color: colors.error }]}>
            {formatCurrency(totalPenaltyAmount)}
          </Text>
        </View>
      </Card>

      {/* Recent Penalties */}
      <Card style={styles.penaltiesCard}>
        <View style={styles.cardHeader}>
          <Text style={styles.sectionTitle}>{i18n.t('penalty_settings.recent_penalties','Recent Penalties')} </Text>
          <TouchableOpacity onPress={onRefresh}>
            <Icon name="refresh-cw" size={20} color={themeColors.primary} />
          </TouchableOpacity>
        </View>

        {penalties.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Icon name="shield-check" size={48} color={colors.textLight} />
            <Text style={styles.emptyText}>{i18n.t('penalty_settings.no_penalties_applied_yet','No penalties applied yet')} </Text>
          </View>
        ) : (
          penalties.map((penalty) => (
            <View key={penalty.id} style={styles.penaltyItem}>
              <View style={styles.penaltyInfo}>
                <Text style={styles.employeeName}>{penalty.full_name}</Text>
                <Text style={styles.employeeCode}>{penalty.employee_code}</Text>
                <Text style={styles.penaltyDate}>
                  {formatDate(penalty.attendance_date)} • Check-out: {formatTime(penalty.check_out_time)}
                </Text>
              </View>
              <View style={styles.penaltyAmount}>
                <Text style={[styles.amountText, { color: colors.error }]}>
                  -{formatCurrency(Number(penalty.penalty_amount || 0))}
                </Text>
                <Text style={styles.penaltyTime}>
                  {formatDate(penalty.calculated_at)}
                </Text>
              </View>
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

const createThemedStyles = (C: ThemeColors, dark: boolean) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  loadingText: {
    fontSize: 14,
    color: C.textMid,
    marginTop: spacing.sm,
  },
  header: {
    backgroundColor: dark?'#0F172A':'#FFFFFF',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backButton: {
    padding: spacing.xs,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#fff',
  },
  toggleCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  toggleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toggleInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  toggleTextContainer: {
    marginLeft: spacing.md,
    flex: 1,
  },
  toggleTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: C.text,
    marginBottom: 4,
  },
  toggleDescription: {
    fontSize: 12,
    color: C.textLight,
  },
  statusBadge: {
    marginTop: spacing.md,
    alignItems: 'flex-start',
  },
  statusText: {
    fontSize: 12,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  rulesCard: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: C.text,
    marginBottom: spacing.md,
  },
  ruleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  ruleText: {
    fontSize: 14,
    color: C.text,
    marginLeft: spacing.sm,
  },
  summaryCard: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  summaryLabel: {
    fontSize: 14,
    color: C.textLight,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: C.text,
  },
  penaltiesCard: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.xl,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  emptyText: {
    fontSize: 14,
    color: C.textLight,
    marginTop: spacing.sm,
  },
  penaltyItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  penaltyInfo: {
    flex: 1,
  },
  employeeName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: C.text,
  },
  employeeCode: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 2,
  },
  penaltyDate: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 2,
  },
  penaltyAmount: {
    alignItems: 'flex-end',
  },
  amountText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  penaltyTime: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 2,
  },
});
};;
