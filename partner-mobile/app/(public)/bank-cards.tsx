import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { fetchBankCards, fetchBanks } from '../../services/application.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

// Deterministic brand accents assigned per bank (banks come from the API).
const BANK_COLORS = ['#1E40AF', '#004C8F', '#B91C1C', '#831843', '#DC2626', '#7C2D12'];

export default function BankCardsShowcaseScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const params = useLocalSearchParams<{ bankSlug?: string }>();
  const [banks, setBanks] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cards, setCards] = useState<any[]>([]);

  // Load the real, active bank list once, honouring the requested slug if any.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchBanks();
        const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
        if (cancelled) return;
        setBanks(list);
        if (list.length > 0) {
          const preferred = params.bankSlug
            ? list.find(
                (b: any) =>
                  String(b.short_code || '').toLowerCase() === String(params.bankSlug).toLowerCase()
              )
            : null;
          setSelectedBankId((preferred || list[0]).id);
        }
      } catch (err: any) {
        console.warn('Failed to load banks:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.bankSlug]);

  const loadCards = useCallback(async () => {
    if (!selectedBankId) return;
    try {
      setLoading(true);
      const res = await fetchBankCards(selectedBankId);
      const list = Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.products)
        ? res.products
        : Array.isArray(res)
        ? res
        : [];
      setCards(list);
    } catch (err: any) {
      console.warn('Failed to load bank cards:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedBankId]);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  const onRefresh = () => {
    setRefreshing(true);
    loadCards();
  };

  const activeIndex = Math.max(
    0,
    banks.findIndex((b) => b.id === selectedBankId)
  );
  const activeBankObj = banks[activeIndex] || { id: '', name: 'Bank', short_code: '' };
  const activeColor = BANK_COLORS[activeIndex % BANK_COLORS.length];

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: activeColor }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('bank_cards.bank_showcase','BANK SHOWCASE')} </Text>
          <Text style={styles.headerTitle}>{activeBankObj.name} Portfolio</Text>
        </View>
      </View>

      {/* Bank Selector Horizontal Scroll */}
      <View style={styles.bankScrollWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bankScroll}>
          {banks.map((b, index) => (
            <TouchableOpacity
              key={b.id}
              style={[
                styles.bankPill,
                selectedBankId === b.id && {
                  backgroundColor: BANK_COLORS[index % BANK_COLORS.length],
                  borderColor: BANK_COLORS[index % BANK_COLORS.length],
                },
              ]}
              onPress={() => setSelectedBankId(b.id)}
            >
              <Text style={[styles.bankPillText, selectedBankId === b.id && styles.activeBankPillText]}>
                {b.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Cards List */}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading {activeBankObj.name} credit cards...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.contentList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {cards.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Icon name="credit-card" size={48} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{i18n.t('bank_cards.no_cards_available','No Cards Available')} </Text>
              <Text style={styles.emptyDesc}>Check back soon for new offers from {activeBankObj.name}.</Text>
            </View>
          ) : (
            cards.map((card) => (
              <Card key={card.id} style={styles.cardCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{card.name || card.title}</Text>
                    <Text style={styles.cardCategory}>
                      {card.category || 'Lifestyle / Rewards Credit Card'}
                    </Text>
                  </View>
                  <View style={styles.feeBadge}>
                    <Text style={styles.feeText}>
                      {card.annual_fee === 0 || card.is_ltf ? 'LIFETIME FREE' : `₹${card.annual_fee || 499}/yr`}
                    </Text>
                  </View>
                </View>

                {card.benefits && (
                  <Text style={styles.benefitsText} numberOfLines={2}>
                    {card.benefits}
                  </Text>
                )}

                <View style={styles.cardFooter}>
                  <TouchableOpacity
                    style={styles.detailBtn}
                    onPress={() =>
                      router.push({
                        pathname: '/(public)/card-benefits' as any,
                        params: { bankId: selectedBankId, cardId: card.id },
                      })
                    }
                  >
                    <Text style={styles.detailBtnText}>{i18n.t('bank_cards.view_features','View Features')} </Text>
                  </TouchableOpacity>

                  <Button
                    title={i18n.t('bank_cards.apply_now','Apply Now')}
                    onPress={() =>
                      router.push({
                        pathname: '/(public)/apply' as any,
                        params: { productId: card.id, productName: card.name },
                      })
                    }
                    style={{ flex: 1 }}
                  />
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl + 8,
    paddingBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    marginRight: spacing.md,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: '#E0E7FF',
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#fff',
  },
  bankScrollWrap: {
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  bankScroll: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  bankPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.bgTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bankPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeBankPillText: {
    color: '#fff',
    fontWeight: '700',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: 13,
    color: colors.textMid,
  },
  contentList: {
    flex: 1,
    padding: spacing.md,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
  },
  cardCard: {
    padding: spacing.md,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  cardCategory: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  feeBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  feeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#10B981',
  },
  benefitsText: {
    fontSize: 12,
    color: colors.textMid,
    marginTop: spacing.sm,
    lineHeight: 16,
  },
  cardFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    alignItems: 'center',
  },
  detailBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgTertiary,
  },
  detailBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
  },
});
