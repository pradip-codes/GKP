import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Card, StatusBadge, LoadingState, ErrorState } from '../../components';
import { Icon } from '../../components/Icon';
import { PickerItem, SearchPickerModal, searchPartners } from '../../components/admin/SearchPickerModal';
import apiClient from '../../services/api';
import { fetchLeads, LeadQueryParams } from '../../services/lead.service';
import { LeadItem } from '../../types';
import { buildCsvString, exportCsvFile, isInsuranceRow, maskMobileLast4 } from '../../utils/csvExport';
import { canExportData } from '../../utils/subAdminUtils';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

const STATUS_OPTIONS = ['all', 'pending', 'confirmed', 'approved', 'rejected', 'cancelled'];
const PERIOD_OPTIONS = ['all', 'today', 'this_week', 'this_month'];

const maskMobile = (mobile?: string) => {
  if (!mobile || mobile.length < 10) return mobile || 'N/A';
  return `${mobile.substring(0, 2)}XXXXXX${mobile.substring(8)}`;
};

export default function LeadsScreen() {
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const { isDark,  colors  } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [exporting, setExporting] = useState(false);

  const handleExportLeadsCSV = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const isSuperAdmin = ['SUPER_ADMIN', 'SUPERADMIN'].includes(String(user?.role || '').toUpperCase());
      let list: any[] = leads;
      try {
        const res: any = await fetchLeads({ page: 1, limit: 1000, search: debouncedSearch.trim() || undefined, status: selectedStatus !== 'all' ? selectedStatus : undefined, ...(selectedPeriod !== 'all' ? { period: selectedPeriod } as any : {}) });
        if (Array.isArray(res?.data) && res.data.length > 0) list = res.data;
        else if (Array.isArray(res) && res.length > 0) list = res;
      } catch { /* fallback to loaded */ }
      if (!list.length) {
        Alert.alert('Export', 'No lead records available to export.');
        return;
      }
      const headers = ['Lead #', 'Customer Name', 'Mobile', 'Product', 'City', 'Process Type', 'Status', 'Created Date'];
      const rows = list.map((l: any) => [
        l.lead_number || l.id || '',
        l.customer_name || 'N/A',
        maskMobileLast4(l.mobile || l.customer_mobile, isSuperAdmin && !isInsuranceRow(l)),
        l.product_name || 'N/A',
        l.city || 'N/A',
        (l.process_type || 'N/A').replace(/_/g, ' '),
        l.status || 'pending',
        l.created_at ? new Date(l.created_at).toLocaleDateString('en-IN') : '',
      ]);
      const csv = buildCsvString(headers, rows);
      await exportCsvFile(`GharKaPaisa_Leads_Export_${new Date().toISOString().split('T')[0]}.csv`, csv, 'Export Leads CSV');
    } catch (e: any) {
      Alert.alert('Export Failed', e?.message || 'Could not export leads');
    } finally {
      setExporting(false);
    }
  };
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [is429Error, setIs429Error] = useState(false);

  // Pagination & Filter state
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedPeriod, setSelectedPeriod] = useState('all');
  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);

  // Bulk assign (Admin / Super Admin, as enforced by the backend)
  const canBulkAssign = ['ADMIN', 'SUPER_ADMIN'].includes(String(user?.role || '').toUpperCase())
    && !/SALES[\s_]*EXECUTIVE/i.test(String((user as any)?.designation || ''));
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showPartnerPicker, setShowPartnerPicker] = useState(false);
  const [assigning, setAssigning] = useState(false);

  const stopSelecting = () => { setSelecting(false); setSelectedIds([]); };
  const toggleSelected = (id: string) =>
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const assignSelectedTo = (partner: PickerItem) => {
    setShowPartnerPicker(false);
    const count = selectedIds.length;
    const noun = `${count} lead${count === 1 ? '' : 's'}`;
    Alert.alert('Assign leads', `Assign ${noun} to ${partner.label}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Assign',
        onPress: async () => {
          setAssigning(true);
          try {
            await apiClient.post('/leads/bulk-assign', { lead_ids: selectedIds, assigned_partner_id: partner.id });
            stopSelecting();
            handleRefresh();
            Alert.alert('Done', `${noun} assigned to ${partner.label}`);
          } catch (err: any) {
            Alert.alert('Could not assign', err?.response?.data?.message || 'Please try again');
          } finally {
            setAssigning(false);
          }
        },
      },
    ]);
  };

  const isFetchingRef = useRef(false);
  const searchTimeoutRef = useRef<any>(null);

  // Debounce search input (400ms)
  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    searchTimeoutRef.current = setTimeout(() => {
      setDebouncedSearch(text.trim());
    }, 400);
  };

  const loadLeadsData = useCallback(
    async (pageNum: number, isRefresh = false, searchVal = debouncedSearch) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;

      if (isRefresh) {
        setRefreshing(true);
      } else if (pageNum === 1) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }

      setError(null);
      setIs429Error(false);

      try {
        const queryParams: LeadQueryParams = {
          page: pageNum,
          limit: 15,
        };

        if (searchVal) queryParams.search = searchVal;
        if (selectedStatus !== 'all') queryParams.status = selectedStatus;

        const res = await fetchLeads(queryParams);

        if (res?.success && Array.isArray(res.data)) {
          if (pageNum === 1) {
            setLeads(res.data);
          } else {
            setLeads(prev => [...prev, ...res.data]);
          }

          const pagination = res.pagination;
          if (pagination) {
            setHasMore(pageNum < pagination.totalPages);
          } else {
            setHasMore(res.data.length >= 15);
          }
        } else {
          setError(res?.message || 'Failed to parse leads data');
        }
      } catch (err: any) {
        if (err?.status === 429 || (typeof err?.message === 'string' && err.message.includes('429'))) {
          setIs429Error(true);
          setError('Too many requests. Please wait a moment and try again.');
        } else {
          setError(err?.message || 'Failed to load leads');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
        isFetchingRef.current = false;
      }
    },
    [debouncedSearch, selectedStatus, selectedPeriod]
  );

  useEffect(() => {
    setPage(1);
    setSelectedIds([]); // never keep leads selected that are no longer listed
    loadLeadsData(1, false);
  }, [debouncedSearch, selectedStatus, selectedPeriod, loadLeadsData]);

  const handleRefresh = () => {
    setPage(1);
    setSelectedIds([]);
    loadLeadsData(1, true);
  };

  const handleLoadMore = () => {
    if (!hasMore || loadingMore || isFetchingRef.current || loading || error) return;
    const nextPage = page + 1;
    setPage(nextPage);
    loadLeadsData(nextPage, false);
  };

  const clearFilters = () => {
    setSelectedStatus('all');
    setSelectedPeriod('all');
    setSearchQuery('');
    setDebouncedSearch('');
    setIsFilterModalVisible(false);
  };

  const activeFilterCount =
    (selectedStatus !== 'all' ? 1 : 0) + (selectedPeriod !== 'all' ? 1 : 0);

  const renderLeadCard = ({ item }: { item: LeadItem }) => (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => (selecting ? toggleSelected(item.id) : router.push({ pathname: '/(app)/lead-details', params: { id: item.id } }))}
      accessibilityState={selecting ? { selected: selectedIds.includes(item.id) } : undefined}
    >
      <Card style={selecting && selectedIds.includes(item.id) ? [styles.leadCard, { borderWidth: 2, borderColor: colors.primary }] : styles.leadCard}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderLeft}>
            <Text style={styles.leadNum}>{item.lead_number || 'LEAD'}</Text>
            <Text style={styles.customerName}>{item.customer_name || 'Customer'}</Text>
          </View>
          <StatusBadge status={item.status || 'pending'} />
        </View>

        <View style={styles.divider} />

        <View style={styles.cardBody}>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>{i18n.t('leads.mobile','Mobile:')} </Text>
            <Text style={styles.infoValue}>{maskMobile(item.mobile)}</Text>
          </View>

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>{i18n.t('leads.product_bank','Product / Bank:')} </Text>
            <Text style={styles.infoValue}>
              {item.product_name || 'Product'} • {item.bank_name || 'Bank'}
            </Text>
          </View>

          {item.city ? (
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>{i18n.t('leads.city','City:')} </Text>
              <Text style={styles.infoValue}>{item.city}</Text>
            </View>
          ) : null}

          {item.process_type ? (
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>{i18n.t('leads.process_type','Process Type:')} </Text>
              <Text style={styles.infoValue}>{item.process_type.replace(/_/g, ' ')}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.cardFooter}>
          <Text style={styles.dateText}>
            Added: {new Date(item.created_at).toLocaleDateString()}
          </Text>
          <Text style={styles.viewDetailText}>{i18n.t('leads.view_details','View Details →')} </Text>
        </View>
      </Card>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backBtnText}>{i18n.t('leads.back','← Back')} </Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{i18n.t('leads.leads_pipeline','Leads Pipeline')} </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {canBulkAssign && (
            <TouchableOpacity style={styles.filterToggleBtn} onPress={() => (selecting ? stopSelecting() : setSelecting(true))}>
              <Text style={styles.filterToggleText}>{selecting ? 'Cancel' : 'Select'}</Text>
            </TouchableOpacity>
          )}
          {canExportData(user) && (
            <TouchableOpacity
              style={[styles.filterToggleBtn, { backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 4, opacity: exporting ? 0.6 : 1 }]}
              onPress={handleExportLeadsCSV}
              disabled={exporting}
            >
              <Icon name="download" size={13} color="#FFFFFF" />
              <Text style={[styles.filterToggleText, { color: '#FFFFFF' }]}>{exporting ? '...' : 'CSV'}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.filterToggleBtn}
            onPress={() => setIsFilterModalVisible(true)}
          >
            <Text style={styles.filterToggleText}>
              ⚙️ Filter {activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Search Input Bar */}
      <View style={styles.searchBarContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder={i18n.t('leads.search_by_lead_customer_name_mobile','Search by Lead #, Customer Name, Mobile...')}
          placeholderTextColor={colors.textLight}
          value={searchQuery}
          onChangeText={handleSearchChange}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            style={styles.clearSearchBtn}
            onPress={() => {
              setSearchQuery('');
              setDebouncedSearch('');
            }}
          >
            <Text style={styles.clearSearchText}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Main List / Loading / Error */}
      {loading ? (
        <LoadingState message="Loading leads pipeline..." />
      ) : error && leads.length === 0 ? (
        <ErrorState
          message={error}
          onRetry={is429Error ? undefined : () => loadLeadsData(1, false)}
        />
      ) : (
        <FlatList
          data={leads}
          keyExtractor={item => item.id}
          renderItem={renderLeadCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
            />
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.footerLoaderText}>{i18n.t('leads.loading_more_leads','Loading more leads...')} </Text>
              </View>
            ) : !hasMore && leads.length > 0 ? (
              <Text style={styles.endListText}>{i18n.t('leads.end_of_leads_queue','— End of Leads Queue —')} </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyTitle}>{i18n.t('leads.no_leads_found','No Leads Found')} </Text>
              <Text style={styles.emptySubtitle}>
                No lead records match your search or selected filters.
              </Text>
              <TouchableOpacity style={styles.resetFilterBtn} onPress={clearFilters}>
                <Text style={styles.resetFilterBtnText}>{i18n.t('leads.clear_search_filters','Clear Search & Filters')} </Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}

      {selecting && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: spacing.md, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>{selectedIds.length} selected</Text>
          <TouchableOpacity
            style={styles.filterToggleBtn}
            onPress={() => setSelectedIds(selectedIds.length === leads.length ? [] : leads.map(l => l.id))}
          >
            <Text style={styles.filterToggleText}>{leads.length > 0 && selectedIds.length === leads.length ? 'Clear' : 'Select all'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.filterToggleBtn, { backgroundColor: colors.primary, opacity: !selectedIds.length || assigning ? 0.5 : 1 }]}
            disabled={!selectedIds.length || assigning}
            onPress={() => setShowPartnerPicker(true)}
          >
            <Text style={[styles.filterToggleText, { color: '#FFFFFF' }]}>{assigning ? 'Assigning...' : 'Assign'}</Text>
          </TouchableOpacity>
        </View>
      )}

      <SearchPickerModal
        visible={showPartnerPicker}
        title="Assign to partner"
        search={searchPartners}
        onSelect={assignSelectedTo}
        onClose={() => setShowPartnerPicker(false)}
      />

      {/* Filter Bottom Sheet Modal */}
      <Modal
        visible={isFilterModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsFilterModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('leads.filter_leads','Filter Leads')} </Text>
              <TouchableOpacity onPress={() => setIsFilterModalVisible(false)}>
                <Text style={styles.modalCloseBtn}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Status Filter */}
            <Text style={styles.filterSectionTitle}>{i18n.t('leads.lead_status','Lead Status')} </Text>
            <View style={styles.chipContainer}>
              {STATUS_OPTIONS.map(st => (
                <TouchableOpacity
                  key={st}
                  style={[styles.chip, selectedStatus === st && styles.chipActive]}
                  onPress={() => setSelectedStatus(st)}
                >
                  <Text style={[styles.chipText, selectedStatus === st && styles.chipTextActive]}>
                    {st.replace('_', ' ').toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.clearBtn} onPress={clearFilters}>
                <Text style={styles.clearBtnText}>{i18n.t('leads.reset_all','Reset All')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.applyBtn}
                onPress={() => setIsFilterModalVisible(false)}
              >
                <Text style={styles.applyBtnText}>{i18n.t('leads.apply_filters','Apply Filters')} </Text>
              </TouchableOpacity>
            </View>
          </View>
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
  header: {
    padding: spacing.md,
    paddingTop: spacing.xl,
    backgroundColor: colors.bgSecondary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    padding: 4,
  },
  backBtnText: {
    fontSize: typography.sizes.sm,
    color: colors.primary,
    fontWeight: typography.weights.bold,
  },
  headerTitle: {
    flexShrink: 1,
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  filterToggleBtn: {
    backgroundColor: colors.inputBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: 6,
  },
  filterToggleText: {
    fontSize: typography.sizes.xs,
    color: colors.text,
    fontWeight: typography.weights.bold,
  },
  searchBarContainer: {
    padding: spacing.md,
    backgroundColor: colors.bgSecondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    backgroundColor: colors.inputBg,
    color: colors.text,
    fontSize: typography.sizes.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 4,
    borderRadius: 8,
  },
  clearSearchBtn: {
    position: 'absolute',
    right: spacing.md + 8,
    padding: 4,
  },
  clearSearchText: {
    color: colors.textLight,
    fontSize: typography.sizes.sm,
  },
  listContent: {
    padding: spacing.md,
  },
  leadCard: {
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardHeaderLeft: {
    flex: 1,
    marginRight: spacing.sm,
  },
  leadNum: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  customerName: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.xs + 2,
  },
  cardBody: {},
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  infoLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
  },
  infoValue: {
    fontSize: typography.sizes.xs,
    color: colors.text,
    fontWeight: typography.weights.semibold,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs + 2,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dateText: {
    fontSize: typography.sizes.xs - 1,
    color: colors.textLight,
  },
  viewDetailText: {
    fontSize: typography.sizes.xs,
    color: colors.primary,
    fontWeight: typography.weights.bold,
  },
  footerLoader: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  footerLoaderText: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginLeft: spacing.xs,
  },
  endListText: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
  },
  emptyTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  emptySubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    textAlign: 'center',
    marginVertical: spacing.xs,
  },
  resetFilterBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: 6,
  },
  resetFilterBtnText: {
    fontSize: typography.sizes.xs,
    color: colors.text,
    fontWeight: typography.weights.bold,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  modalCloseBtn: {
    fontSize: typography.sizes.md,
    color: colors.textLight,
  },
  filterSectionTitle: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.primary,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.inputBg,
  },
  chipActive: {
    backgroundColor: colors.primary,
  },
  chipText: {
    fontSize: typography.sizes.xs - 1,
    color: colors.textLight,
    fontWeight: typography.weights.semibold,
  },
  chipTextActive: {
    color: colors.text,
    fontWeight: typography.weights.bold,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  clearBtn: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
  },
  clearBtnText: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    fontWeight: typography.weights.semibold,
  },
  applyBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderRadius: 8,
  },
  applyBtnText: {
    fontSize: typography.sizes.xs,
    color: colors.text,
    fontWeight: typography.weights.bold,
  },
});
