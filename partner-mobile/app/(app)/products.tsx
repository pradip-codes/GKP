import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Share,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Image,
  Modal,
  ScrollView,
  Dimensions,
  Keyboard,
  BackHandler,
} from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { ThemeToggle } from '../../components/ThemeToggle';
import { ProductGroupGrid } from '../../components/ProductGroupGrid';
import { GROUP_PAGES, companyKey, groupByCompany, isOfType, typeName } from '../../utils/productGroups';
import {
  fetchProductsList,
  fetchEmployeeProducts,
  generatePartnerShareLink,
} from '../../services/partner.service';
import { resolveMediaUrl } from '../../services/messenger.service';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { getDisplayPayoutValue } from '../../utils/employeeIncentive';

// Mirrors the website PartnerProducts category grouping (loc_eoc variants → loan_on_credit_card)
const CATEGORY_GROUPS: Record<string, string> = {
  credit_card: 'credit_card',
  card: 'credit_card',
  co_branded_card: 'credit_card',
  fd_card: 'credit_card',
  loan_on_credit_card: 'loan_on_credit_card',
  loc_eoc: 'loan_on_credit_card',
  loc: 'loan_on_credit_card',
  card_on_loan: 'loan_on_credit_card',
  eoc: 'smart_emi',
  smart_emi: 'smart_emi',
  loans: 'loans',
  personal_loan: 'loans',
  loan: 'loans',
  home_loan: 'loans',
  business_loan: 'loans',
  instant_loan: 'loans',
  used_car_loan: 'loans',
  education_loan: 'loans',
  gold_loan: 'loans',
  lac: 'loans',
  loan_against_property: 'loans',
  car_loan: 'loans',
  vehicle_loan: 'loans',
  insurance: 'insurance',
  health_insurance: 'insurance',
  life_insurance: 'insurance',
  general_insurance: 'insurance',
  term_insurance: 'insurance',
  motor_insurance: 'insurance',
  car_insurance: 'insurance',
};

const CATEGORY_LABELS: Record<string, string> = {
  all: 'All Products',
  credit_card: 'Credit Cards',
  loan_on_credit_card: 'Loan on Credit Card',
  smart_emi: 'Smart EMI',
  loans: 'Loans',
  insurance: 'Insurance',
};

const categoryGroupOf = (cat?: string) => {
  const c = String(cat || '').toLowerCase().trim();
  return CATEGORY_GROUPS[c] || c || 'all';
};

const rawCategory = (p: any) => String(p.category || p.product_category || '').toLowerCase().trim();

// EOC products share the loc_eoc category; only their sub_category marks them as Smart EMI
const productGroupOf = (p: any) => {
  const isEoc = /^eoc$|smart.*emi/i.test(String(p.sub_category || '').trim());
  return rawCategory(p) === 'loc_eoc' && isEoc ? 'smart_emi' : categoryGroupOf(rawCategory(p));
};

const categoryLabel = (group: string) =>
  CATEGORY_LABELS[group] ||
  group.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());

const getName = (p: any) => p.name || p.product_name || 'Product';
const getBank = (p: any) => p.bank_name || p.bank_code || p.bank || 'Bank';
const getPayout = (p: any) =>
  Number(p.commission_value ?? p.base_incentive ?? p.commission_amount ?? p.payout ?? p.commission ?? 0) || 0;
const getImage = (p: any) =>
  resolveMediaUrl(p.image_url || p.logo || p.image || p.bank_logo || p.card_image);

const getFeatures = (p: any): string[] => {
  const raw =
    (Array.isArray(p.features) && p.features) ||
    (Array.isArray(p.features_list) && p.features_list) ||
    (Array.isArray(p.key_features) && p.key_features) ||
    (Array.isArray(p.benefits) && p.benefits) ||
    (Array.isArray(p.benefits_list) && p.benefits_list) ||
    null;
  if (raw && raw.length) {
    return raw
      .map((f: any) => (typeof f === 'string' ? f : f?.title || f?.label || f?.description || ''))
      .filter(Boolean)
      .slice(0, 3);
  }
  const desc = String(p.description || '');
  if (desc.includes('•')) {
    return desc.split('•').map((s) => s.trim()).filter(Boolean).slice(0, 3);
  }
  return desc ? [desc] : [];
};

export default function ProductsScreen() {
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const { category, company, type } = useLocalSearchParams<{ category?: string; company?: string; type?: string }>();
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Website-style filters
  const [search, setSearch] = useState('');
  // The route decides the category, so every link here (View All, cards, bottom bar) opens the right list
  const activeCategory = categoryGroupOf(category);
  const setActiveCategory = (group: string) => router.setParams({ category: group, company: undefined, type: undefined });
  const [activeBank, setActiveBank] = useState<string>('All Banks');
  const [sortBy, setSortBy] = useState<'featured' | 'payout' | 'name'>('featured');

  // Cards, loans and insurance start with tiles; the route holds the company or product type that was opened
  const groupPage = GROUP_PAGES[activeCategory];
  const openGroup = groupPage ? company || type : undefined;
  const showTiles = !!groupPage && !openGroup;
  const openGroupList = (kind: 'company' | 'type', key: string) => {
    setSearch('');
    setActiveBank('All Banks');
    router.setParams({ company: undefined, type: undefined, [kind]: key });
  };
  const closeGroupList = useCallback(() => {
    setSearch('');
    setActiveBank('All Banks');
    router.setParams({ company: undefined, type: undefined });
  }, [router]);

  // Android back returns to the tiles first
  useFocusEffect(useCallback(() => {
    if (!openGroup) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeGroupList(); return true; });
    return () => sub.remove();
  }, [openGroup, closeGroupList]));

  // Compare (up to 2) + benefits modal state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [benefitsProduct, setBenefitsProduct] = useState<any | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  const isEmployee = user?.role === 'TEAM_MEMBER' || user?.role === 'EMPLOYEE';
  const isPartnerPanel = user?.role === 'PARTNER' || user?.role === 'TEAM_MEMBER';
  // Employees see a flat ₹200 incentive on credit card / co-brand card products (website parity)
  const isEmployeeView = user?.role === 'EMPLOYEE';
  const payoutOf = useCallback((p: any) => getDisplayPayoutValue(p, isEmployeeView, getPayout(p)), [isEmployeeView]);

  const loadProducts = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      // Fetch the full catalog once — filtering is client-side like the website
      const res = isEmployee
        ? await fetchEmployeeProducts()
        : await fetchProductsList({ is_active: 'true', limit: 1000 });
      const list = Array.isArray(res) ? res : res?.data || res?.products || [];
      setProducts(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load products list');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isEmployee]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  // Unique category chips present in the catalog
  const categoryChips = useMemo(() => {
    const groups = new Set<string>();
    products.forEach((p) => groups.add(productGroupOf(p)));
    // Always include the deep-linked group even if catalog is still loading
    if (activeCategory !== 'all') groups.add(activeCategory);
    const ordered = ['credit_card', 'loan_on_credit_card', 'smart_emi', 'loans', 'insurance'];
    const rest = Array.from(groups).filter((g) => g !== 'all' && !ordered.includes(g)).sort();
    return ['all', ...ordered.filter((g) => groups.has(g)), ...rest];
  }, [products, activeCategory]);

  // Unique bank chips
  const bankChips = useMemo(() => {
    const banks = new Set<string>();
    products.forEach((p) => {
      const b = getBank(p);
      if (b && b !== 'Bank') banks.add(b);
    });
    return ['All Banks', ...Array.from(banks).sort((a, b) => a.localeCompare(b))];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = products.filter((p) => {
      if (activeCategory !== 'all' && productGroupOf(p) !== activeCategory) return false;
      if (groupPage && company && companyKey(activeCategory, p) !== company) return false;
      if (groupPage && !company && type && !isOfType(activeCategory, p, type)) return false;
      if (!showTiles && activeBank !== 'All Banks') {
        const b = String(getBank(p)).toLowerCase();
        const sel = activeBank.toLowerCase();
        if (!(b === sel || b.includes(sel) || sel.includes(b))) return false;
      }
      if (q) {
        const hay = `${getName(p)} ${getBank(p)} ${p.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'payout') {
      list = [...list].sort((a, b) => payoutOf(b) - payoutOf(a));
    } else if (sortBy === 'name') {
      list = [...list].sort((a, b) => getName(a).localeCompare(getName(b)));
    }
    return list;
  }, [products, search, activeCategory, activeBank, sortBy, payoutOf, groupPage, showTiles, company, type]);

  const handleShareProduct = async (item: any) => {
    try {
      let shareUrl = item.referral_url || item.share_url;
      if (!shareUrl && !isEmployee) {
        const genRes = await generatePartnerShareLink(item.id || item.product_id);
        if (genRes?.success && genRes.shareUrl) shareUrl = genRes.shareUrl;
      }
      if (!shareUrl) shareUrl = `https://gharkapaisa.in/apply/${item.id || item.product_id}`;
      await Share.share({
        title: getName(item),
        message: `Apply for ${getName(item)} on GharKaPaisa: ${shareUrl}`,
        url: shareUrl,
      });
    } catch {
      Alert.alert(i18n.t('app_app_products.alert_share','Share'), i18n.t('app_app_products.alertmsg_could_not_open_share_dialog','Could not open share dialog.'));
    }
  };

  const toggleCompare = (item: any) => {
    const id = String(item.id || item.product_id);
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) {
        Alert.alert(i18n.t('app_app_products.alert_compare','Compare'), i18n.t('app_app_products.alertmsg_you_can_select_up_to_2_product','You can select up to 2 products to compare.'));
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleApply = (item: any) => {
    const pId = item.id || item.product_id;
    router.push(`/add-lead?product_id=${pId}` as any);
  };

  const renderProductCard = ({ item }: { item: any }) => {
    const pId = String(item.id || item.product_id || '');
    const name = getName(item);
    const payout = payoutOf(item);
    const imgUri = getImage(item);
    const features = getFeatures(item).slice(0, 3);
    const isComparing = compareIds.includes(pId);

    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: isDark ? colors.card : '#FFFFFF',
            borderColor: isComparing ? colors.primary : colors.border,
            borderWidth: isComparing ? 2 : 1,
          },
        ]}
      >
        {/* Compact header — photo + name only */}
        <View style={styles.cardHeader}>
          <View style={[styles.logoBox, { backgroundColor: colors.bgTertiary || colors.bg, borderColor: colors.border }]}>
            {imgUri ? (
              <Image source={{ uri: imgUri }} style={styles.logoImg} resizeMode="contain" />
            ) : (
              <Icon name="card" size={20} color={colors.primary} />
            )}
          </View>
          <Text style={[styles.productTitle, { color: colors.text }]} numberOfLines={2}>
            {name}
          </Text>
        </View>

        {/* Top 3 features */}
        {features.length > 0 && (
          <View style={styles.featuresWrap}>
            {features.map((f, i) => (
              <View key={i} style={styles.featureRow}>
                <Icon name="check-circle" size={12} color="#059669" />
                <Text style={[styles.featureText, { color: colors.textMid }]} numberOfLines={1}>
                  {f}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Payout */}
        <View style={styles.payoutRow}>
          <Text style={[styles.payoutLabel, { color: colors.textLight }]}>
            {isEmployee ? 'INCENTIVES' : 'PARTNER PAYOUT'}
          </Text>
          <Text style={[styles.payoutValue, { color: '#059669' }]}>
            ₹{payout.toLocaleString('en-IN')}
          </Text>
        </View>

        {/* 4 compact action buttons */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionBtnOutline, { borderColor: colors.border }]}
            onPress={() => handleShareProduct(item)}
            activeOpacity={0.8}
          >
            <Icon name="share-2" size={12} color={colors.text} />
            <Text style={[styles.actionBtnText, { color: colors.text }]} numberOfLines={1}>{i18n.t('products.share','Share')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.actionBtnOutline,
              { borderColor: isComparing ? colors.primary : colors.border },
              isComparing && { backgroundColor: colors.primary },
            ]}
            onPress={() => toggleCompare(item)}
            activeOpacity={0.8}
          >
            <Icon name="swap-vertical" size={12} color={isComparing ? '#FFFFFF' : colors.primary} />
            <Text style={[styles.actionBtnText, { color: isComparing ? '#FFFFFF' : colors.primary }]} numberOfLines={1}>
              {i18n.t('products.compare','Compare')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionBtnOutline, { borderColor: colors.border }]}
            onPress={() => setBenefitsProduct(item)}
            activeOpacity={0.8}
          >
            <Icon name="gift" size={12} color={colors.textMid || colors.textLight} />
            <Text style={[styles.actionBtnText, { color: colors.textMid || colors.textLight }]} numberOfLines={1}>{i18n.t('products.benefits','Benefits')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionBtnPrimary, { backgroundColor: colors.primary }]}
            onPress={() => handleApply(item)}
            activeOpacity={0.85}
          >
            <Text style={styles.actionBtnPrimaryText} numberOfLines={1}>{i18n.t('products.apply','Apply')}</Text>
            <Icon name="chevron-right" size={13} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const groupProducts = useMemo(() => products.filter((p) => productGroupOf(p) === activeCategory), [products, activeCategory]);
  const groupTitle = company
    ? groupByCompany(activeCategory, groupProducts).find((t) => t.key === company)?.name || groupPage?.title
    : typeName(activeCategory, type || '') || groupPage?.title;

  const compareProducts = products.filter((p) =>
    compareIds.includes(String(p.id || p.product_id))
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: isDark ? colors.card : '#FFFFFF' }]}>
        {!!openGroup && (
          <TouchableOpacity onPress={closeGroupList} hitSlop={8} style={{ padding: 6, marginRight: 8 }} accessibilityRole="button" accessibilityLabel={`Back to ${groupPage?.title}`}>
            <Icon name="chevron-left" size={22} color={colors.text} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={[styles.title, { color: colors.text }]}>
            {openGroup ? groupTitle : showTiles ? groupPage.title : activeCategory !== 'all' ? `${categoryLabel(activeCategory)} Products` : 'Products Catalog'}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textLight }]}>
            {showTiles ? groupPage.hint : `${filteredProducts.length} products • Share links & punch leads`}
          </Text>
        </View>
        {!isPartnerPanel && <ThemeToggle size="sm" />}
      </View>

      {/* Search + Filter */}
      <View style={styles.searchWrap}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={[styles.searchBar, { backgroundColor: isDark ? colors.card : '#F3F4F6', borderColor: colors.border, flex: 1 }]}>
            <Icon name="search" size={17} color={colors.textLight} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder={i18n.t('products.search_products_or_banks','Search products or banks...')}
              placeholderTextColor={colors.textLight}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Icon name="x" size={15} color={colors.textLight} />
              </TouchableOpacity>
            )}
          </View>
          {!showTiles && (
          <TouchableOpacity
            style={[
              styles.filterBtn,
              {
                backgroundColor: (activeBank !== 'All Banks' || sortBy !== 'featured') ? colors.primary : (isDark ? colors.card : '#F3F4F6'),
                borderColor: (activeBank !== 'All Banks' || sortBy !== 'featured') ? colors.primary : colors.border,
              },
            ]}
            onPress={() => setFilterOpen(true)}
            activeOpacity={0.8}
            accessibilityLabel="Open filters"
          >
            <Icon name="options" size={17} color={(activeBank !== 'All Banks' || sortBy !== 'featured') ? '#FFFFFF' : colors.text} />
          </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Category chips */}
      <View style={styles.chipsWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
          {categoryChips.map((g) => {
            const active = activeCategory === g;
            return (
              <TouchableOpacity
                key={g}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : isDark ? colors.card : '#FFFFFF',
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setActiveCategory(g)}
              >
                <Text style={[styles.chipText, { color: active ? '#FFFFFF' : colors.text }]}>
                  {categoryLabel(g)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textLight }]}>{i18n.t('products.loading_products','Loading products...')} </Text>
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Icon name="alert-circle" size={40} color={colors.error} />
          <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          <TouchableOpacity onPress={() => loadProducts()} style={[styles.retryBtn, { backgroundColor: colors.primary }]}>
            <Text style={styles.retryBtnText}>{i18n.t('products.retry','Retry')} </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          // On the tiles page, products are listed only while searching
          data={showTiles && !search.trim() ? [] : filteredProducts}
          ListHeaderComponent={showTiles ? (
            <View>
              <ProductGroupGrid key={activeCategory} group={activeCategory} products={groupProducts} search={search} onOpen={openGroupList} />
              {!!search.trim() && filteredProducts.length > 0 && (
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginBottom: 10 }}>Matching Products ({filteredProducts.length})</Text>
              )}
            </View>
          ) : undefined}
          keyExtractor={(item, index) => String(item.id || item.product_id || index)}
          renderItem={renderProductCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadProducts(true)} colors={[colors.primary]} />
          }
          ListEmptyComponent={showTiles ? undefined : (
            <View style={styles.emptyBox}>
              <Icon name="search" size={30} color={colors.textLight} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>{i18n.t('products.no_products_found','No products found')} </Text>
              <Text style={[styles.emptyText, { color: colors.textLight }]}>
                Try adjusting your filters or search terms.
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setActiveCategory('all');
                  setActiveBank('All Banks');
                  setSearch('');
                }}
              >
                <Text style={[styles.clearFiltersText, { color: colors.primary }]}>{i18n.t('products.clear_all_filters','Clear all filters')} </Text>
              </TouchableOpacity>
            </View>
          )}
          ListFooterComponent={compareIds.length > 0 ? (
            <View style={[styles.compareBarWrap, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.compareBarTop}>
                <Text style={[styles.compareBarTitle, { color: colors.textLight }]}>
                  {i18n.t('products.comparing','Comparing')} ({compareIds.length}/2)
                </Text>
                <TouchableOpacity onPress={() => setCompareIds([])} hitSlop={8}>
                  <Icon name="x" size={16} color={colors.textLight} />
                </TouchableOpacity>
              </View>
              <View style={styles.compareBarNames}>
                {compareIds.map((id) => {
                  const p = products.find((x) => String(x.id || x.product_id) === id);
                  return (
                    <View key={id} style={[styles.compareChip, { backgroundColor: colors.primary + '12', borderColor: colors.primary }]}>
                      <Text style={[styles.compareChipText, { color: colors.primary }]} numberOfLines={1}>
                        {p ? getName(p) : id}
                      </Text>
                    </View>
                  );
                })}
                {compareIds.length < 2 && (
                  <Text style={[styles.compareHint, { color: colors.textLight }]}>
                    {i18n.t('products.select_one_more','Select 1 more to compare')}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                style={[styles.compareBar, { backgroundColor: compareIds.length === 2 ? colors.primary : colors.primary + '55' }]}
                onPress={() => compareIds.length === 2 && setCompareOpen(true)}
                activeOpacity={0.9}
                disabled={compareIds.length !== 2}
              >
                <Icon name="swap-vertical" size={16} color="#FFFFFF" />
                <Text style={styles.compareBarText}>
                  {compareIds.length === 2
                    ? i18n.t('products.compare_2_products', 'Compare 2 Products')
                    : `${compareIds.length}/2 ${i18n.t('products.selected','selected')}`}
                </Text>
              </TouchableOpacity>
            </View>
          ) : undefined}
        />
      )}

      {/* Compare modal */}
      <Modal visible={compareOpen} transparent animationType="slide" onRequestClose={() => setCompareOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? colors.card : '#FFFFFF' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{i18n.t('products.compare_products','Compare Products')} </Text>
              <TouchableOpacity onPress={() => setCompareOpen(false)}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            {/* Selected products with remove buttons */}
            <View style={styles.compareSelRow}>
              {compareProducts.map((p) => {
                const id = String(p.id || p.product_id);
                return (
                  <View key={id} style={[styles.compareSelChip, { backgroundColor: colors.primary + '12', borderColor: colors.primary }]}>
                    <Text style={[styles.compareSelChipText, { color: colors.primary }]} numberOfLines={1}>
                      {getName(p)}
                    </Text>
                    <TouchableOpacity onPress={() => setCompareIds((prev) => prev.filter((x) => x !== id))} hitSlop={6}>
                      <Icon name="x" size={12} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View>
                <View style={styles.compareRow}>
                  <Text style={[styles.compareCellLabel, { color: colors.textLight }]}>{i18n.t('products.product','Product')} </Text>
                  {compareProducts.map((p) => (
                    <Text key={String(p.id)} style={[styles.compareCell, styles.compareCellValue, { color: colors.text }]} numberOfLines={2}>
                      {getName(p)}
                    </Text>
                  ))}
                </View>
                <View style={styles.compareRow}>
                  <Text style={[styles.compareCellLabel, { color: colors.textLight }]}>{i18n.t('products.bank','Bank')} </Text>
                  {compareProducts.map((p) => (
                    <Text key={String(p.id)} style={[styles.compareCell, styles.compareCellValue, { color: colors.text }]}>
                      {getBank(p)}
                    </Text>
                  ))}
                </View>
                <View style={styles.compareRow}>
                  <Text style={[styles.compareCellLabel, { color: colors.textLight }]}>{i18n.t('products.category','Category')} </Text>
                  {compareProducts.map((p) => (
                    <Text key={String(p.id)} style={[styles.compareCell, styles.compareCellValue, { color: colors.text }]}>
                      {categoryLabel(productGroupOf(p))}
                    </Text>
                  ))}
                </View>
                <View style={styles.compareRow}>
                  <Text style={[styles.compareCellLabel, { color: colors.textLight }]}>{i18n.t('products.payout','Payout')} </Text>
                  {compareProducts.map((p) => (
                    <Text key={String(p.id)} style={[styles.compareCell, styles.compareCellValue, { color: '#059669' }]}>
                      ₹{payoutOf(p).toLocaleString('en-IN')}
                    </Text>
                  ))}
                </View>
                <View style={styles.compareRow}>
                  <Text style={[styles.compareCellLabel, { color: colors.textLight }]}>{i18n.t('products.top_feature','Top Feature')} </Text>
                  {compareProducts.map((p) => (
                    <Text key={String(p.id)} style={[styles.compareCell, styles.compareCellValue, { color: colors.text }]} numberOfLines={2}>
                      {getFeatures(p)[0] || '—'}
                    </Text>
                  ))}
                </View>
              </View>
            </ScrollView>
            <View style={styles.modalActions}>
              {compareProducts.map((p) => (
                <TouchableOpacity
                  key={String(p.id)}
                  style={[styles.modalApplyBtn, { backgroundColor: colors.primary }]}
                  onPress={() => {
                    setCompareOpen(false);
                    handleApply(p);
                  }}
                >
                  <Text style={styles.modalApplyText}>Apply: {getName(p).slice(0, 18)}{getName(p).length > 18 ? '…' : ''}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[styles.modalClearBtn, { borderColor: colors.border }]}
                onPress={() => { setCompareIds([]); setCompareOpen(false); }}
              >
                <Icon name="x-circle" size={14} color={colors.textLight} />
                <Text style={[styles.modalClearText, { color: colors.textLight }]}>{i18n.t('products.clear','Clear')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Filter popup */}
      <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? colors.card : '#FFFFFF' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{i18n.t('products.filters','Filters')}</Text>
              <TouchableOpacity onPress={() => setFilterOpen(false)}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.5 }}>
              {/* Bank filter */}
              <Text style={[styles.filterLabel, { color: colors.textLight }]}>{i18n.t('products.bank','Bank')}</Text>
              <View style={styles.filterChipsWrap}>
                {bankChips.map((b) => {
                  const active = activeBank === b;
                  return (
                    <TouchableOpacity
                      key={b}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? colors.primary : (isDark ? colors.bg : '#F3F4F6'),
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => setActiveBank(b)}
                    >
                      <Text style={[styles.filterChipText, { color: active ? '#FFFFFF' : colors.text }]} numberOfLines={1}>
                        {b}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {/* Sort filter */}
              <Text style={[styles.filterLabel, { color: colors.textLight, marginTop: 16 }]}>{i18n.t('products.sort_by','Sort By')}</Text>
              <View style={styles.filterChipsWrap}>
                {([
                  ['featured', 'Featured'],
                  ['payout', 'Payout: High → Low'],
                  ['name', 'Name A–Z'],
                ] as const).map(([key, label]) => {
                  const active = sortBy === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? colors.primary : (isDark ? colors.bg : '#F3F4F6'),
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => setSortBy(key)}
                    >
                      <Text style={[styles.filterChipText, { color: active ? '#FFFFFF' : colors.text }]} numberOfLines={1}>
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalClearBtn, { borderColor: colors.border, flex: 1 }]}
                onPress={() => { setActiveBank('All Banks'); setSortBy('featured'); }}
              >
                <Icon name="refresh-ccw" size={14} color={colors.textLight} />
                <Text style={[styles.modalClearText, { color: colors.textLight }]}>{i18n.t('products.reset','Reset')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalApplyBtn, { backgroundColor: colors.primary, flex: 1 }]}
                onPress={() => { Keyboard.dismiss(); setFilterOpen(false); }}
              >
                <Text style={styles.modalApplyText}>{i18n.t('products.apply','Apply')} ({filteredProducts.length})</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Benefits modal */}
      <Modal visible={!!benefitsProduct} transparent animationType="slide" onRequestClose={() => setBenefitsProduct(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? colors.card : '#FFFFFF' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]} numberOfLines={1}>
                {benefitsProduct ? getName(benefitsProduct) : ''}
              </Text>
              <TouchableOpacity onPress={() => setBenefitsProduct(null)}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.55 }}>
              {(benefitsProduct?.benefits_list || benefitsProduct?.benefits || getFeatures(benefitsProduct || {}) || []).length > 0 ? (
                (benefitsProduct?.benefits_list || benefitsProduct?.benefits || getFeatures(benefitsProduct || {})).map((b: any, i: number) => {
                  const text = typeof b === 'string' ? b : b?.title || b?.description || b?.label || '';
                  return text ? (
                    <View key={i} style={styles.benefitRow}>
                      <Icon name="check-circle" size={15} color="#059669" />
                      <Text style={[styles.benefitText, { color: colors.text }]}>{text}</Text>
                    </View>
                  ) : null;
                })
              ) : (
                <Text style={[styles.benefitText, { color: colors.textLight }]}>
                  {benefitsProduct?.description || 'No benefit details available for this product.'}
                </Text>
              )}
            </ScrollView>
            <TouchableOpacity
              style={[styles.modalApplyBtn, { backgroundColor: colors.primary, marginTop: 12 }]}
              onPress={() => {
                const p = benefitsProduct;
                setBenefitsProduct(null);
                if (p) handleApply(p);
              }}
            >
              <Text style={styles.modalApplyText}>{i18n.t('products.apply_now','Apply Now')} </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    backgroundColor: '#FFFFFF',
  },
  title: { fontSize: typography.sizes.lg, fontWeight: '800', color: '#1E293B' },
  subtitle: { fontSize: typography.sizes.xs, color: '#64748B', marginTop: 2 },
  searchWrap: { paddingHorizontal: spacing.md, paddingTop: 12, paddingBottom: 8 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#F3F4F6',
  },
  searchInput: { flex: 1, fontSize: 13, marginLeft: 8, color: '#0F172A' },
  chipsWrap: { marginBottom: 6 },
  chipsScroll: { paddingHorizontal: spacing.md, gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  sortRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  sortChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sortChipText: { fontSize: 11, fontWeight: '700', color: '#64748B' },
  filterBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  filterChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
  },
  filterChipText: { fontSize: 11.5, fontWeight: '700' },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.md },
  loadingText: { marginTop: 10, fontSize: typography.sizes.sm },
  errorText: { marginTop: 10, fontSize: typography.sizes.sm, textAlign: 'center' },
  retryBtn: { marginTop: 14, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 8 },
  retryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  listContent: { padding: spacing.md, paddingBottom: 40 },
  card: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  logoBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: { width: '100%', height: '100%', padding: 3 },
  productTitle: { flex: 1, fontSize: 14, fontWeight: '800', color: '#0F172A', lineHeight: 19 },
  featuresWrap: { gap: 3, marginBottom: 8 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  featureText: { flex: 1, fontSize: 11, fontWeight: '600', color: '#475569' },
  payoutRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  payoutLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  payoutValue: { fontSize: 18, fontWeight: '800', color: '#059669' },
  actionRow: { flexDirection: 'row', gap: 5 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  actionBtnOutline: { borderColor: '#E2E8F0', backgroundColor: 'transparent' },
  actionBtnPrimary: { flex: 1.4, borderWidth: 0 },
  actionBtnText: { fontSize: 10.5, fontWeight: '700' },
  actionBtnPrimaryText: { fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' },
  emptyBox: { alignItems: 'center', paddingVertical: 50, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A', marginTop: 12, marginBottom: 4 },
  emptyText: { fontSize: 12.5, color: '#64748B', textAlign: 'center' },
  clearFiltersText: { fontSize: 13, fontWeight: '700', marginTop: 14 },
  compareBarWrap: {
    margin: spacing.md,
    marginTop: 4,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  compareBarTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  compareBarTitle: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  compareBarNames: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  compareChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    maxWidth: 200,
  },
  compareChipText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  compareHint: { fontSize: 11, fontWeight: '600' },
  compareBar: {
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  compareBarText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  compareSelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  compareSelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    maxWidth: 220,
  },
  compareSelChipText: { fontSize: 11.5, fontWeight: '700', flexShrink: 1 },
  modalClearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  modalClearText: { fontSize: 12.5, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    maxHeight: '80%',
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A', flex: 1, marginRight: 10 },
  compareRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12, minWidth: 260 },
  compareCellLabel: {
    width: 90,
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    textTransform: 'uppercase',
    paddingTop: 2,
  },
  compareCell: { width: 150, fontSize: 12, fontWeight: '600', color: '#1E293B', paddingHorizontal: 6 },
  compareCellValue: { fontWeight: '700' },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  modalApplyBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    backgroundColor: colors.primary,
  },
  modalApplyText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  benefitRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  benefitText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#1E293B', lineHeight: 19 },
});
