import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StyleProp, ViewStyle, Linking } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import type { ThemeColors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Card } from '../Card';
import { StatusBadge } from '../StatusBadge';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export interface OperationalQueueCardProps {
  item?: any;
  application?: any;
  userDesignation?: string;
  onPress: () => void;
  onAction?: (actionType: string) => void;
  /** Actions to offer. When omitted they follow the operator's designation. */
  actions?: string[];
  showOperatorInfo?: boolean;
  showFinalStatus?: boolean;
  showDispatchStage?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const OperationalQueueCard: React.FC<OperationalQueueCardProps> = ({
  item,
  application,
  userDesignation = '',
  onPress,
  onAction,
  actions,
  style,
}) => {
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const appItem = item || application || {};
  // Privacy Helper: Mask Mobile
  const maskMobile = (num?: string) => {
    if (!num || num === 'N/A') return 'N/A';
    const clean = num.replace(/\D/g, '');
    if (clean.length < 10) return num;
    return `${clean.slice(0, 2)}XXXXXX${clean.slice(8)}`;
  };

  // Privacy Helper: Mask PAN
  const maskPan = (pan?: string) => {
    if (!pan || pan === 'N/A') return 'N/A';
    if (pan.length !== 10) return pan;
    return `${pan.slice(0, 2)}****${pan.slice(6)}`;
  };

  const formattedDate = appItem.created_at || appItem.submitted_at
    ? new Date(appItem.created_at || appItem.submitted_at).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : 'N/A';

  const desigUpper = (userDesignation || '').toUpperCase();
  const isDecided = ['approved', 'rejected', 'disbursed', 'cancelled'].includes(String(appItem.status || '').toLowerCase());
  const offered = actions ?? [
    desigUpper.includes('KYC') && 'VERIFY_KYC',
    desigUpper.includes('PAN') && 'VERIFY_PAN',
    desigUpper.includes('QD') && 'UPDATE_QD',
    desigUpper.includes('REMARK') && 'UPDATE_REMARK',
    desigUpper.includes('FINAL') && 'APPROVE_FINAL',
    desigUpper.includes('FINAL') && 'DECLINE_FINAL',
  ];
  const can = (type: string) => Boolean(onAction) && offered.includes(type);

  return (
    <Card style={[styles.cardContainer, style]} onPress={onPress}>
      {/* Header Row: App # and Status Badge */}
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.appNumberText}>
            {appItem.app_number || appItem.application_number || `APP-${(appItem.id || '').slice(0, 8)}`}
          </Text>
          {appItem.bank_application_number && appItem.bank_application_number !== 'N/A' && (
            <Text style={styles.bankRefText}>Bank Ref: {appItem.bank_application_number}</Text>
          )}
        </View>
        <StatusBadge status={appItem.status || appItem.application_status || 'details_submitted'} />
      </View>

      {/* Main Info Section */}
      <View style={styles.infoGrid}>
        {/* Customer & Contact */}
        <View style={styles.infoCol}>
          <Text style={styles.label}>{i18n.t('operationalqueuecard.customer_name','Customer Name')} </Text>
          <Text style={styles.valueText}>{appItem.customer_name || appItem.full_name || 'Customer'}</Text>
        </View>

        <View style={styles.infoCol}>
          <Text style={styles.label}>{i18n.t('operationalqueuecard.masked_mobile','Masked Mobile')} </Text>
          <Text style={styles.valueText}>{maskMobile(appItem.customer_mobile || appItem.mobile)}</Text>
        </View>

        {/* Bank & Product */}
        <View style={styles.infoCol}>
          <Text style={styles.label}>{i18n.t('operationalqueuecard.bank_product','Bank / Product')} </Text>
          <Text style={styles.valueText} numberOfLines={1}>
            {appItem.bank_name || 'Bank'} • {appItem.product_name || 'Product'}
          </Text>
        </View>

        {/* PAN / Stage */}
        <View style={styles.infoCol}>
          <Text style={styles.label}>{i18n.t('operationalqueuecard.masked_pan','Masked PAN')} </Text>
          <Text style={[styles.valueText, styles.panText]}>
            {maskPan(appItem.pan_number || appItem.pan)}
          </Text>
        </View>
      </View>

      {/* Stage & Operator Badges */}
      <View style={styles.badgeRow}>
        {appItem.vkyc_stage || appItem.kyc_stage ? (
          <View style={[styles.miniBadge, { backgroundColor: 'rgba(59, 130, 246, 0.15)' }]}>
            <Text style={[styles.miniBadgeText, { color: colors.info }]}>
              KYC: {appItem.vkyc_stage || appItem.kyc_stage}
            </Text>
          </View>
        ) : null}

        {appItem.soft_approval_status ? (
          <View style={[styles.miniBadge, { backgroundColor: '#FEF3C7' }]}>
            <Text style={[styles.miniBadgeText, { color: '#92400E' }]}>
              Soft Appr: {appItem.soft_approval_status}
            </Text>
          </View>
        ) : null}

        {appItem.currently_working_by || appItem.admin_code ? (
          <View style={[styles.miniBadge, { backgroundColor: colors.bgSecondary }]}>
            <Text style={[styles.miniBadgeText, { color: colors.textMid }]}>
              Op: {appItem.currently_working_by || appItem.admin_code}
            </Text>
          </View>
        ) : null}

        {/^https?:\/\/\S+$/i.test(String(appItem.vkyc_link || appItem.vkyc_url || '').trim()) ? (
          <TouchableOpacity
            onPress={() => Linking.openURL(String(appItem.vkyc_link || appItem.vkyc_url).trim())}
            style={[styles.miniBadge, { backgroundColor: '#0284C7' }]}
          >
            <Text style={[styles.miniBadgeText, { color: '#FFFFFF' }]}>
              Open VKYC Link ↗
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Quick Action Footer */}
      <View style={styles.footerRow}>
        <Text style={styles.dateText}>{formattedDate}</Text>

        <View style={styles.actionButtonGroup}>
          {can('VERIFY_KYC') && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: colors.primary }]}
              onPress={() => onAction?.('VERIFY_KYC')}
            >
              <Text style={styles.actionBtnText}>{i18n.t('operationalqueuecard.verify_kyc','Verify KYC')} </Text>
            </TouchableOpacity>
          )}

          {can('VERIFY_PAN') && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: colors.info }]}
              onPress={() => onAction?.('VERIFY_PAN')}
            >
              <Text style={styles.actionBtnText}>{i18n.t('operationalqueuecard.check_pan','Check PAN')} </Text>
            </TouchableOpacity>
          )}

          {can('UPDATE_QD') && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#8B5CF6' }]}
              onPress={() => onAction?.('UPDATE_QD')}
            >
              <Text style={styles.actionBtnText}>{i18n.t('operationalqueuecard.qd_update','QD Update')} </Text>
            </TouchableOpacity>
          )}

          {can('UPDATE_REMARK') && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: colors.warning }]}
              onPress={() => onAction?.('UPDATE_REMARK')}
            >
              <Text style={styles.actionBtnText}>{i18n.t('operationalqueuecard.add_remark','Add Remark')} </Text>
            </TouchableOpacity>
          )}

          {can('APPROVE_FINAL') && !isDecided && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: colors.success }]}
              onPress={() => onAction?.('APPROVE_FINAL')}
            >
              <Text style={styles.actionBtnText}>Approve</Text>
            </TouchableOpacity>
          )}

          {can('DECLINE_FINAL') && !isDecided && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: colors.danger }]}
              onPress={() => onAction?.('DECLINE_FINAL')}
            >
              <Text style={styles.actionBtnText}>Decline</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.detailsBtn} onPress={onPress}>
            <Text style={styles.detailsBtnText}>{i18n.t('operationalqueuecard.360_view','360° View →')} </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Card>
  );
};

const createStyles = (C: ThemeColors) => StyleSheet.create({
  cardContainer: {
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  appNumberText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.extrabold,
    color: C.primary,
  },
  bankRefText: {
    fontSize: typography.sizes.xs,
    color: C.textLight,
    fontWeight: typography.weights.bold,
    marginTop: 2,
  },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: spacing.xs,
    marginBottom: spacing.sm,
  },
  infoCol: {
    width: '50%',
    paddingRight: spacing.xs,
  },
  label: {
    fontSize: 10,
    color: C.textLight,
    fontWeight: typography.weights.bold,
    textTransform: 'uppercase',
  },
  valueText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: C.text,
    marginTop: 1,
  },
  panText: {
    letterSpacing: 1,
    color: C.primaryDark,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  miniBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  miniBadgeText: {
    fontSize: 10,
    fontWeight: typography.weights.extrabold,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  dateText: {
    fontSize: 11,
    color: C.textLight,
  },
  actionButtonGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    justifyContent: 'flex-end',
    gap: spacing.xs,
    alignItems: 'center',
  },
  actionBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: spacing.radius.sm,
  },
  actionBtnText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: typography.weights.bold,
  },
  detailsBtn: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 6,
  },
  detailsBtnText: {
    color: C.primary,
    fontSize: 11,
    fontWeight: typography.weights.bold,
  },
});

export default OperationalQueueCard;
