import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { fetchCardBenefits } from '../../services/application.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function CardBenefitsScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ cardId?: string; bankId?: string }>();
  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState<any>(null);

  useEffect(() => {
    if (params.cardId) {
      loadDetails();
    }
  }, [params.cardId]);

  const loadDetails = async () => {
    try {
      setLoading(true);
      const res = await fetchCardBenefits(params.cardId || '');
      setProduct(res?.data || res?.product || res);
    } catch (err: any) {
      console.warn('Failed to load card benefits:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.inner}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerSubtitle, { color: colors.textMid }]}>{i18n.t('card_benefits.product_specification','PRODUCT SPECIFICATION')} </Text>
          <Text style={[styles.headerTitle, { color: colors.text }]}>{i18n.t('card_benefits.card_benefits_features','Card Benefits & Features')} </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.teal} />
          <Text style={[styles.loadingText, { color: colors.textMid }]}>{i18n.t('card_benefits.fetching_card_breakdown','Fetching card breakdown...')} </Text>
        </View>
      ) : (
        <>
          {/* Main Card Overview */}
          <Card style={[styles.mainCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.cardName, { color: colors.text }]}>{product?.name || 'Premium Credit Card'}</Text>
            <Text style={[styles.bankName, { color: colors.textMid }]}>{product?.bank_name || 'Partnered Bank'}</Text>

            <View style={styles.feeRow}>
              <View style={[styles.feeBox, { backgroundColor: colors.bgTertiary, borderColor: colors.border, borderWidth: 1 }]}>
                <Text style={[styles.feeLabel, { color: colors.textMid }]}>{i18n.t('card_benefits.joining_fee','Joining Fee')} </Text>
                <Text style={[styles.feeValue, { color: colors.teal }]}>
                  {product?.joining_fee === 0 || product?.is_ltf ? 'FREE' : `₹${product?.joining_fee || 500}`}
                </Text>
              </View>
              <View style={[styles.feeBox, { backgroundColor: colors.bgTertiary, borderColor: colors.border, borderWidth: 1 }]}>
                <Text style={[styles.feeLabel, { color: colors.textMid }]}>{i18n.t('card_benefits.annual_fee','Annual Fee')} </Text>
                <Text style={[styles.feeValue, { color: colors.teal }]}>
                  {product?.annual_fee === 0 || product?.is_ltf ? 'LIFETIME FREE' : `₹${product?.annual_fee || 500}/yr`}
                </Text>
              </View>
            </View>
          </Card>

          {/* Key Benefits List */}
          <Card style={[styles.mainCard, { backgroundColor: colors.card, borderColor: colors.border, marginTop: spacing.md }]}>
            <Text style={[styles.sectionHeading, { color: colors.text }]}>{i18n.t('card_benefits.reward_points_cashback','Reward Points & Cashback')} </Text>
            <View style={styles.benefitItem}>
              <Icon name="gift" size={18} color={colors.primary} />
              <Text style={[styles.benefitText, { color: colors.textMid }]}>
                {product?.reward_rate || 'Earn up to 5X reward points on online dining, grocery & utility spends.'}
              </Text>
            </View>
            <View style={styles.benefitItem}>
              <Icon name="zap" size={18} color={colors.warning} />
              <Text style={[styles.benefitText, { color: colors.textMid }]}>
                1% Fuel Surcharge waiver at all petrol pumps across India.
              </Text>
            </View>
            <View style={styles.benefitItem}>
              <Icon name="award" size={18} color={colors.teal} />
              <Text style={[styles.benefitText, { color: colors.textMid }]}>
                Complimentary domestic airport lounge access every quarter.
              </Text>
            </View>
          </Card>

          {/* Eligibility Criteria */}
          <Card style={[styles.mainCard, { backgroundColor: colors.card, borderColor: colors.border, marginTop: spacing.md }]}>
            <Text style={[styles.sectionHeading, { color: colors.text }]}>{i18n.t('card_benefits.eligibility_criteria','Eligibility Criteria')} </Text>
            <View style={[styles.criteriaRow, { borderBottomColor: colors.border }]}>
              <Text style={[styles.criteriaLabel, { color: colors.textMid }]}>{i18n.t('card_benefits.age_limit','Age Limit')} </Text>
              <Text style={[styles.criteriaValue, { color: colors.text }]}>{i18n.t('card_benefits.21_65_years','21 - 65 Years')} </Text>
            </View>
            <View style={[styles.criteriaRow, { borderBottomColor: colors.border }]}>
              <Text style={[styles.criteriaLabel, { color: colors.textMid }]}>{i18n.t('card_benefits.min_monthly_income','Min. Monthly Income')} </Text>
              <Text style={[styles.criteriaValue, { color: colors.text }]}>{i18n.t('card_benefits.25_000_month_salaried','₹25,000 / month (Salaried)')} </Text>
            </View>
            <View style={[styles.criteriaRow, { borderBottomColor: 'transparent' }]}>
              <Text style={[styles.criteriaLabel, { color: colors.textMid }]}>{i18n.t('card_benefits.required_cibil_score','Required CIBIL Score')} </Text>
              <Text style={[styles.criteriaValue, { color: colors.text }]}>{i18n.t('card_benefits.720_good_credit_history','720+ / Good credit history')} </Text>
            </View>
          </Card>

          <Button
            title={i18n.t('card_benefits.instant_apply_for_this_card','Instant Apply for this Card')}
            onPress={() =>
              router.push({
                pathname: '/(public)/apply' as any,
                params: { productId: product?.id || params.cardId, productName: product?.name },
              })
            }
            style={{ marginTop: spacing.lg, borderRadius: 8 }}
          />
        </>
      )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: spacing.md,
  },
  inner: {
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  centered: {
    alignItems: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: 13,
  },
  mainCard: {
    padding: spacing.lg,
    borderRadius: 8,
    borderWidth: 1,
  },
  cardName: {
    fontSize: 18,
    fontWeight: '900',
  },
  bankName: {
    fontSize: 12,
    marginTop: 2,
  },
  feeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  feeBox: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: 8,
  },
  feeLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  feeValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: spacing.sm,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  benefitText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  criteriaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  criteriaLabel: {
    fontSize: 12,
  },
  criteriaValue: {
    fontSize: 12,
    fontWeight: '700',
  },
});
