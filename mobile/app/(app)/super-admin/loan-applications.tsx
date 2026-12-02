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
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import apiClient from '../../../services/api';

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'in_review', label: 'In Review' },
  { key: 'verified', label: 'Verified' },
  { key: 'disbursed', label: 'Disbursed' },
  { key: 'rejected', label: 'Rejected' },
];

const UPDATE_STATUSES = ['new', 'in_review', 'verified', 'disbursed', 'rejected'];

const statusColor = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'disbursed' || s === 'verified' || s === 'approved') return '#059669';
  if (s === 'rejected' || s === 'declined') return '#DC2626';
  if (s === 'in_review' || s === 'in review' || s === 'pending') return '#D97706';
  return '#008A60';
};

const loanTypeLabel = (slug: string) =>
  (slug || 'personal loan').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export default function SuperAdminLoanApplicationsScreen() {
  const router = useRouter();
  const { isDark } = useTheme();
  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [selected, setSelected] = useState<any>(null);
  const [newStatus, setNewStatus] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (p = 1, refresh = false) => {
    try {
      if (p === 1 && !refresh) setLoading(true); else setRefreshing(true);
      const params: any = { page: p, limit: 20 };
      if (statusFilter !== 'all') params.status = statusFilter === 'in_review' ? 'in_review' : statusFilter;
      if (search.trim()) params.search = search.trim();
      const res = await apiClient.get('/crm/loan-applications', { params });
      const payload = res?.data?.data ?? res?.data ?? [];
      const rows = Array.isArray(payload) ? payload : payload?.data ?? [];
      setApplications((prev) => (p === 1 ? rows : [...prev, ...rows]));
      const pg = res?.data?.pagination;
      setTotalPages(pg?.totalPages || 1);
      setTotal(pg?.total || rows.length);
      setPage(p);
    } catch (e) {
      console.error('Failed to load loan applications', e);
      Alert.alert('Error', 'Failed to load loan applications');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => load(1), search ? 400 : 0);
    return () => clearTimeout(t);
  }, [load]);

  const openUpdate = (app: any) => {
    setSelected(app);
    setNewStatus((app.status || 'new').toLowerCase());
    setRemarks(app.remarks || '');
  };

  const submitStatus = async () => {
    if (!selected || !newStatus) return;
    try {
      setSaving(true);
      await apiClient.put(`/crm/loan-applications/${selected.id}/status`, {
        status: newStatus,
        remarks: remarks.trim() || undefined,
      });
      Alert.alert('Success', `Status updated to ${newStatus.toUpperCase()}`);
      setSelected(null);
      load(1, true);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to update status');
    } finally {
      setSaving(false);
    }
  };

  const renderItem = ({ item }: { item: any }) => {
    const sc = statusColor(item.status);
    const partnerName = [item.partner_first_name, item.partner_last_name].filter(Boolean).join(' ');
    return (
      <Card style={styles.card}>
        <View style={styles.cardTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.appName, { color: isDark ? colors.text : '#111827' }]}>
              {item.customer_name || '—'}
            </Text>
            <Text style={[styles.appSub, { color: colors.textLight }]}>
              {loanTypeLabel(item.loan_type_slug)}
              {item.city ? ` • ${item.city}` : ''}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: sc + '18' }]}>
            <Text style={[styles.statusText, { color: sc }]}>{(item.status || 'new').toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <Icon name="call" size={13} color={colors.textLight} />
          <Text style={[styles.metaText, { color: colors.textLight }]}>{item.mobile || '—'}</Text>
          {item.loan_amount ? (
            <>
              <Icon name="cash" size={13} color={colors.textLight} style={{ marginLeft: 10 }} />
              <Text style={[styles.metaText, { color: colors.textLight }]}>₹{Number(item.loan_amount).toLocaleString('en-IN')}</Text>
            </>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Icon name="person" size={13} color={colors.textLight} />
          <Text style={[styles.metaText, { color: colors.textLight }]}>
            {partnerName || 'Direct'} • {item.created_at ? new Date(item.created_at).toLocaleDateString('en-IN') : ''}
          </Text>
        </View>

        <TouchableOpacity style={styles.updateBtn} onPress={() => openUpdate(item)} activeOpacity={0.8}>
          <Icon name="create" size={14} color="#FFF" />
          <Text style={styles.updateBtnText}>Update Status</Text>
        </TouchableOpacity>
      </Card>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Icon name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: isDark ? colors.text : '#111827' }]}>Loan Applications</Text>
          <Text style={[styles.subtitle, { color: colors.textLight }]}>{total} total applications</Text>
        </View>
      </View>

      <View style={styles.searchWrap}>
        <Icon name="search" size={16} color={colors.textLight} />
        <TextInput
          style={[styles.searchInput, { color: isDark ? colors.text : '#111827', backgroundColor: isDark ? colors.card : '#F8FAFC' }]}
          placeholder="Search name, mobile, city..."
          placeholderTextColor={colors.textLight}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.chip, { backgroundColor: active ? '#008A60' : (isDark ? colors.card : '#F1F5F9'), borderColor: active ? '#008A60' : colors.border }]}
              onPress={() => setStatusFilter(f.key)}
            >
              <Text style={[styles.chipText, { color: active ? '#FFF' : colors.textLight }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#008A60" />
        </View>
      ) : (
        <FlatList
          data={applications}
          keyExtractor={(item, idx) => String(item.id || idx)}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(1, true)} tintColor="#008A60" />}
          onEndReached={() => { if (page < totalPages) load(page + 1); }}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <View style={styles.center}>
              <Icon name="document-text-outline" size={44} color={colors.textLight} />
              <Text style={[styles.emptyText, { color: colors.textLight }]}>No loan applications found</Text>
            </View>
          }
        />
      )}

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? colors.card : '#FFF' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: isDark ? colors.text : '#111827' }]}>Update Status</Text>
              <TouchableOpacity onPress={() => setSelected(null)}>
                <Icon name="close" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            {selected && (
              <>
                <Text style={[styles.modalSub, { color: colors.textLight }]}>
                  {selected.customer_name} • {loanTypeLabel(selected.loan_type_slug)}
                </Text>
                <Text style={[styles.fieldLabel, { color: colors.textLight }]}>Status</Text>
                <View style={styles.statusOptions}>
                  {UPDATE_STATUSES.map((s) => {
                    const active = newStatus === s;
                    return (
                      <TouchableOpacity
                        key={s}
                        style={[styles.statusOption, { borderColor: active ? '#008A60' : colors.border, backgroundColor: active ? '#008A60' + '12' : 'transparent' }]}
                        onPress={() => setNewStatus(s)}
                      >
                        <Text style={[styles.statusOptionText, { color: active ? '#008A60' : colors.textLight }]}>
                          {s.replace('_', ' ').toUpperCase()}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={[styles.fieldLabel, { color: colors.textLight }]}>Remarks (optional)</Text>
                <TextInput
                  style={[styles.remarksInput, { color: isDark ? colors.text : '#111827', borderColor: colors.border, backgroundColor: isDark ? colors.bg : '#F8FAFC' }]}
                  placeholder="Add remarks..."
                  placeholderTextColor={colors.textLight}
                  value={remarks}
                  onChangeText={setRemarks}
                  multiline
                />
                <TouchableOpacity style={styles.saveBtn} onPress={submitStatus} disabled={saving} activeOpacity={0.85}>
                  {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveBtnText}>Save Status</Text>}
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: 10,
  },
  backBtn: { padding: 6 },
  title: { fontSize: typography.sizes.xl, fontWeight: '800' },
  subtitle: { fontSize: typography.sizes.xs, marginTop: 2 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14 },
  chips: { paddingHorizontal: spacing.md, gap: 8, paddingBottom: spacing.sm },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  list: { padding: spacing.md, paddingTop: 4, gap: 10 },
  card: { padding: spacing.md },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  appName: { fontSize: 15, fontWeight: '800' },
  appSub: { fontSize: 12, marginTop: 2, textTransform: 'capitalize' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 10, fontWeight: '800' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  metaText: { fontSize: 12 },
  updateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#008A60',
    borderRadius: 8,
    paddingVertical: 9,
    marginTop: 12,
  },
  updateBtnText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: 10 },
  emptyText: { fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: spacing.md, paddingBottom: 30 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalSub: { fontSize: 12, marginBottom: 12, textTransform: 'capitalize' },
  fieldLabel: { fontSize: 11, fontWeight: '700', marginBottom: 6, marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  statusOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusOption: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1 },
  statusOptionText: { fontSize: 11, fontWeight: '800' },
  remarksInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    minHeight: 70,
    textAlignVertical: 'top',
    fontSize: 13,
    marginTop: 4,
  },
  saveBtn: {
    backgroundColor: '#008A60',
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
  },
  saveBtnText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
});
