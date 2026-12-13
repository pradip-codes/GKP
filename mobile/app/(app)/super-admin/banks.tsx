import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  Alert,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import {
  fetchBanksList,
  createBank,
  updateBank,
  deleteBank,
  assignBankOperationHead,
  fetchAdminUsers,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


export default function SuperAdminBanksScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors);
  const router = useRouter();
  const [banks, setBanks] = useState<any[]>([]);
  const [admins, setAdmins] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');

  // Assign Modal
  const [selectedBank, setSelectedBank] = useState<any>(null);
  const [assignModalVisible, setAssignModalVisible] = useState(false);
  const [selectedAdminId, setSelectedAdminId] = useState('');
  const [assigning, setAssigning] = useState(false);

  // Bank CRUD — website ManageBanks parity
  const [bankModalVisible, setBankModalVisible] = useState(false);
  const [editingBank, setEditingBank] = useState<any>(null);
  const emptyBankForm = {
    name: '', short_code: '', is_active: true,
    logo_url: '', display_order: '0',
    hero_title: '', hero_description: '', banner: '',
    theme_color: '#004B87', secondary_color: '#00296B',
    gradient: '', button_color: '#004B87', accent_color: '#10B981',
    seo_title: '', seo_description: '',
  };
  const [bankForm, setBankForm] = useState<any>(emptyBankForm);
  const [bankSaving, setBankSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'credit_card' | 'loans'>('all');
  const [bankModalTab, setBankModalTab] = useState<'basic' | 'branding' | 'seo'>('basic');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(15);

  const NON_CREDIT_CARD_CODES = [
    'BAJAJ', 'BAJAJ_FINANCE', 'FINABLE', 'FINNABLE', 'KREDITBEE',
    'LOC_EOC', 'PUNAWALLA', 'POONAWALLA', 'RAMFINCORP', 'RAM_FINCORP',
    'TATACAPITAL', 'TATA_CAPITAL', 'UNITY', 'UNITY_BANK',
  ];

  const isLoanPartner = (bank: any) => {
    const code = String(bank?.short_code || '').toUpperCase().trim();
    const name = String(bank?.name || bank?.bank_name || '').toLowerCase();
    if (NON_CREDIT_CARD_CODES.includes(code)) return true;
    if (/bajaj|finable|finnable|kreditbee|loc[\s/_]*eoc|punawalla|poonawalla|ram\s*fin|tata\s*capital|unity/i.test(name)) return true;
    if (/fincorp|finance/i.test(name) && !/small finance/i.test(name)) return true;
    return false;
  };

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const [banksRes, adminsRes] = await Promise.allSettled([
        fetchBanksList(),
        fetchAdminUsers(),
      ]);

      if (banksRes.status === 'fulfilled') {
        const bList = Array.isArray(banksRes.value) ? banksRes.value : banksRes.value.data || banksRes.value.banks || [];
        setBanks(bList);
      }
      if (adminsRes.status === 'fulfilled') {
        const val: any = adminsRes.value;
        const aList = Array.isArray(val) ? val : val?.admins || val?.data || [];
        setAdmins(aList);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load banks directory');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAssignHead = async () => {
    if (!selectedBank || !selectedAdminId) {
      Alert.alert(i18n.t('app_app_super_admin_banks.alert_validation','Validation'), i18n.t('app_app_super_admin_banks.alertmsg_please_select_an_administrator','Please select an administrator to assign as operation head.'));
      return;
    }

    setAssigning(true);
    try {
      await assignBankOperationHead(selectedBank.id || selectedBank._id, selectedAdminId);
      Alert.alert(i18n.t('app_app_super_admin_banks.alert_success','Success'), i18n.t('app_app_super_admin_banks.alertmsg_operation_head_assigned_succes','Operation head assigned successfully.'));
      setAssignModalVisible(false);
      setSelectedBank(null);
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to assign operation head');
    } finally {
      setAssigning(false);
    }
  };

  const openAddBank = () => {
    setEditingBank(null);
    setBankForm({ ...emptyBankForm, display_order: String(banks.length + 1) });
    setBankModalTab('basic');
    setBankModalVisible(true);
  };

  const openEditBank = (b: any) => {
    setEditingBank(b);
    setBankForm({
      ...emptyBankForm,
      name: b.name || b.bank_name || '',
      short_code: b.short_code || b.code || '',
      is_active: b.is_active !== false,
      logo_url: b.logo_url || b.logo || '',
      display_order: String(b.display_order ?? 0),
      hero_title: b.hero_title || '',
      hero_description: b.hero_description || '',
      banner: b.banner || b.banner_url || '',
      theme_color: b.theme_color || '#004B87',
      secondary_color: b.secondary_color || '#00296B',
      gradient: b.gradient || '',
      button_color: b.button_color || b.theme_color || '#004B87',
      accent_color: b.accent_color || '#10B981',
      seo_title: b.seo_title || '',
      seo_description: b.seo_description || '',
    });
    setBankModalTab('basic');
    setBankModalVisible(true);
  };

  const handleSaveBank = async () => {
    if (!bankForm.name.trim() || !bankForm.short_code.trim()) {
      return Alert.alert('Validation', 'Bank name and short code are required');
    }
    try {
      setBankSaving(true);
      const payload = {
        name: bankForm.name.trim(),
        short_code: bankForm.short_code.trim().toUpperCase(),
        is_active: bankForm.is_active,
        status: bankForm.is_active ? 'Active' : 'Inactive',
        logo_url: bankForm.logo_url.trim(),
        display_order: Number(bankForm.display_order) || 0,
        hero_title: bankForm.hero_title.trim(),
        hero_description: bankForm.hero_description.trim(),
        banner: bankForm.banner.trim(),
        theme_color: bankForm.theme_color,
        secondary_color: bankForm.secondary_color,
        gradient: bankForm.gradient.trim(),
        button_color: bankForm.button_color,
        accent_color: bankForm.accent_color,
        seo_title: bankForm.seo_title.trim(),
        seo_description: bankForm.seo_description.trim(),
      };
      if (editingBank) await updateBank(editingBank.id, payload);
      else await createBank(payload);
      Alert.alert('Success', editingBank ? 'Bank updated' : 'Bank created');
      setBankModalVisible(false);
      loadData();
    } catch (err: any) {
      Alert.alert('Failed', err.message || 'Could not save bank');
    } finally {
      setBankSaving(false);
    }
  };

  const handleDeleteBank = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await deleteBank(deleteTarget.id);
      Alert.alert('Deleted', 'Bank removed');
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      Alert.alert('Failed', err.message || 'Could not delete bank');
    } finally {
      setDeleting(false);
    }
  };

  const creditCardCount = banks.filter((b) => !isLoanPartner(b)).length;
  const loanPartnerCount = banks.filter((b) => isLoanPartner(b)).length;
  const activeCount = banks.filter((b) => b.is_active !== false).length;

  const filteredBanks = banks.filter((b) => {
    if (categoryFilter === 'credit_card' && isLoanPartner(b)) return false;
    if (categoryFilter === 'loans' && !isLoanPartner(b)) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const name = String(b.name || b.bank_name || '').toLowerCase();
    const code = String(b.short_code || b.code || '').toLowerCase();
    return name.includes(q) || code.includes(q);
  });

  const totalFiltered = filteredBanks.length;
  const effSize = pageSize === 'ALL' ? Math.max(totalFiltered, 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / effSize));
  const safePage = Math.min(page, totalPages);
  const pagedBanks = pageSize === 'ALL'
    ? filteredBanks
    : filteredBanks.slice((safePage - 1) * effSize, safePage * effSize);

  const renderBankCard = ({ item }: { item: any }) => {
    const logoUri = item.logo_url || item.logo;
    const shortCode = item.short_code || item.code || '';
    return (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.bankNameWrap}>
          {logoUri ? (
            <Image source={{ uri: logoUri }} style={styles.bankLogo} resizeMode="contain" />
          ) : (
            <View style={styles.bankLogoFallback}>
              <Icon name="shield" size={16} color={colors.primary} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.bankName} numberOfLines={1}>{item.name || item.bank_name || 'Partner Bank'}</Text>
            {shortCode ? (
              <Text style={styles.bankCodeText}>{shortCode} • Order #{item.display_order ?? 0}</Text>
            ) : null}
          </View>
        </View>
        <TouchableOpacity
          style={[styles.statusBadge, { backgroundColor: item.is_active !== false ? '#DCFCE7' : colors.errorSoft }]}
          onPress={async () => {
            const newStatus = item.is_active !== false ? 'Inactive' : 'Active';
            try {
              await apiClient.patch(`/banks/${item.id}/status`, { status: newStatus });
              loadData();
            } catch (e: any) {
              Alert.alert('Error', e?.response?.data?.message || 'Failed to toggle status');
            }
          }}
        >
          <Text style={[styles.statusText, { color: item.is_active !== false ? '#15803D' : '#991B1B' }]}>
            {item.is_active !== false ? 'ACTIVE' : 'INACTIVE'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.detailsRow}>
        <View style={styles.detailCol}>
          <Text style={styles.label}>{i18n.t('banks.operation_head','Operation Head')} </Text>
          <Text style={styles.val}>{item.operation_head_name || item.head_name || 'Unassigned'}</Text>
        </View>
        <View style={styles.detailCol}>
          <Text style={styles.label}>{i18n.t('banks.active_products','Active Products')} </Text>
          <Text style={styles.val}>{item.product_count || item.products?.length || 0} Products</Text>
        </View>
      </View>

      <View style={styles.cardActions}>
        <TouchableOpacity
          style={styles.assignBtn}
          onPress={() => {
            setSelectedBank(item);
            setSelectedAdminId(item.operation_head_id || '');
            setAssignModalVisible(true);
          }}
        >
          <Icon name="user-check" size={14} color={colors.primary} />
          <Text style={styles.assignBtnText}>{i18n.t('banks.assign_operation_head','Assign Operation Head')} </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconActionBtn} onPress={() => openEditBank(item)}>
          <Icon name="edit-2" size={15} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.iconActionBtn, { backgroundColor: '#FEE2E2' }]} onPress={() => setDeleteTarget(item)}>
          <Icon name="trash-2" size={15} color="#EF4444" />
        </TouchableOpacity>
      </View>
    </Card>
    );
  };

  const listHeader = (
    <View style={{ marginBottom: spacing.xs }}>
      {/* Top Action & Summary */}
      <View style={styles.topActionRow}>
        <TouchableOpacity style={styles.addBankBtn} onPress={openAddBank}>
          <Icon name="plus" size={15} color="#fff" />
          <Text style={styles.addBankBtnText}>New Bank</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.refreshChipBtn} onPress={() => loadData(true)}>
          <Icon name="refresh-cw" size={15} color={colors.primary} />
          <Text style={styles.refreshChipText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {/* KPI Summary */}
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>All Partners</Text>
          <Text style={[styles.kpiValue, { color: colors.primary }]}>{banks.length}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Active</Text>
          <Text style={[styles.kpiValue, { color: colors.primary }]}>{activeCount}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Credit Cards</Text>
          <Text style={[styles.kpiValue, { color: colors.primary }]}>{creditCardCount}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Loans & NBFC</Text>
          <Text style={[styles.kpiValue, { color: '#D97706' }]}>{loanPartnerCount}</Text>
        </View>
      </View>

      {/* Category Filter Tabs (Website Parity) */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
        {([
          { key: 'all', label: `All Partners (${banks.length})` },
          { key: 'credit_card', label: `Credit Card Banks (${creditCardCount})` },
          { key: 'loans', label: `Loans & NBFC (${loanPartnerCount})` },
        ] as const).map((t) => (
          <TouchableOpacity
            key={t.key}
            style={[styles.catChip, categoryFilter === t.key && styles.catChipActive]}
            onPress={() => { setCategoryFilter(t.key); setPage(1); }}
          >
            <Text style={[styles.catChipText, categoryFilter === t.key && { color: '#fff' }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Search Bar */}
      <View style={styles.searchInputWrap}>
        <Icon name="search" size={16} color={colors.textLight} />
        <TextInput
          style={styles.searchInput}
          placeholder={i18n.t('banks.search_banks','Search bank name or code...')}
          placeholderTextColor={colors.textLight}
          value={search}
          onChangeText={(t) => { setSearch(t); setPage(1); }}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => { setSearch(''); setPage(1); }}>
            <Icon name="x" size={15} color={colors.textLight} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{i18n.t('banks.bank_partners','Bank Management')} </Text>
        </View>
      </View>

      {/* Content */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>{i18n.t('banks.fetching_partner_banks','Fetching partner banks...')} </Text>
        </View>
      ) : (
        <FlatList
          data={pagedBanks}
          keyExtractor={(item, index) => item.id || item._id || String(index)}
          renderItem={renderBankCard}
          ListHeaderComponent={listHeader}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Icon name="briefcase" size={40} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{i18n.t('banks.no_banks_found','No banks found')} </Text>
              <Text style={styles.emptySub}>{i18n.t('banks.no_banks_match_your_search_criteria','No banks match your search criteria.')} </Text>
            </View>
          }
          ListFooterComponent={
            totalFiltered > 0 ? (
              <View style={styles.paginationFooter}>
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
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {safePage} of {totalPages} • {totalFiltered} banks</Text>
                {pageSize !== 'ALL' && totalPages > 1 && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      disabled={safePage <= 1}
                      onPress={() => setPage((p) => Math.max(1, p - 1))}
                      style={[styles.pageBtn, safePage <= 1 && { opacity: 0.45 }]}
                    >
                      <Text style={styles.pageBtnText}>Previous</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={safePage >= totalPages}
                      onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                      style={[styles.pageBtn, safePage >= totalPages && { opacity: 0.45 }]}
                    >
                      <Text style={styles.pageBtnText}>Next</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ) : undefined
          }
        />
      )}

      {/* Bank Add/Edit Modal — website parity with Basic / Branding / SEO tabs */}
      <Modal visible={bankModalVisible} transparent animationType="fade" onRequestClose={() => setBankModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '92%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingBank ? 'Edit Bank' : 'Add Bank'}</Text>
              <TouchableOpacity onPress={() => setBankModalVisible(false)}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalTabRow}>
              {([
                ['basic', 'Basic Info'],
                ['branding', 'Branding & Hero'],
                ['seo', 'SEO'],
              ] as const).map(([key, label]) => (
                <TouchableOpacity
                  key={key}
                  style={[styles.modalTabBtn, bankModalTab === key && styles.modalTabBtnActive]}
                  onPress={() => setBankModalTab(key)}
                >
                  <Text style={[styles.modalTabText, bankModalTab === key && { color: '#fff' }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {bankModalTab === 'basic' && (
                <>
                  <Text style={styles.modalLabel}>Bank Name *</Text>
                  <TextInput style={styles.modalInput} placeholder="e.g. HDFC Bank" placeholderTextColor={colors.textLight} value={bankForm.name} onChangeText={(t) => setBankForm({ ...bankForm, name: t })} />
                  <Text style={styles.modalLabel}>Short Code *</Text>
                  <TextInput style={styles.modalInput} placeholder="e.g. HDFC" placeholderTextColor={colors.textLight} value={bankForm.short_code} onChangeText={(t) => setBankForm({ ...bankForm, short_code: t.toUpperCase() })} autoCapitalize="characters" />
                  <Text style={styles.modalLabel}>Logo URL</Text>
                  <TextInput style={styles.modalInput} placeholder="https://..." placeholderTextColor={colors.textLight} value={bankForm.logo_url} onChangeText={(t) => setBankForm({ ...bankForm, logo_url: t })} autoCapitalize="none" />
                  <Text style={styles.modalLabel}>Display Order</Text>
                  <TextInput style={styles.modalInput} placeholder="0" placeholderTextColor={colors.textLight} value={bankForm.display_order} onChangeText={(t) => setBankForm({ ...bankForm, display_order: t })} keyboardType="numeric" />
                  <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }} onPress={() => setBankForm({ ...bankForm, is_active: !bankForm.is_active })}>
                    <View style={[styles.checkbox, bankForm.is_active && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                      {bankForm.is_active && <Icon name="check" size={14} color="#fff" />}
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>Active</Text>
                  </TouchableOpacity>
                </>
              )}

              {bankModalTab === 'branding' && (
                <>
                  {([
                    ['hero_title', 'Hero Title'],
                    ['hero_description', 'Hero Description'],
                    ['banner', 'Banner URL'],
                    ['theme_color', 'Theme Color'],
                    ['secondary_color', 'Secondary Color'],
                    ['gradient', 'Gradient'],
                    ['button_color', 'Button Color'],
                    ['accent_color', 'Accent Color'],
                  ] as const).map(([key, label]) => (
                    <View key={key}>
                      <Text style={styles.modalLabel}>{label}</Text>
                      <TextInput
                        style={styles.modalInput}
                        placeholder={label}
                        placeholderTextColor={colors.textLight}
                        value={(bankForm as any)[key]}
                        onChangeText={(t) => setBankForm({ ...bankForm, [key]: t })}
                        autoCapitalize={key.includes('color') || key === 'gradient' || key === 'banner' ? 'none' : 'sentences'}
                      />
                    </View>
                  ))}
                </>
              )}

              {bankModalTab === 'seo' && (
                <>
                  <Text style={styles.modalLabel}>SEO Title</Text>
                  <TextInput style={styles.modalInput} placeholder="SEO Title" placeholderTextColor={colors.textLight} value={bankForm.seo_title} onChangeText={(t) => setBankForm({ ...bankForm, seo_title: t })} />
                  <Text style={styles.modalLabel}>SEO Description</Text>
                  <TextInput style={[styles.modalInput, { height: 80, textAlignVertical: 'top' }]} multiline placeholder="SEO Description" placeholderTextColor={colors.textLight} value={bankForm.seo_description} onChangeText={(t) => setBankForm({ ...bankForm, seo_description: t })} />
                </>
              )}

              <View style={[styles.modalActions, { marginTop: 14 }]}>
                <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setBankModalVisible(false)} disabled={bankSaving}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalSaveBtn} onPress={handleSaveBank} disabled={bankSaving}>
                  {bankSaving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>{editingBank ? 'Update' : 'Create'}</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Delete Confirm Modal */}
      <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Delete Bank</Text>
            <Text style={styles.modalSub}>Permanently delete "{deleteTarget?.name || deleteTarget?.bank_name}"? This cannot be undone.</Text>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setDeleteTarget(null)} disabled={deleting}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalSaveBtn, { backgroundColor: colors.error }]} onPress={handleDeleteBank} disabled={deleting}>
                {deleting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>Delete</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign Operation Head Modal */}
      <Modal visible={assignModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('banks.assign_operation_head','Assign Operation Head')} </Text>
              <TouchableOpacity onPress={() => setAssignModalVisible(false)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              Bank: <Text style={styles.bold}>{selectedBank?.name || selectedBank?.bank_name}</Text>
            </Text>

            <Text style={styles.selectLabel}>{i18n.t('banks.select_administrator','Select Administrator:')} </Text>
            <FlatList
              data={admins}
              keyExtractor={(item) => item.id || item._id}
              style={styles.adminList}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.adminItem, selectedAdminId === (item.id || item._id) && styles.activeAdminItem]}
                  onPress={() => setSelectedAdminId(item.id || item._id)}
                >
                  <View>
                    <Text style={[styles.adminItemName, selectedAdminId === (item.id || item._id) && styles.activeAdminText]}>
                      {item.fullName || item.name}
                    </Text>
                    <Text style={styles.adminItemSub}>{item.designation || item.role}</Text>
                  </View>
                  {selectedAdminId === (item.id || item._id) ? (
                    <Icon name="check" size={16} color={colors.primary} />
                  ) : null}
                </TouchableOpacity>
              )}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setAssignModalVisible(false)}>
                <Text style={styles.cancelBtnText}>{i18n.t('banks.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleAssignHead} disabled={assigning}>
                {assigning ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveBtnText}>{i18n.t('banks.assign_head','Assign Head')} </Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  header: {
    backgroundColor: C.card,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: C.text,
  },
  topActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.sm,
  },
  addBankBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.primary,
    paddingVertical: 10,
    borderRadius: 8,
  },
  addBankBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  refreshChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  refreshChipText: {
    color: C.text,
    fontSize: 12,
    fontWeight: '700',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.xs,
  },
  kpiCard: {
    width: '48.5%',
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textLight,
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 2,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    marginTop: 6,
  },
  searchInput: {
    flex: 1,
    height: 40,
    marginLeft: spacing.xs,
    fontSize: 13,
    color: C.text,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.sm,
    fontSize: 14,
    color: C.textMid,
  },
  card: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: C.border,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  bankNameWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 8,
  },
  bankLogo: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: C.bgTertiary,
  },
  bankLogoFallback: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#1D4ED815',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bankName: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  bankCodeText: {
    fontSize: 11,
    fontWeight: '700',
    color: C.primary,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  detailsRow: {
    flexDirection: 'row',
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  detailCol: {
    flex: 1,
  },
  label: {
    fontSize: 10,
    color: C.textLight,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  val: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
    paddingTop: spacing.xs,
  },
  assignBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1D4ED815',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 5,
  },
  assignBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.primary,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
    marginTop: spacing.sm,
  },
  emptySub: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.lg,
    maxHeight: '85%',
    borderWidth: 1,
    borderColor: C.border,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  modalSub: {
    fontSize: 13,
    color: C.textMid,
    marginBottom: spacing.md,
  },
  bold: {
    fontWeight: '700',
    color: C.text,
  },
  selectLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
    marginBottom: 8,
  },
  adminList: {
    maxHeight: 200,
    marginBottom: spacing.md,
  },
  adminItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 6,
  },
  activeAdminItem: {
    borderColor: C.primary,
    backgroundColor: '#1D4ED815',
  },
  adminItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
  },
  activeAdminText: {
    color: C.primary,
  },
  paginationFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 12,
  },
  pageBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: C.primary,
  },
  pageBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
  modalTabRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  modalTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    alignItems: 'center',
  },
  modalTabBtnActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  modalTabText: {
    fontSize: 11,
    fontWeight: '700',
    color: C.textMid,
  },
  adminItemSub: {
    fontSize: 11,
    color: C.textMid,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: C.borderLight,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.textMid,
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: C.primary,
    minWidth: 110,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  catChipActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  catChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: C.textMid,
  },
  iconActionBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#E8F5F0',
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
    marginTop: 10,
    marginBottom: 4,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: C.text,
    backgroundColor: C.bg,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: C.borderLight,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.textMid,
  },
  modalSaveBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: C.primary,
    minWidth: 90,
    alignItems: 'center',
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#fff',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
};;
