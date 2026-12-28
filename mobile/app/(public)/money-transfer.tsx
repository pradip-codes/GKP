import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { fetchPaymentMethods } from '../../services/cms.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface PaymentMethod {
  id: string;
  name: string;
  icon: string;
  type: string;
}

const DEFAULT_METHODS: PaymentMethod[] = [
  {
    id: 'imps',
    name: 'IMPS Quick Transfer',
    icon: 'zap',
    type: 'Real-Time Immediate Bank Transfer (24x7)',
  },
  {
    id: 'neft',
    name: 'NEFT Transfer',
    icon: 'refresh-cw',
    type: 'National Electronic Fund Transfer (Batch Hourly)',
  },
  {
    id: 'rtgs',
    name: 'RTGS High-Value Transfer',
    icon: 'trending-up',
    type: 'Real Time Gross Settlement for Business & Bulk',
  },
  {
    id: 'upi',
    name: 'UPI Direct Pay',
    icon: 'smartphone',
    type: 'Unified Payments Interface via VPA / Phone',
  },
];

export default function MoneyTransferScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const [loading, setLoading] = useState(true);
  const [methods, setMethods] = useState<PaymentMethod[]>(DEFAULT_METHODS);

  useEffect(() => {
    fetchPaymentMethods()
      .then((res) => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          const mapped = res.data.map((m: any, idx: number) => ({
            id: m.id || `method-${idx}`,
            name: m.name || m.title || 'Bank Transfer',
            icon: m.icon || 'send',
            type: m.type || m.description || 'Instant Transfer',
          }));
          setMethods(mapped);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{i18n.t('money_transfer.money_transfer','Money Transfer')} </Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.hero}>
        <Icon name="send" size={48} color={colors.primary} />
        <Text style={styles.heroTitle}>{i18n.t('money_transfer.money_transfer','Money Transfer')} </Text>
        <Text style={styles.heroSubtitle}>
          Sending money is coming soon
        </Text>
      </View>

      <View style={styles.transferList}>
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>{i18n.t('money_transfer.loading_payment_channels','Loading payment channels...')} </Text>
          </View>
        ) : methods.length === 0 ? (
          <View style={styles.centered}>
            <Icon name="info-circle" size={48} color={colors.textLight} />
            <Text style={styles.emptyTitle}>{i18n.t('money_transfer.no_payment_methods_available','No payment methods available')} </Text>
          </View>
        ) : (
          methods.map((method) => (
            <View key={method.id}>
              <Card style={styles.transferCard}>
                <View style={styles.transferCardHeader}>
                  <View style={[styles.iconContainer, { backgroundColor: `${colors.primary}15` }]}>
                    <Icon name={method.icon as any} size={28} color={colors.primary} />
                  </View>
                  <View style={styles.timingBadge}>
                    <Text style={styles.timingText}>Coming soon</Text>
                  </View>
                </View>
                <Text style={styles.transferTitle}>{method.name}</Text>
                <Text style={styles.transferDesc} numberOfLines={2}>
                  {method.type}
                </Text>
              </Card>
            </View>
          ))
        )}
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
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.md,
  },
  heroSubtitle: {
    fontSize: 14,
    color: colors.textMid,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 20,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    color: colors.textMid,
  },
  emptyTitle: {
    marginTop: spacing.md,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textMid,
  },
  transferList: {
    padding: spacing.md,
    gap: spacing.md,
  },
  transferCard: {
    padding: spacing.md,
  },
  transferCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timingBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#10B98140',
  },
  timingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  transferTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  transferDesc: {
    fontSize: 13,
    color: colors.textMid,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
});
