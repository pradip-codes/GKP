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
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import {
  fetchSuperAdminLeads,
  updateLeadStatus,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


export default function SuperAdminLeadsScreen() {
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const [leads, setLeads] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [exporting, setExporting] = useState(false);

  // Export CSV — same backend endpoint as website (/superadmin/crm/bulk-export)
  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const res = await apiClient.get('/superadmin/crm/bulk-export', { responseType: 'arraybuffer' });
      const bytes = new Uint8Array(res.data as ArrayBuffer);
      // Pure-JS base64 encode — global.btoa is unreliable in Hermes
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
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [selectedLead, setSelectedLead] = useState<any>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [statusNotes, setStatusNotes] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);

  const statuses = ['ALL', 'NEW', 'IN_PROGRESS', 'CONVERTED', 'REJECTED'];
  const sources = ['ALL', 'PARTNER', 'EMPLOYEE', 'CUSTOMER', 'DIRECT'];

  const loadLeads = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const params: any = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter !== 'ALL') params.status = statusFilter.toLowerCase();

      const res = await fetchSuperAdminLeads(params);
      const list = Array.isArray(res) ? res : res.data || res.leads || [];
      setLeads(list);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load leads');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const handleUpdateStatus = async () => {
    if (!selectedLead || !newStatus) return;
    setActionLoading(true);
    try {
      await updateLeadStatus(selectedLead.id || selectedLead._id, newStatus.toLowerCase(), statusNotes);
      Alert.alert('Success', `Lead marked as ${newStatus}`);
      setModalVisible(false);
      setSelectedLead(null);
      loadLeads();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update lead status');
    } finally {
      setActionLoading(false);
    }
  };

  const openStatusModal = (lead: any) => {
    setSelectedLead(lead);
    setNewStatus(lead.status?.toUpperCase() || 'NEW');
    setStatusNotes('');
    setModalVisible(true);
  };

  const getStatusColor = (status: string) => {
    switch (status?.toUpperCase()) {
      case 'CONVERTED':
      case 'APPROVED':
        return { bg: colors.successSoft, text: '#065F46' };
      case 'IN_PROGRESS':
      case 'PROCESSING':
        return { bg: colors.warningSoft, text: '#92400E' };
      case 'REJECTED':
        return { bg: colors.errorSoft, text: '#991B1B' };
      default:
        return { bg: '#E0F2FE', text: '#0369A1' };
    }
  };

  const renderLeadCard = ({ item }: { item: any }) => {
    const statusTheme = getStatusColor(item.status);
    const leadId = item.lead_no || item.id || item._id;
    const isSelected = selectedLeadIds.includes(leadId);

    return (
      <Card style={styles.leadCard}>
        <View style={styles.cardHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity onPress={() => {
              if (isSelected) {
                setSelectedLeadIds(selectedLeadIds.filter(id => id !== leadId));
              } else {
                setSelectedLeadIds([...selectedLeadIds, leadId]);
              }
            }}>
              <View style={[styles.checkbox, { 
                backgroundColor: isSelected ? '#2563EB' : colors.borderLight,
                borderColor: isSelected ? '#2563EB' : colors.border 
              }]}>
                {isSelected && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '900' }}>✓</Text>}
              </View>
            </TouchableOpacity>
            <View style={styles.customerInfo}>
              <Text style={styles.customerName}>{item.customer_name || item.name || 'Lead Contact'}</Text>
              <Text style={styles.contactText}>
                <Icon name="phone" size={12} color="#64748B" /> {item.mobile || item.phone || 'N/A'}
              </Text>
              {item.email ? (
                <Text style={styles.contactText}>
                  <Icon name="mail" size={12} color="#64748B" /> {item.email}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: statusTheme.bg }]}>
            <Text style={[styles.statusText, { color: statusTheme.text }]}>
              {item.status?.toUpperCase() || 'NEW'}
            </Text>
          </View>
        </View>

        <View style={styles.detailsRow}>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>{i18n.t('leads.product','Product')} </Text>
            <Text style={styles.detailValue}>{item.product_name || item.category || 'Financial Product'}</Text>
          </View>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>{i18n.t('leads.partner_source','Partner / Source')} </Text>
            <Text style={styles.detailValue}>{item.partner_name || item.source || 'Direct'}</Text>
          </View>
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>{i18n.t('leads.date','Date')} </Text>
            <Text style={styles.detailValue}>
              {item.created_at ? new Date(item.created_at).toLocaleDateString() : 'Recent'}
            </Text>
          </View>
        </View>

        <View style={styles.cardActions}>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => openStatusModal(item)}
          >
            <Icon name="edit" size={14} color="#2563EB" />
            <Text style={styles.actionBtnText}>{i18n.t('leads.update_status','Update Status')} </Text>
          </TouchableOpacity>
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="arrow-left" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{i18n.t('leads.lead_management','Lead Management')} </Text>
          <Text style={styles.headerSubtitle}>{i18n.t('leads.real_time_crm_customer_pipeline','Real-time CRM customer pipeline')} </Text>
        </View>
      </View>

      {/* Search & Filter Bar */}
      <View style={styles.searchBarWrap}>
        <View style={styles.searchInputWrap}>
          <Icon name="search" size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('leads.search_by_customer_name_or_phone','Search by customer name or phone...')}
            placeholderTextColor="#94A3B8"
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={() => loadLeads()}
          />
        </View>

        <TouchableOpacity style={styles.exportBtn} onPress={handleExportCsv} disabled={exporting}>
          {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={14} color="#fff" />}
          <Text style={styles.exportBtnText}>Export CSV</Text>
        </TouchableOpacity>

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={statuses}
          keyExtractor={(item) => item}
          contentContainerStyle={styles.filterList}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.filterChip, statusFilter === item && styles.activeFilterChip]}
              onPress={() => setStatusFilter(item)}
            >
              <Text style={[styles.filterChipText, statusFilter === item && styles.activeFilterChipText]}>
                {item}
              </Text>
            </TouchableOpacity>
          )}
        />

        {/* Source Filter */}
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={sources}
          keyExtractor={(item) => item}
          contentContainerStyle={styles.filterList}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.filterChip, sourceFilter === item && styles.activeFilterChip]}
              onPress={() => setSourceFilter(item)}
            >
              <Text style={[styles.filterChipText, sourceFilter === item && styles.activeFilterChipText]}>
                {item}
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>

      {/* Leads List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={'#008A60'} />
          <Text style={styles.loadingText}>{i18n.t('leads.fetching_dynamic_leads','Fetching dynamic leads...')} </Text>
        </View>
      ) : (
        <FlatList
          data={leads}
          keyExtractor={(item, index) => item.id || item._id || String(index)}
          renderItem={renderLeadCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadLeads(true)} colors={['#008A60']} />
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Icon name="inbox" size={40} color="#94A3B8" />
              <Text style={styles.emptyTitle}>{i18n.t('leads.no_leads_found','No leads found')} </Text>
              <Text style={styles.emptySub}>{i18n.t('leads.try_searching_with_different_criteria','Try searching with different criteria.')} </Text>
            </View>
          }
        />
      )}

      {/* Status Update Modal */}
      <Modal visible={modalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('leads.update_lead_status','Update Lead Status')} </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalLabel}>{i18n.t('leads.select_status','Select Status:')} </Text>
            <View style={styles.statusOptions}>
              {['NEW', 'IN_PROGRESS', 'CONVERTED', 'REJECTED'].map((st) => (
                <TouchableOpacity
                  key={st}
                  style={[styles.statusOptionBtn, newStatus === st && styles.activeStatusOptionBtn]}
                  onPress={() => setNewStatus(st)}
                >
                  <Text style={[styles.statusOptionText, newStatus === st && styles.activeStatusOptionText]}>
                    {st}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.modalLabel}>{i18n.t('leads.action_notes_optional','Action Notes (Optional):')} </Text>
            <TextInput
              style={styles.notesInput}
              placeholder={i18n.t('leads.add_remark_or_follow_up_details','Add remark or follow up details...')}
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={3}
              value={statusNotes}
              onChangeText={setStatusNotes}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.cancelBtnText}>{i18n.t('leads.cancel','Cancel')} </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleUpdateStatus}
                disabled={actionLoading}
              >
                {actionLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>{i18n.t('leads.save_status','Save Status')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgTertiary,
  },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    marginRight: spacing.md,
    padding: spacing.xs,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 2,
  },
  searchBarWrap: {
    backgroundColor: colors.card,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.borderLight,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    height: 40,
    marginLeft: spacing.xs,
    fontSize: 14,
    color: '#1E293B',
  },
  filterList: {
    gap: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.borderLight,
    marginRight: 6,
  },
  activeFilterChip: {
    backgroundColor: '#008A60',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#008A60',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginLeft: 'auto',
    alignSelf: 'center',
  },
  exportBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeFilterChipText: {
    color: '#fff',
  },
  listContent: {
    padding: spacing.md,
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
    color: colors.textMid,
  },
  leadCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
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
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 4,
  },
  contactText: {
    fontSize: 12,
    color: colors.textMid,
    marginBottom: 2,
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
    justifyContent: 'space-between',
    backgroundColor: colors.bgTertiary,
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.sm,
  },
  detailItem: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 10,
    color: colors.textLight,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.xs,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
    gap: 4,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#475569',
    marginTop: spacing.sm,
  },
  emptySub: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
  },
  modalLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },
  statusOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.md,
  },
  statusOptionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.borderLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activeStatusOptionBtn: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  statusOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  activeStatusOptionText: {
    color: '#fff',
  },
  notesInput: {
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    padding: spacing.sm,
    fontSize: 14,
    color: '#1E293B',
    textAlignVertical: 'top',
    height: 70,
    marginBottom: spacing.lg,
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
    backgroundColor: colors.borderLight,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMid,
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#2563EB',
    minWidth: 100,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
