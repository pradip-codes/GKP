import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  Alert,
  Linking,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { useTheme } from '../../../contexts/ThemeContext';
import { useAuth } from '../../../contexts/AuthContext';
import { canExportData } from '../../../utils/subAdminUtils';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import apiClient from '../../../services/api';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

const CATEGORIES = [
  { id: 'all', label: 'All Direct Leads' },
  { id: 'credit_card', label: 'Credit Cards' },
  { id: 'insurance', label: 'Insurance' },
];

const LEAD_STATUSES = ['verified', 'contacted', 'converted', 'rejected'];

const categoryLabel = (cat?: string) =>
  !cat || cat === 'credit_card' ? 'Credit Card' : cat === 'insurance' ? 'Insurance' : String(cat).replace(/_/g, ' ');

export default function SuperAdminLeadsScreen() {
  const { user } = useAuth();
  const canExport = canExportData(user);
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors);
  useTranslation();
  const router = useRouter();
  const [leads, setLeads] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [exporting, setExporting] = useState(false);

  // Status modal
  const [statusModalVisible, setStatusModalVisible] = useState(false);
  const [statusTarget, setStatusTarget] = useState<any>(null);
  const [statusUpdating, setStatusUpdating] = useState(false);

  // Create lead modal
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [leadForm, setLeadForm] = useState({ customerName: '', mobile: '', category: 'credit_card', bankName: '', cardName: '' });
  const [creating, setCreating] = useState(false);

  const loadLeads = useCallback(async (isRefresh = false, p = page, lim = limit) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const res = await apiClient.get('/card-applications', {
        params: {
          page: p,
          limit: lim,
          category: activeCategory !== 'all' ? activeCategory : undefined,
          search: search || undefined,
        },
      });
      if (res.data?.success) {
        setLeads(res.data.data || []);
        setTotal(res.data.pagination?.total || (res.data.data || []).length);
        setTotalPages(res.data.pagination?.totalPages || 1);
      } else {
        Alert.alert('Error', res.data?.message || 'Failed to load leads');
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || err.message || 'Failed to load direct leads');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, limit, activeCategory, search]);

  useEffect(() => {
    loadLeads(false, 1, limit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory, limit]);

  useEffect(() => {
    const t = setTimeout(() => loadLeads(false, 1, limit), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const goPage = (p: number) => {
    if (p < 1 || p > totalPages) return;
    setPage(p);
    loadLeads(false, p);
  };

  // Export CSV — same backend endpoint as website (/superadmin/crm/bulk-export)
  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const res = await apiClient.get('/superadmin/crm/bulk-export', { responseType: 'arraybuffer' });
      const bytes = new Uint8Array(res.data as ArrayBuffer);
      const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      let base64 = '';
      for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        base64 += B64[b0 >> 2] + B64[((b0 & 3) << 4) | (b1 >> 4)] + (i + 1 < bytes.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=') + (i + 2 < bytes.length ? B64[b2 & 63] : '=');
      }
      const uri = `${FileSystem.cacheDirectory}direct_leads_export_${Date.now()}.csv`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: 'Export Leads' });
      } else {
        Alert.alert('Export', `Saved to ${uri}`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err.message || 'Could not export leads');
    } finally {
      setExporting(false);
    }
  };

  const handleStatusUpdate = async (status: string) => {
    if (!statusTarget) return;
    try {
      setStatusUpdating(true);
      const res = await apiClient.put(`/card-applications/${statusTarget.id}/status`, { status });
      if (res.data?.success) {
        setStatusModalVisible(false);
        loadLeads(true);
      } else {
        Alert.alert('Error', res.data?.message || 'Failed to update status');
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update status');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleCreateLead = async () => {
    if (!leadForm.customerName.trim() || !leadForm.mobile.trim() || !leadForm.bankName.trim() || !leadForm.cardName.trim()) {
      Alert.alert('Required', 'Customer Name, Mobile, Bank/Provider, and Product/Card Name are required');
      return;
    }
    try {
      setCreating(true);
      const res = await apiClient.post('/card-applications', leadForm);
      if (res.data?.success) {
        Alert.alert('Success', res.data?.message || 'Direct lead created successfully');
        setCreateModalVisible(false);
        setLeadForm({ customerName: '', mobile: '', category: 'credit_card', bankName: '', cardName: '' });
        setPage(1);
        loadLeads(false, 1);
      } else {
        Alert.alert('Error', res.data?.message || 'Failed to create direct lead');
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to create direct lead');
    } finally {
      setCreating(false);
    }
  };

  const openWhatsApp = (lead: any) => {
    const phone = String(lead.mobile || '').replace(/\D/g, '');
    if (!phone) {
      Alert.alert('No Mobile', 'This lead has no mobile number');
      return;
    }
    const text = encodeURIComponent(`Hello ${lead.customer_name || ''}, this is regarding your ${lead.card_name || 'product'} application.`);
    Linking.openURL(`https://wa.me/${phone}?text=${text}`).catch(() =>
      Alert.alert('Error', 'WhatsApp is not installed on this device')
    );
  };

  const todayCount = leads.filter((l) => new Date(l.created_at).toDateString() === new Date().toDateString()).length;
  const ccCount = leads.filter((l) => !l.category || l.category === 'credit_card').length;
  const insCount = leads.filter((l) => l.category === 'insurance').length;

  const statusColor = (s?: string) => {
    switch ((s || 'verified').toLowerCase()) {
      case 'converted': return { bg: '#DCFCE7', text: '#166534' };
      case 'rejected': return { bg: colors.errorSoft, text: '#991B1B' };
      case 'contacted': return { bg: '#E0F2FE', text: '#0369A1' };
      default: return { bg: '#FEF3C7', text: '#92400E' };
    }
  };

  const renderLeadCard = ({ item }: { item: any }) => {
    const st = statusColor(item.status);
    return (
      <Card style={styles.leadCard}>
        <View style={styles.cardHeader}>
          <View style={styles.customerInfo}>
            <Text style={styles.customerName}>{item.customer_name || 'Customer'}</Text>
            <Text style={styles.leadIdText}>ID: LEAD-{String(item.id || '').slice(0, 8)}</Text>
            <Text style={styles.contactText}>
              <Icon name="phone" size={11} color={colors.textMid} /> {item.mobile || 'N/A'}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: st.bg }]}>
            <Text style={[styles.statusText, { color: st.text }]}>{(item.status || 'verified').toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.detailsRow}>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Date</Text>
            <Text style={styles.detailValue}>
              {item.created_at ? new Date(item.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
            </Text>
          </View>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Category</Text>
            <Text style={styles.detailValue}>{categoryLabel(item.category)}</Text>
          </View>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Bank / Provider</Text>
            <Text style={[styles.detailValue, { color: colors.primary }]}>{item.bank_name || '—'}</Text>
          </View>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Product / Card</Text>
            <Text style={styles.detailValue}>{item.card_name || '—'}</Text>
          </View>
        </View>

        <View style={styles.cardActions}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: '#1D4ED815' }]}
            onPress={() => { setStatusTarget(item); setStatusModalVisible(true); }}
          >
            <Icon name="edit" size={14} color={colors.primary} />
            <Text style={[styles.actionBtnText, { color: colors.primary }]}>Update Status</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: '#25D36618' }]}
            onPress={() => openWhatsApp(item)}
          >
            <Icon name="message-circle" size={14} color="#128C7E" />
            <Text style={[styles.actionBtnText, { color: '#128C7E' }]}>WhatsApp</Text>
          </TouchableOpacity>
        </View>
      </Card>
    );
  };

  const listHeader = (
    <View style={{ marginBottom: spacing.sm }}>
      {/* Top Action Buttons (Website Parity) */}
      <View style={styles.actionRowBtns}>
        {canExport && (
          <TouchableOpacity style={styles.secondaryBtn} onPress={handleExportCsv} disabled={exporting}>
            {exporting ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="download" size={14} color={colors.primary} />}
            <Text style={styles.secondaryBtnText}>Export CSV</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.exportBtn} onPress={() => setCreateModalVisible(true)}>
          <Icon name="plus" size={14} color="#fff" />
          <Text style={styles.exportBtnText}>Apply Direct Lead</Text>
        </TouchableOpacity>
      </View>

      {/* 4 KPI Cards (Website 2x2 Grid) */}
      <View style={styles.statsRow}>
        <View style={styles.statChip}>
          <Text style={styles.statLabel}>Total Direct Leads</Text>
          <Text style={[styles.statNum, { color: colors.primary }]}>{total}</Text>
        </View>
        <View style={styles.statChip}>
          <Text style={styles.statLabel}>Active Batch (Today)</Text>
          <Text style={[styles.statNum, { color: colors.primary }]}>{todayCount}</Text>
        </View>
        <View style={styles.statChip}>
          <Text style={styles.statLabel}>Credit Card Leads</Text>
          <Text style={[styles.statNum, { color: colors.primary }]}>{ccCount}</Text>
        </View>
        <View style={styles.statChip}>
          <Text style={styles.statLabel}>Insurance Leads</Text>
          <Text style={[styles.statNum, { color: '#D97706' }]}>{insCount}</Text>
        </View>
      </View>

      {/* Category Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
        {CATEGORIES.map((cat) => {
          const active = activeCategory === cat.id;
          const catIcon = cat.id === 'credit_card' ? 'credit-card' : cat.id === 'insurance' ? 'shield' : 'list';
          return (
            <TouchableOpacity
              key={cat.id}
              style={[styles.categoryBtn, active && styles.categoryBtnActive]}
              onPress={() => { setActiveCategory(cat.id); setPage(1); }}
            >
              <Icon name={catIcon as any} size={13} color={active ? '#FFFFFF' : colors.textMid} />
              <Text style={[styles.categoryBtnText, active && styles.categoryBtnTextActive]}>{cat.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Search & Refresh */}
      <View style={styles.searchRow}>
        <View style={styles.searchInputWrap}>
          <Icon name="search" size={16} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by customer name, mobile, bank..."
            placeholderTextColor={colors.textLight}
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={() => { setPage(1); loadLeads(false, 1, limit); }}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Icon name="x" size={15} color={colors.textLight} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity style={styles.iconActionBtn} onPress={() => loadLeads(true)}>
          <Icon name="refresh-cw" size={15} color={colors.primary} />
        </TouchableOpacity>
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
          <Text style={styles.headerTitle}>Direct Product Leads</Text>
        </View>
      </View>

      {/* Leads List */}
      {loading && leads.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading direct product leads...</Text>
        </View>
      ) : (
        <FlatList
          data={leads}
          keyExtractor={(item, index) => item.id || item._id || String(index)}
          renderItem={renderLeadCard}
          ListHeaderComponent={listHeader}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadLeads(true)} colors={[colors.primary]} />}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Icon name="inbox" size={40} color={colors.textLight} />
              <Text style={styles.emptyTitle}>No direct leads found</Text>
              <Text style={styles.emptySub}>Try searching with different criteria.</Text>
            </View>
          }
          ListFooterComponent={
            <View style={styles.paginationFooter}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {[10, 25, 50].map((n) => (
                  <TouchableOpacity
                    key={n}
                    onPress={() => { setLimit(n); setPage(1); }}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: limit === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: limit === n ? '#fff' : colors.text }}>{n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.pageInfo}>Page {page} of {totalPages} ({total} total leads)</Text>
              {totalPages > 1 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity style={[styles.pageBtn, page <= 1 && { opacity: 0.45 }]} disabled={page <= 1} onPress={() => goPage(page - 1)}>
                    <Text style={styles.pageBtnText}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.pageBtn, page >= totalPages && { opacity: 0.45 }]} disabled={page >= totalPages} onPress={() => goPage(page + 1)}>
                    <Text style={styles.pageBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          }
        />
      )}

      {/* Status Update Modal */}
      <Modal visible={statusModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Update Lead Status</Text>
              <TouchableOpacity onPress={() => setStatusModalVisible(false)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalLabel}>{statusTarget?.customer_name} • {statusTarget?.mobile}</Text>
            <View style={styles.statusOptions}>
              {LEAD_STATUSES.map((st) => (
                <TouchableOpacity
                  key={st}
                  style={[styles.statusOptionBtn, (statusTarget?.status || 'verified') === st && styles.activeStatusOptionBtn]}
                  onPress={() => handleStatusUpdate(st)}
                  disabled={statusUpdating}
                >
                  {statusUpdating ? <ActivityIndicator size="small" color="#fff" /> : (
                    <Text style={[styles.statusOptionText, (statusTarget?.status || 'verified') === st && styles.activeStatusOptionText]}>
                      {st.charAt(0).toUpperCase() + st.slice(1)}
                    </Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Lead Modal */}
      <Modal visible={createModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Direct Lead</Text>
              <TouchableOpacity onPress={() => setCreateModalVisible(false)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            {([
              ['customerName', 'Customer Name *'],
              ['mobile', 'Mobile *'],
              ['bankName', 'Bank / Provider *'],
              ['cardName', 'Product / Card Name *'],
            ] as const).map(([key, label]) => (
              <View key={key} style={{ marginBottom: 10 }}>
                <Text style={styles.modalLabel}>{label}</Text>
                <TextInput
                  style={styles.formInput}
                  value={(leadForm as any)[key]}
                  onChangeText={(t) => setLeadForm({ ...leadForm, [key]: t })}
                  keyboardType={key === 'mobile' ? 'phone-pad' : 'default'}
                />
              </View>
            ))}
            <Text style={styles.modalLabel}>Category</Text>
            <View style={styles.statusOptions}>
              {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.statusOptionBtn, leadForm.category === c.id && styles.activeStatusOptionBtn]}
                  onPress={() => setLeadForm({ ...leadForm, category: c.id })}
                >
                  <Text style={[styles.statusOptionText, leadForm.category === c.id && styles.activeStatusOptionText]}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setCreateModalVisible(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleCreateLead} disabled={creating}>
                {creating ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveBtnText}>Create Lead</Text>}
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
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: spacing.sm,
  },
  statChip: {
    width: '48.5%',
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  statNum: {
    fontSize: 18,
    fontWeight: '800',
    color: C.primary,
    marginTop: 2,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textLight,
  },
  categoryRow: {
    gap: 8,
    paddingVertical: spacing.sm,
  },
  categoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  categoryBtnActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  categoryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  categoryBtnTextActive: {
    color: '#FFFFFF',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
  },
  searchInput: {
    flex: 1,
    height: 40,
    marginLeft: spacing.xs,
    fontSize: 13,
    color: C.text,
  },
  iconActionBtn: {
    padding: 11,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  actionRowBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: C.primary,
    backgroundColor: C.card,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.primary,
  },
  exportBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  exportBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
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
  leadCard: {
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
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  customerInfo: {
    flex: 1,
  },
  customerName: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  leadIdText: {
    fontSize: 11,
    fontWeight: '700',
    color: C.primary,
    marginTop: 2,
  },
  contactText: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 2,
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
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    backgroundColor: C.bgTertiary,
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.sm,
    gap: 6,
  },
  detailItem: {
    minWidth: '45%',
    flexGrow: 1,
  },
  detailLabel: {
    fontSize: 10,
    color: C.textLight,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
    paddingTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    gap: 5,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  paginationFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    marginBottom: 16,
    paddingHorizontal: 2,
  },
  pageBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: C.primary,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  pageInfo: {
    fontSize: 11,
    color: C.textMid,
    fontWeight: '600',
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
    marginBottom: spacing.sm,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: C.text,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
    marginBottom: 6,
    marginTop: 4,
  },
  statusOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: spacing.sm,
  },
  statusOptionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
  },
  activeStatusOptionBtn: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  statusOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  activeStatusOptionText: {
    color: '#FFFFFF',
  },
  formInput: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    color: C.text,
    backgroundColor: C.bg,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: C.borderLight,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.textMid,
  },
  saveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: C.primary,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
});
};;
