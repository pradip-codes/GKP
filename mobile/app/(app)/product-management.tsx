import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Alert, Modal, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface Product {
  id: string;
  name: string;
  category: string;
  sub_category?: string;
  bank_id?: string;
  bank_name?: string;
  annual_fee?: string;
  time_period?: string;
  commission_type?: string;
  commission_value?: number;
  status?: string;
  is_active: boolean;
  featured?: boolean;
  priority?: number;
  min_age?: number;
  max_age?: number;
  min_income?: number;
  features?: string;
  benefits?: string;
  eligibility_criteria?: string;
  documents_required?: string;
  fees_charges?: string;
  interest_rate?: string;
  processing_fee?: string;
  seo_title?: string;
  seo_description?: string;
  seo_keywords?: string;
  commission_enabled?: boolean;
  partner_share_value?: number;
  team_member_share_value?: number;
  min_commission?: number;
  max_commission?: number;
  public_visible?: boolean;
  partner_visible?: boolean;
  application_url?: string;
  partner_url?: string;
  apply_button_text?: string;
}

const PRODUCT_CATEGORIES = [
  { id: 'credit_card', label: 'Credit Cards' },
  { id: 'loc_eoc', label: 'LOC/EOC' },
  { id: 'personal_loan', label: 'Personal Loans' },
  { id: 'business_loan', label: 'Business Loans' },
  { id: 'home_loan', label: 'Home Loans' },
  { id: 'car_loan', label: 'Car Loans' },
  { id: 'gold_loan', label: 'Gold Loans' },
  { id: 'education_loan', label: 'Education Loans' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'health_insurance', label: 'Health Insurance' },
  { id: 'life_insurance', label: 'Life Insurance' },
  { id: 'motor_insurance', label: 'Motor Insurance' },
  { id: 'mutual_funds', label: 'Mutual Funds' },
  { id: 'demat_account', label: 'Demat Account' },
  { id: 'savings_account', label: 'Savings Account' },
  { id: 'fixed_deposit', label: 'Fixed Deposit' },
];

export default function ProductManagementScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [banks, setBanks] = useState<any[]>([]);
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [bankFilter, setBankFilter] = useState<string>('all');
  const [commissionFilter, setCommissionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [featuredFilter, setFeaturedFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(15);

  // Edit/Create modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<Partial<Product>>({});
  const [activeTab, setActiveTab] = useState<'core' | 'eligibility' | 'commission' | 'redirect' | 'seo'>('core');

  useEffect(() => {
    apiClient.get('/banks', { params: { status: 'all', limit: 100 } })
      .then((res) => setBanks(res.data?.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setPage(1);
    fetchProducts();
  }, [categoryFilter, bankFilter, commissionFilter, statusFilter, featuredFilter]);

  const fetchProducts = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const params: Record<string, string> = { limit: '250', is_active: 'all' };
      if (categoryFilter !== 'all') params.category = categoryFilter;
      if (bankFilter !== 'all') params.bank_id = bankFilter;
      if (commissionFilter !== 'all') params.commission_enabled = commissionFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (featuredFilter !== 'all') params.featured = featuredFilter;
      const response = await apiClient.get('/products', { params });
      setProducts(response.data?.data || []);
    } catch (error) {
      console.error('Failed to fetch products:', error);
      Alert.alert(i18n.t('app_app_product_management.alert_error','Error'), i18n.t('app_app_product_management.alertmsg_failed_to_load_products','Failed to load products'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleResetFilters = () => {
    setSearchText('');
    setCategoryFilter('all');
    setBankFilter('all');
    setCommissionFilter('all');
    setStatusFilter('all');
    setFeaturedFilter('all');
    setPage(1);
  };

  const handleToggleFeatured = async (product: Product) => {
    try {
      await apiClient.put(`/products/${product.id}`, { ...product, featured: !product.featured });
      fetchProducts(true);
    } catch {
      Alert.alert('Error', 'Failed to toggle featured status');
    }
  };

  const handleToggleActive = async (productId: string, currentStatus: boolean) => {
    try {
      await apiClient.patch(`/products/${productId}/status`, {
        id: productId,
        is_active: !currentStatus,
      });
      fetchProducts();
    } catch (error) {
      console.error('Failed to update product:', error);
      Alert.alert(i18n.t('app_app_product_management.alert_error','Error'), i18n.t('app_app_product_management.alertmsg_failed_to_update_product_statu','Failed to update product status'));
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    Alert.alert(
      'Confirm Delete',
      'Are you sure you want to delete this product?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiClient.delete(`/products/${productId}`);
              fetchProducts();
            } catch (error) {
              console.error('Failed to delete product:', error);
              Alert.alert(i18n.t('app_app_product_management.alert_error','Error'), i18n.t('app_app_product_management.alertmsg_failed_to_delete_product','Failed to delete product'));
            }
          },
        },
      ]
    );
  };

  const handleEditProduct = (product: Product) => {
    setEditProduct(product);
    setForm(product);
    setModalVisible(true);
  };

  const handleCreateProduct = () => {
    setEditProduct(null);
    setForm({
      is_active: true,
      featured: false,
      priority: 0,
      commission_enabled: true,
      commission_type: 'fixed',
      min_age: 18,
      max_age: 60,
      min_income: 0,
    });
    setModalVisible(true);
  };

  const handleSaveProduct = async () => {
    try {
      if (editProduct) {
        await apiClient.put(`/products/${editProduct.id}`, form);
        Alert.alert(i18n.t('app_app_product_management.alert_success','Success'), i18n.t('app_app_product_management.alertmsg_product_updated_successfully','Product updated successfully'));
      } else {
        await apiClient.post('/products', form);
        Alert.alert(i18n.t('app_app_product_management.alert_success','Success'), i18n.t('app_app_product_management.alertmsg_product_created_successfully','Product created successfully'));
      }
      setModalVisible(false);
      fetchProducts();
    } catch (error) {
      console.error('Failed to save product:', error);
      Alert.alert(i18n.t('app_app_product_management.alert_error','Error'), i18n.t('app_app_product_management.alertmsg_failed_to_save_product','Failed to save product'));
    }
  };

  const filteredProducts = products.filter(p =>
    (p.name || '').toLowerCase().includes(searchText.toLowerCase()) ||
    (p.bank_name || '').toLowerCase().includes(searchText.toLowerCase())
  );

  const totalProducts = filteredProducts.length;
  const effPageSize = pageSize === 'ALL' ? Math.max(totalProducts, 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalProducts / effPageSize));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = pageSize === 'ALL'
    ? filteredProducts
    : filteredProducts.slice((safePage - 1) * effPageSize, safePage * effPageSize);

  const activeProductsCount = products.filter((p) => p.is_active).length;
  const featuredProductsCount = products.filter((p) => p.featured).length;
  const commissionEnabledCount = products.filter((p) => p.commission_enabled !== false).length;

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>{i18n.t('product_management.loading_products','Loading products...')} </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Super Admin Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { flex: 1 }]}>{i18n.t('product_management.product_management','Product Catalog Master')} </Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={handleCreateProduct}
        >
          <Text style={styles.addButtonText}>{i18n.t('product_management.add_product','+ Create')} </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchProducts(true)} colors={[colors.primary]} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* 4 KPI Summary Cards */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Products</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>{products.length}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Active</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>{activeProductsCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Featured</Text>
            <Text style={[styles.kpiValue, { color: '#D97706' }]}>{featuredProductsCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Commission On</Text>
            <Text style={[styles.kpiValue, { color: '#6366F1' }]}>{commissionEnabledCount}</Text>
          </View>
        </View>

        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('product_management.search_products','Search products or banks...')}
            value={searchText}
            onChangeText={(t) => { setSearchText(t); setPage(1); }}
            placeholderTextColor={colors.textLight}
          />
          <TouchableOpacity style={styles.resetBtn} onPress={handleResetFilters}>
            <Text style={styles.resetBtnText}>Reset</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.filterContainer}>
          <Text style={styles.filterLabel}>{i18n.t('product_management.category','Category:')} </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <TouchableOpacity
              style={[styles.filterChip, categoryFilter === 'all' && styles.filterChipActive]}
              onPress={() => setCategoryFilter('all')}
            >
              <Text style={[styles.filterChipText, categoryFilter === 'all' && styles.filterChipTextActive]}>{i18n.t('product_management.all','All')} </Text>
            </TouchableOpacity>
            {PRODUCT_CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={[styles.filterChip, categoryFilter === cat.id && styles.filterChipActive]}
                onPress={() => setCategoryFilter(cat.id)}
              >
                <Text style={[styles.filterChipText, categoryFilter === cat.id && styles.filterChipTextActive]}>
                  {cat.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {banks.length > 0 && (
          <View style={styles.filterContainer}>
            <Text style={styles.filterLabel}>Bank Partner:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <TouchableOpacity
                style={[styles.filterChip, bankFilter === 'all' && styles.filterChipActive]}
                onPress={() => setBankFilter('all')}
              >
                <Text style={[styles.filterChipText, bankFilter === 'all' && styles.filterChipTextActive]}>All Banks</Text>
              </TouchableOpacity>
              {banks.map((b) => (
                <TouchableOpacity
                  key={b.id}
                  style={[styles.filterChip, bankFilter === String(b.id) && styles.filterChipActive]}
                  onPress={() => setBankFilter(String(b.id))}
                >
                  <Text style={[styles.filterChipText, bankFilter === String(b.id) && styles.filterChipTextActive]}>
                    {b.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        <View style={styles.filterContainer}>
          <Text style={styles.filterLabel}>{i18n.t('product_management.status','Status & Filters:')} </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {['all', 'Active', 'Inactive', 'Hidden'].map((status) => (
              <TouchableOpacity
                key={status}
                style={[styles.filterChip, statusFilter === status && styles.filterChipActive]}
                onPress={() => setStatusFilter(status)}
              >
                <Text style={[styles.filterChipText, statusFilter === status && styles.filterChipTextActive]}>
                  {status === 'all' ? 'All Status' : status}
                </Text>
              </TouchableOpacity>
            ))}
            {['true', 'false'].map((feat) => (
              <TouchableOpacity
                key={`feat-${feat}`}
                style={[styles.filterChip, featuredFilter === feat && styles.filterChipActive]}
                onPress={() => setFeaturedFilter(featuredFilter === feat ? 'all' : feat)}
              >
                <Text style={[styles.filterChipText, featuredFilter === feat && styles.filterChipTextActive]}>
                  {feat === 'true' ? 'Featured' : 'Regular'}
                </Text>
              </TouchableOpacity>
            ))}
            {['true', 'false'].map((comm) => (
              <TouchableOpacity
                key={`comm-${comm}`}
                style={[styles.filterChip, commissionFilter === comm && styles.filterChipActive]}
                onPress={() => setCommissionFilter(commissionFilter === comm ? 'all' : comm)}
              >
                <Text style={[styles.filterChipText, commissionFilter === comm && styles.filterChipTextActive]}>
                  {comm === 'true' ? 'Comm: On' : 'Comm: Off'}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={styles.productsContainer}>
          {pagedProducts.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>{i18n.t('product_management.no_products_found','No products found')} </Text>
            </View>
          ) : (
            pagedProducts.map((product) => (
              <View key={product.id} style={styles.productCard}>
                <View style={styles.productHeader}>
                  <View style={styles.productInfo}>
                    <Text style={styles.productName}>{product.name}</Text>
                    <Text style={styles.bankName}>{product.bank_name || '—'}</Text>
                  </View>
                  <TouchableOpacity
                    style={{ padding: 6, marginRight: 6 }}
                    onPress={() => handleToggleFeatured(product)}
                  >
                    <Icon name="star" size={18} color={product.featured ? '#D97706' : colors.textLight} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.statusBadge,
                      { backgroundColor: product.is_active ? '#10B981' : '#EF4444' }
                    ]}
                    onPress={() => handleToggleActive(product.id, product.is_active)}
                  >
                    <Text style={styles.statusText}>
                      {product.is_active ? 'Active' : 'Inactive'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.productDetails}>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>{i18n.t('product_management.category','Category')} </Text>
                    <Text style={styles.detailValue}>{(product.category || '—').replace(/_/g, ' ')}</Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Visibility</Text>
                    <Text style={styles.detailValue}>
                      {product.public_visible !== false ? 'Public' : 'Hidden'} • {product.partner_visible !== false ? 'Partner' : 'Off'}
                    </Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>{i18n.t('product_management.annual_fee','Annual Fee')} </Text>
                    <Text style={styles.detailValue}>{product.annual_fee || '—'}</Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>{i18n.t('product_management.commission','Commission')} </Text>
                    <Text style={[styles.detailValue, { color: product.commission_enabled !== false ? colors.primary : colors.textLight }]}>
                      {product.commission_enabled === false
                        ? 'Disabled'
                        : product.commission_type === 'percentage'
                        ? `${product.commission_value ?? 0}%`
                        : `₹${Number(product.commission_value ?? 0).toLocaleString('en-IN')}`}
                    </Text>
                  </View>
                </View>

                <View style={styles.productActions}>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => handleEditProduct(product)}
                  >
                    <Text style={styles.actionButtonText}>{i18n.t('product_management.edit','Edit')} </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.deleteButton]}
                    onPress={() => handleDeleteProduct(product.id)}
                  >
                    <Text style={[styles.actionButtonText, styles.deleteButtonText]}>{i18n.t('product_management.delete','Delete')} </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}

          {/* Pagination */}
          {totalProducts > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {([10, 15, 25, 50, 'ALL'] as const).map((n) => (
                  <TouchableOpacity
                    key={String(n)}
                    onPress={() => { setPageSize(n); setPage(1); }}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: pageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: pageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {safePage} of {totalPages} • {totalProducts} products</Text>
              {pageSize !== 'ALL' && totalPages > 1 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    disabled={safePage <= 1}
                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: safePage <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={safePage >= totalPages}
                    onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage >= totalPages ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: safePage >= totalPages ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Edit/Create Modal */}
      <Modal visible={modalVisible} animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editProduct ? 'Edit Product' : 'Create Product'}</Text>
            <TouchableOpacity onPress={() => setModalVisible(false)}>
              <Text style={styles.closeButton}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.tabContainer}>
            {['core', 'eligibility', 'commission', 'redirect', 'seo'].map((tab) => (
              <TouchableOpacity
                key={tab}
                style={[styles.tab, activeTab === tab && styles.tabActive]}
                onPress={() => setActiveTab(tab as any)}
              >
                <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView style={styles.modalContent}>
            {activeTab === 'core' && (
              <View style={styles.formSection}>
                <Text style={styles.formLabel}>{i18n.t('product_management.product_name','Product Name *')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.name}
                  onChangeText={(text) => setForm({ ...form, name: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.category','Category *')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.category}
                  onChangeText={(text) => setForm({ ...form, category: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.sub_category','Sub Category')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.sub_category}
                  onChangeText={(text) => setForm({ ...form, sub_category: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.bank_name','Bank Name')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.bank_name}
                  onChangeText={(text) => setForm({ ...form, bank_name: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.annual_fee','Annual Fee')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.annual_fee}
                  onChangeText={(text) => setForm({ ...form, annual_fee: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.time_period','Time Period')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.time_period}
                  onChangeText={(text) => setForm({ ...form, time_period: text })}
                  placeholderTextColor={colors.textLight}
                />
                <View style={styles.toggleRow}>
                  <Text style={styles.formLabel}>{i18n.t('product_management.active','Active')} </Text>
                  <TouchableOpacity
                    style={[styles.toggle, form.is_active && styles.toggleActive]}
                    onPress={() => setForm({ ...form, is_active: !form.is_active })}
                  >
                    <Text style={styles.toggleText}>{form.is_active ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.toggleRow}>
                  <Text style={styles.formLabel}>{i18n.t('product_management.featured','Featured')} </Text>
                  <TouchableOpacity
                    style={[styles.toggle, form.featured && styles.toggleActive]}
                    onPress={() => setForm({ ...form, featured: !form.featured })}
                  >
                    <Text style={styles.toggleText}>{form.featured ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.formLabel}>{i18n.t('product_management.priority','Priority')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.priority || 0)}
                  onChangeText={(text) => setForm({ ...form, priority: parseInt(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
              </View>
            )}

            {activeTab === 'eligibility' && (
              <View style={styles.formSection}>
                <Text style={styles.formLabel}>{i18n.t('product_management.min_age','Min Age')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.min_age || 18)}
                  onChangeText={(text) => setForm({ ...form, min_age: parseInt(text) || 18 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.max_age','Max Age')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.max_age || 60)}
                  onChangeText={(text) => setForm({ ...form, max_age: parseInt(text) || 60 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.min_income','Min Income')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.min_income || 0)}
                  onChangeText={(text) => setForm({ ...form, min_income: parseInt(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.eligibility_criteria','Eligibility Criteria')} </Text>
                <TextInput
                  style={[styles.formInput, styles.textArea]}
                  value={form.eligibility_criteria}
                  onChangeText={(text) => setForm({ ...form, eligibility_criteria: text })}
                  multiline
                  numberOfLines={4}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.documents_required','Documents Required')} </Text>
                <TextInput
                  style={[styles.formInput, styles.textArea]}
                  value={form.documents_required}
                  onChangeText={(text) => setForm({ ...form, documents_required: text })}
                  multiline
                  numberOfLines={4}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.fees_charges','Fees & Charges')} </Text>
                <TextInput
                  style={[styles.formInput, styles.textArea]}
                  value={form.fees_charges}
                  onChangeText={(text) => setForm({ ...form, fees_charges: text })}
                  multiline
                  numberOfLines={4}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.interest_rate','Interest Rate')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.interest_rate}
                  onChangeText={(text) => setForm({ ...form, interest_rate: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.processing_fee','Processing Fee')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.processing_fee}
                  onChangeText={(text) => setForm({ ...form, processing_fee: text })}
                  placeholderTextColor={colors.textLight}
                />
              </View>
            )}

            {activeTab === 'commission' && (
              <View style={styles.formSection}>
                <View style={styles.toggleRow}>
                  <Text style={styles.formLabel}>{i18n.t('product_management.commission_enabled','Commission Enabled')} </Text>
                  <TouchableOpacity
                    style={[styles.toggle, form.commission_enabled && styles.toggleActive]}
                    onPress={() => setForm({ ...form, commission_enabled: !form.commission_enabled })}
                  >
                    <Text style={styles.toggleText}>{form.commission_enabled ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.formLabel}>{i18n.t('product_management.commission_type','Commission Type')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.commission_type}
                  onChangeText={(text) => setForm({ ...form, commission_type: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.commission_value','Commission Value')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.commission_value || 0)}
                  onChangeText={(text) => setForm({ ...form, commission_value: parseFloat(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.partner_share_value','Partner Share Value')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.partner_share_value || 0)}
                  onChangeText={(text) => setForm({ ...form, partner_share_value: parseFloat(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.team_member_share_value','Team Member Share Value')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.team_member_share_value || 0)}
                  onChangeText={(text) => setForm({ ...form, team_member_share_value: parseFloat(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.min_commission','Min Commission')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.min_commission || 0)}
                  onChangeText={(text) => setForm({ ...form, min_commission: parseFloat(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.max_commission','Max Commission')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={String(form.max_commission || 0)}
                  onChangeText={(text) => setForm({ ...form, max_commission: parseFloat(text) || 0 })}
                  keyboardType="numeric"
                  placeholderTextColor={colors.textLight}
                />
              </View>
            )}

            {activeTab === 'seo' && (
              <View style={styles.formSection}>
                <Text style={styles.formLabel}>{i18n.t('product_management.seo_title','SEO Title')} </Text>
                <TextInput
                  style={styles.formInput}
                  value={form.seo_title}
                  onChangeText={(text) => setForm({ ...form, seo_title: text })}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.seo_description','SEO Description')} </Text>
                <TextInput
                  style={[styles.formInput, styles.textArea]}
                  value={form.seo_description}
                  onChangeText={(text) => setForm({ ...form, seo_description: text })}
                  multiline
                  numberOfLines={4}
                  placeholderTextColor={colors.textLight}
                />
                <Text style={styles.formLabel}>{i18n.t('product_management.seo_keywords','SEO Keywords')} </Text>
                <TextInput
                  style={[styles.formInput, styles.textArea]}
                  value={form.seo_keywords}
                  onChangeText={(text) => setForm({ ...form, seo_keywords: text })}
                  multiline
                  numberOfLines={4}
                  placeholderTextColor={colors.textLight}
                />
              </View>
            )}

            {activeTab === 'redirect' && (
              <View style={styles.formSection}>
                <Text style={styles.formLabel}>Application URL</Text>
                <TextInput
                  style={styles.formInput}
                  value={form.application_url}
                  onChangeText={(text) => setForm({ ...form, application_url: text })}
                  placeholder="https://..."
                  placeholderTextColor={colors.textLight}
                  autoCapitalize="none"
                />
                <Text style={styles.formLabel}>Partner URL</Text>
                <TextInput
                  style={styles.formInput}
                  value={form.partner_url}
                  onChangeText={(text) => setForm({ ...form, partner_url: text })}
                  placeholder="https://..."
                  placeholderTextColor={colors.textLight}
                  autoCapitalize="none"
                />
                <Text style={styles.formLabel}>Apply Button Text</Text>
                <TextInput
                  style={styles.formInput}
                  value={form.apply_button_text}
                  onChangeText={(text) => setForm({ ...form, apply_button_text: text })}
                  placeholder="Apply Now"
                  placeholderTextColor={colors.textLight}
                />
                <View style={styles.toggleRow}>
                  <Text style={styles.formLabel}>Public Visible</Text>
                  <TouchableOpacity
                    style={[styles.toggle, form.public_visible !== false && styles.toggleActive]}
                    onPress={() => setForm({ ...form, public_visible: form.public_visible === false })}
                  >
                    <Text style={styles.toggleText}>{form.public_visible !== false ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.toggleRow}>
                  <Text style={styles.formLabel}>Partner Visible</Text>
                  <TouchableOpacity
                    style={[styles.toggle, form.partner_visible !== false && styles.toggleActive]}
                    onPress={() => setForm({ ...form, partner_visible: form.partner_visible === false })}
                  >
                    <Text style={styles.toggleText}>{form.partner_visible !== false ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <TouchableOpacity style={styles.saveButton} onPress={handleSaveProduct}>
              <Text style={styles.saveButtonText}>{i18n.t('product_management.save_product','Save Product')} </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  loadingText: {
    marginTop: 12,
    color: colors.textLight,
    fontSize: typography.sizes.sm,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  addButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  kpiCard: {
    width: '48.5%',
    backgroundColor: colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textLight,
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 2,
  },
  searchContainer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: typography.sizes.sm,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  resetBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  resetBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  productsContainer: {
    padding: 16,
    gap: 12,
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: typography.sizes.md,
    color: colors.textLight,
  },
  productCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  productHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  productInfo: {
    flex: 1,
  },
  productName: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 4,
  },
  bankName: {
    fontSize: typography.sizes.sm,
    color: colors.textLight,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
  productDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 12,
  },
  detailItem: {
    width: '50%',
    marginBottom: 8,
  },
  detailLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: 2,
  },
  detailValue: {
    fontSize: typography.sizes.sm,
    color: colors.text,
    fontWeight: typography.weights.semibold,
  },
  productActions: {
    flexDirection: 'row',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  actionButton: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  deleteButton: {
    backgroundColor: '#EF4444',
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
  deleteButtonText: {
    color: '#FFFFFF',
  },
  filterContainer: {
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textLight,
    marginBottom: 6,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: colors.card,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: typography.sizes.sm,
    color: colors.text,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: typography.weights.bold,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  closeButton: {
    fontSize: 24,
    color: colors.text,
    padding: 8,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    flex: 1,
    paddingVertical: 14,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: colors.primary,
  },
  tabText: {
    fontSize: typography.sizes.sm,
    color: colors.textLight,
    fontWeight: typography.weights.semibold,
  },
  tabTextActive: {
    color: colors.primary,
    fontWeight: typography.weights.bold,
  },
  modalContent: {
    flex: 1,
    padding: 16,
  },
  formSection: {
    gap: 16,
  },
  formLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 4,
  },
  formInput: {
    backgroundColor: colors.bg,
    borderRadius: 8,
    padding: 12,
    fontSize: typography.sizes.sm,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toggle: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  toggleText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 16,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
  },
});
