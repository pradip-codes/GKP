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
import { useTheme } from '../../../contexts/ThemeContext';
import { colors } from '../../../theme/colors';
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
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


export default function SuperAdminBanksScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();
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
  const [bankForm, setBankForm] = useState({ name: '', short_code: '', is_active: true });
  const [bankSaving, setBankSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'credit_card' | 'loans'>('all');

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
    setBankForm({ name: '', short_code: '', is_active: true });
    setBankModalVisible(true);
  };

  const openEditBank = (b: any) => {
    setEditingBank(b);
    setBankForm({
      name: b.name || b.bank_name || '',
      short_code: b.short_code || b.code || '',
      is_active: b.is_active !== false,
    });
    setBankModalVisible(true);
  };

  const handleSaveBank = async () => {
    if (!bankForm.name.trim() || !bankForm.short_code.trim()) {
      return Alert.alert('Validation', 'Bank name and short code are required');
    }
    try {
      setBankSaving(true);
      const payload = { name: bankForm.name.trim(), short_code: bankForm.short_code.trim().toUpperCase(), is_active: bankForm.is_active };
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

  const filteredBanks = banks.filter((b) => {
    if (!search.trim()) return true;
    const name = b.name || b.bank_name || '';
    return name.toLowerCase().includes(search.toLowerCase());
  });

  const renderBankCard = ({ item }: { item: any }) => (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.bankNameWrap}>
          <Icon name="shield" size={18} color="#2563EB" />
          <Text style={styles.bankName}>{item.name || item.bank_name || 'Partner Bank'}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: item.is_active !== false ? '#DCFCE7' : colors.errorSoft }]}>
          <Text style={[styles.statusText, { color: item.is_active !== false ? '#15803D' : '#991B1B' }]}>
            {item.is_active !== false ? 'ACTIVE' : 'INACTIVE'}
          </Text>
        </View>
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
          <Icon name="user-check" size={14} color="#008A60" />
          <Text style={styles.assignBtnText}>{i18n.t('banks.assign_operation_head','Assign Operation Head')} </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconActionBtn} onPress={() => openEditBank(item)}>
          <Icon name="edit-2" size={15} color="#008A60" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconActionBtn} onPress={() => setDeleteTarget(item)}>
          <Icon name="trash-2" size={15} color={colors.error} />
        </TouchableOpacity>
      </View>
    </Card>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="arrow-left" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{i18n.t('banks.bank_partners','Bank Partners')} </Text>
          <Text style={styles.headerSubtitle}>{i18n.t('banks.manage_bank_integrations_operation_heads','Manage bank integrations & operation heads')} </Text>
        </View>
      </View>

      {/* Category filter — website parity (credit_card / loans) */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: spacing.md, marginBottom: 8 }}>
        {([['all', 'All'], ['credit_card', 'Credit Cards'], ['loans', 'Loans / NBFC']] as const).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.catChip, categoryFilter === key && styles.catChipActive]}
            onPress={() => setCategoryFilter(key)}
          >
            <Text style={[styles.catChipText, categoryFilter === key && { color: '#fff' }]}>{label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity style={[styles.catChip, { backgroundColor: '#008A60', marginLeft: 'auto' }]} onPress={openAddBank}>
          <Icon name="plus" size={14} color="#fff" />
          <Text style={[styles.catChipText, { color: '#fff' }]}> Add Bank</Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar */}
      <View style={styles.searchBarWrap}>
        <View style={styles.searchInputWrap}>
          <Icon name="search" size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('banks.search_banks','Search banks...')}
            placeholderTextColor="#94A3B8"
            value={search}
            onChangeText={setSearch}
          />
        </View>
      </View>

      {/* Content */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={'#008A60'} />
          <Text style={styles.loadingText}>{i18n.t('banks.fetching_partner_banks','Fetching partner banks...')} </Text>
        </View>
      ) : (
        <FlatList
          data={filteredBanks}
          keyExtractor={(item, index) => item.id || item._id || String(index)}
          renderItem={renderBankCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} colors={['#008A60']} />
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Icon name="briefcase" size={40} color="#94A3B8" />
              <Text style={styles.emptyTitle}>{i18n.t('banks.no_banks_found','No banks found')} </Text>
              <Text style={styles.emptySub}>{i18n.t('banks.no_banks_match_your_search_criteria','No banks match your search criteria.')} </Text>
            </View>
          }
        />
      )}

      {/* Bank Add/Edit Modal — website parity */}
      <Modal visible={bankModalVisible} transparent animationType="fade" onRequestClose={() => setBankModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{editingBank ? 'Edit Bank' : 'Add Bank'}</Text>
            <Text style={styles.modalLabel}>Bank Name *</Text>
            <TextInput style={styles.modalInput} placeholder="e.g. HDFC Bank" placeholderTextColor={colors.textLight} value={bankForm.name} onChangeText={(t) => setBankForm({ ...bankForm, name: t })} />
            <Text style={styles.modalLabel}>Short Code *</Text>
            <TextInput style={styles.modalInput} placeholder="e.g. HDFC" placeholderTextColor={colors.textLight} value={bankForm.short_code} onChangeText={(t) => setBankForm({ ...bankForm, short_code: t.toUpperCase() })} autoCapitalize="characters" />
            <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }} onPress={() => setBankForm({ ...bankForm, is_active: !bankForm.is_active })}>
              <View style={[styles.checkbox, bankForm.is_active && { backgroundColor: '#008A60', borderColor: '#008A60' }]}>
                {bankForm.is_active && <Icon name="check" size={14} color="#fff" />}
              </View>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>Active</Text>
            </TouchableOpacity>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setBankModalVisible(false)} disabled={bankSaving}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleSaveBank} disabled={bankSaving}>
                {bankSaving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>{editingBank ? 'Update' : 'Create'}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Confirm Modal */}
      <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
        <View style={styles.modalBackdrop}>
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
                    <Icon name="check" size={16} color="#2563EB" />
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
  },
  searchInput: {
    flex: 1,
    height: 40,
    marginLeft: spacing.xs,
    fontSize: 14,
    color: '#1E293B',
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
  card: {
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
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  bankNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bankName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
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
    backgroundColor: colors.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  detailCol: {
    flex: 1,
  },
  label: {
    fontSize: 10,
    color: colors.textLight,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  val: {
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
  assignBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  assignBtnText: {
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
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
  },
  modalSub: {
    fontSize: 13,
    color: colors.textMid,
    marginBottom: spacing.md,
  },
  bold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  selectLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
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
    borderColor: colors.border,
    marginBottom: 6,
  },
  activeAdminItem: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  adminItemName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  activeAdminText: {
    color: '#2563EB',
  },
  adminItemSub: {
    fontSize: 11,
    color: colors.textMid,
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
    backgroundColor: '#008A60',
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
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  catChipActive: {
    backgroundColor: '#008A60',
    borderColor: '#008A60',
  },
  catChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMid,
  },
  iconActionBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#E8F5F0',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
    marginTop: 10,
    marginBottom: 4,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: colors.text,
    backgroundColor: colors.bg,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: colors.borderLight,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMid,
  },
  modalSaveBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: '#008A60',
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
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
