import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, RefreshControl, Alert, Share, Platform,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import apiClient from '../../services/api';
import { BankCardEditModal } from '../../components/admin/BankCardEditModal';
import { BankCardReportsModal } from '../../components/admin/BankCardReportsModal';
import { SearchPickerModal, searchExecutives } from '../../components/admin/SearchPickerModal';
import { DISPATCH_STAGES, FINAL_STAGES, QD_STATUSES, bankCardBase, isSbiBank } from '../../components/admin/bankCards';
import { buildApplicationsExportCsv, exportCsvFile } from '../../utils/csvExport';
import { canExportData } from '../../utils/subAdminUtils';

const inr = (n: any) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// The list also includes rows from the main applications table, which use the lower-case statuses.
const FINAL_STAGE_FILTERS = ['', ...FINAL_STAGES, 'operational_verified', 'disbursed', 'cancelled'];
const SBI_STAGE_FILTERS = ['', ...FINAL_STAGES];
const QD_FILTERS = ['', ...QD_STATUSES];
const DISPATCH_FILTERS = ['', ...DISPATCH_STAGES];
const SBI_CATEGORIES = ['', 'Simply Save', 'Simply Click', 'Prime', 'Elite', 'Pulse'];
const CATEGORIES = ['', 'Simply Save', 'Regalia', 'Infinia', 'Diners', 'Millennia', 'Other'];

const stageColor = (s: string) => {
  const v = (s || '').toLowerCase();
  if (v.includes('approv') || v.includes('disburs') || v.includes('deliver')) return '#EA580C';
  if (v.includes('declin') || v.includes('reject') || v.includes('cancel')) return '#DC2626';
  if (v.includes('verif') || v.includes('pan') || v.includes('operational')) return '#8B5CF6';
  if (v.includes('pending') || v.includes('pack') || v.includes('dispatch')) return '#D97706';
  return '#EA580C';
};

const unwrap = (d: any) => {
  const b = d?.data ?? d;
  const i = b?.data ?? b;
  return i;
};

export default function AdminBankApplicationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { colors: C, isDark } = useTheme();
  const accent = isDark ? C.primaryDark : C.primary; // solid enough for white text in dark mode
  const [exporting, setExporting] = useState(false);

  const [banks, setBanks] = useState<any[]>([]);
  const [selectedBank, setSelectedBank] = useState<any>(null);
  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [finalStage, setFinalStage] = useState('');
  const [qdStatus, setQdStatus] = useState('');
  const [dispatchStage, setDispatchStage] = useState('');
  const [category, setCategory] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Detail + actions
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'overview' | 'timeline'>('overview');
  const [timeline, setTimeline] = useState<any[]>([]);
  const [detailSource, setDetailSource] = useState<'bank-card' | 'application' | null>(null);
  const [editing, setEditing] = useState<{ record: any; tab: 'details' | 'status' } | null>(null);
  const [showReports, setShowReports] = useState(false);
  const [showExecutivePicker, setShowExecutivePicker] = useState(false);
  const [processByName, setProcessByName] = useState('');
  const sbi = isSbiBank(selectedBank);
  const categories = sbi ? SBI_CATEGORIES : CATEGORIES;
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({ customer_name: '', customer_mobile: '', pan_number: '', resident_pincode: '', credit_card_category: 'Simply Save', process_by: '' });
  const [submitting, setSubmitting] = useState(false);

  // Load banks once
  useEffect(() => {
    apiClient.get('/banks', { params: { limit: 200 } }).then(r => {
      const i = unwrap(r.data);
      const list = Array.isArray(i) ? i : (i?.banks || i?.data || []);
      setBanks(list.filter((b: any) => b.is_active !== false));
    }).catch(() => {});
  }, []);

  const listFilters = (): Record<string, any> => {
    const q = search.trim() || undefined;
    return sbi
      ? { search: q, finalStage: finalStage || undefined, qdStatus: qdStatus || undefined, dispatchStatus: dispatchStage || undefined, cardCategory: category || undefined }
      : { bank_id: selectedBank?.id, search: q, final_stage: finalStage || undefined, qd_status: qdStatus || undefined, dispatch_stage: dispatchStage || undefined, category: category || undefined };
  };

  const load = useCallback(async (p = 1, isRefresh = false) => {
    if (!selectedBank) { setLoading(false); return; }
    try {
      isRefresh ? setRefreshing(true) : setLoading(true);
      const res = await apiClient.get(bankCardBase(sbi), { params: { page: p, limit: 20, ...listFilters() } });
      const i = unwrap(res.data);
      const list = Array.isArray(i) ? i : (i?.applications || i?.data || []);
      const pg = i?.pagination || res.data?.pagination || {};
      setApplications(list);
      setTotal(pg.total ?? list.length);
      setTotalPages(pg.totalPages || pg.total_pages || Math.max(1, Math.ceil((pg.total ?? list.length) / 20)));
      setPage(p);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to load bank applications');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [selectedBank, search, finalStage, qdStatus, dispatchStage, category]);

  useEffect(() => { load(1); }, [load]);
  useEffect(() => { setPage(1); }, [selectedBank, search, finalStage, qdStatus, dispatchStage, category]);

  const openDetail = async (app: any) => {
    setDetail(app); setDetailSource(null); setDetailTab('overview'); setTimeline([]); setDetailLoading(true);
    const id = app.id || app.application_id;
    try {
      const res = await apiClient.get(`${bankCardBase(sbi)}/${id}`);
      const i = unwrap(res.data);
      const record = i?.application || i || app;
      setDetail(record);
      // Rows from the main applications table lack the bank-card columns and are edited on the application screen
      setDetailSource(sbi || 'curable_solved' in record ? 'bank-card' : 'application');
      const t = sbi ? unwrap((await apiClient.get(`${bankCardBase(true)}/${id}/timeline`)).data) : i?.timeline;
      setTimeline(Array.isArray(t) ? t : []);
    } catch { /* keep list data */ }
    finally { setDetailLoading(false); }
  };

  const closeDetailThen = (next: () => void) => {
    setDetail(null);
    // iOS cannot present a new modal while the previous one is still closing
    if (Platform.OS === 'ios') setTimeout(next, 400);
    else next();
  };

  const submitAdd = async () => {
    const f = addForm;
    if (!selectedBank || !f.customer_name.trim() || !f.customer_mobile.trim() || !f.pan_number.trim()) {
      Alert.alert('Required', 'Bank, customer name, mobile and PAN are required'); return;
    }
    try {
      setSubmitting(true);
      await apiClient.post(bankCardBase(sbi), {
        bank_id: sbi ? undefined : selectedBank.id,
        customer_name: f.customer_name.trim(),
        customer_mobile: f.customer_mobile.trim(),
        pan_number: f.pan_number.trim().toUpperCase(),
        resident_pincode: f.resident_pincode.trim() || undefined,
        credit_card_category: f.credit_card_category,
        process_by: f.process_by || undefined,
      });
      Alert.alert('Success', 'Application created');
      setShowAddModal(false);
      setAddForm({ customer_name: '', customer_mobile: '', pan_number: '', resident_pincode: '', credit_card_category: 'Simply Save', process_by: '' });
      load(1, true);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to create application');
    } finally { setSubmitting(false); }
  };

  const shareApp = (app: any) => {
    Share.share({ message: `Application ${app.application_no || app.id} — ${app.customer_name || ''} (${app.customer_mobile || ''}) | ${app.credit_card_category || 'Card'} | Status: ${app.final_stage || app.status || 'Pending'}` }).catch(() => {});
  };

  const activeFilterCount = [finalStage, qdStatus, dispatchStage, category].filter(Boolean).length;

  const stats = {
    total,
    pending: applications.filter(a => !['approved', 'declined', 'disbursed', 'cancelled'].includes(String(a.final_stage || a.status || '').toLowerCase())).length,
    approved: applications.filter(a => String(a.final_stage || a.status || '').toLowerCase().includes('approv')).length,
    declined: applications.filter(a => String(a.final_stage || a.status || '').toLowerCase().includes('declin')).length,
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.md, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 6, marginRight: 8 }}>
          <Icon name="arrow-left" size={20} color={C.text} />
        </TouchableOpacity>
        <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: C.text }} numberOfLines={1}>
          {selectedBank ? `${selectedBank.name || selectedBank.bank_name} Applications` : 'Bank Applications'}
        </Text>
        {selectedBank && canExportData(user) && (
          <TouchableOpacity
            onPress={async () => {
              if (exporting) return;
              setExporting(true);
              try {
                let list = applications;
                try {
                  const res = await apiClient.get(bankCardBase(sbi), {
                    params: { page: 1, limit: 1000, ...listFilters() },
                  });
                  const inner = unwrap(res.data);
                  const arr = Array.isArray(inner) ? inner : (inner?.applications || inner?.data || []);
                  if (arr.length > 0) list = arr;
                } catch { /* fallback */ }
                if (!list.length) {
                  Alert.alert('Export', 'No bank applications available to export.');
                  return;
                }
                const { csv, filename } = buildApplicationsExportCsv(list, {
                  user,
                  bankFilter: selectedBank.short_code || selectedBank.name || 'all',
                });
                await exportCsvFile(filename, csv, 'Export Bank Applications CSV');
              } catch (e: any) {
                Alert.alert('Export Failed', e?.message || 'Could not export applications');
              } finally {
                setExporting(false);
              }
            }}
            disabled={exporting}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: accent, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 6, opacity: exporting ? 0.6 : 1 }}
          >
            <Icon name="download" size={13} color="#fff" />
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>{exporting ? '...' : 'CSV'}</Text>
          </TouchableOpacity>
        )}
        {selectedBank && canExportData(user) && (
          <TouchableOpacity onPress={() => { setProcessByName(''); setAddForm(f => ({ ...f, process_by: '', credit_card_category: categories[1] })); setShowAddModal(true); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: accent, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 6 }}>
            <Icon name="add" size={13} color="#fff" />
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>Add</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => setShowFilter(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
          <Icon name="filter" size={13} color={C.text} />
          <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }}>Filter{activeFilterCount ? ` (${activeFilterCount})` : ''}</Text>
        </TouchableOpacity>
      </View>

      {/* Bank selector */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md, gap: 8, paddingVertical: 10 }}>
        {banks.map((b: any) => {
          const active = selectedBank?.id === b.id;
          return (
            <TouchableOpacity
              key={b.id}
              onPress={() => { setFinalStage(''); setQdStatus(''); setDispatchStage(''); setCategory(''); setApplications([]); setSelectedBank(active ? null : b); }}
              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 99, borderWidth: 1.5, borderColor: active ? accent : C.border, backgroundColor: active ? accent : C.card, flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              {(b.logo_url || b.logo) ? (
                <Icon name="business" size={13} color={active ? '#fff' : accent} />
              ) : null}
              <Text style={{ fontSize: 12, fontWeight: active ? '800' : '600', color: active ? '#fff' : C.text }} numberOfLines={1}>
                {b.name || b.bank_name || b.short_code}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {selectedBank && (
        <TouchableOpacity onPress={() => setShowReports(true)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginHorizontal: spacing.md, marginBottom: 8, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: C.border, backgroundColor: C.card }}>
          <Icon name="stats-chart" size={14} color={accent} />
          <Text style={{ fontSize: 12.5, fontWeight: '800', color: C.text }}>View report</Text>
        </TouchableOpacity>
      )}

      {/* Search */}
      {selectedBank && (
        <View style={{ paddingHorizontal: spacing.md, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 10 }}>
            <Icon name="search" size={15} color={C.textLight} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search app #, name, mobile, PAN, pincode..."
              placeholderTextColor={C.textLight}
              style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 8, fontSize: 12.5, color: C.text }}
              returnKeyType="search"
            />
            {search.length > 0 && <TouchableOpacity onPress={() => setSearch('')}><Icon name="x" size={14} color={C.textLight} /></TouchableOpacity>}
          </View>
        </View>
      )}

      {/* Stats */}
      {selectedBank && !loading && (
        <View style={{ flexDirection: 'row', paddingHorizontal: spacing.md, gap: 8, marginBottom: 4 }}>
          {[['Total', stats.total, accent], ['In Pipeline', stats.pending, '#D97706'], ['Approved', stats.approved, accent], ['Declined', stats.declined, '#DC2626']].map(([l, v, c]: any) => (
            <View key={l} style={{ flex: 1, alignItems: 'center', backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.border, borderLeftWidth: 3, borderLeftColor: c, paddingVertical: 8 }}>
              <Text style={{ fontSize: 15, fontWeight: '900', color: c }}>{v}</Text>
              <Text style={{ fontSize: 9, fontWeight: '700', color: C.textLight, textTransform: 'uppercase' }}>{l}</Text>
            </View>
          ))}
        </View>
      )}

      {/* List */}
      {!selectedBank ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <Icon name="business" size={44} color={C.textLight} />
          <Text style={{ marginTop: 12, fontSize: 15, fontWeight: '800', color: C.text }}>Select a Bank</Text>
          <Text style={{ marginTop: 6, fontSize: 12, color: C.textLight, textAlign: 'center' }}>
            Choose a bank above to view and manage its credit card applications — same as the website's bank-wise view.
          </Text>
        </View>
      ) : loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color={accent} /></View>
      ) : applications.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <Icon name="inbox" size={40} color={C.textLight} />
          <Text style={{ marginTop: 10, fontWeight: '700', color: C.textLight }}>No applications found</Text>
        </View>
      ) : (
        <ScrollView
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(page, true)} colors={[accent]} />}
          contentContainerStyle={{ padding: spacing.md, paddingBottom: 100 }}
        >
          {applications.map((a: any, idx: number) => {
            const stage = a.final_stage || a.status || 'pending';
            const sc = stageColor(stage);
            return (
              <TouchableOpacity
                key={a.id || a.application_id || idx}
                onPress={() => openDetail(a)}
                style={{ backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 12, marginBottom: 8 }}
                activeOpacity={0.8}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: accent }}>#{(a.application_no || a.app_number || a.id || '').toString().toUpperCase()}</Text>
                  <View style={{ backgroundColor: sc + '18', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: sc }}>{String(stage).replace(/_/g, ' ').toUpperCase()}</Text>
                  </View>
                </View>
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.text, marginTop: 6 }}>{a.customer_name || '—'}</Text>
                <Text style={{ fontSize: 11, color: C.textLight, marginTop: 2 }}>{a.customer_mobile || a.mobile || '—'} • {a.credit_card_category || a.category || 'Card'}</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
                  <Text style={{ fontSize: 10, color: C.textLight }}>{a.created_at ? new Date(a.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : ''}{a.resident_pincode ? ` • PIN ${a.resident_pincode}` : ''}</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity onPress={() => openDetail(a)}><Icon name="time" size={15} color="#8B5CF6" /></TouchableOpacity>
                    <TouchableOpacity onPress={() => shareApp(a)}><Icon name="share-2" size={15} color={C.textLight} /></TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}

          {/* Pagination */}
          {totalPages > 1 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
              <TouchableOpacity disabled={page <= 1} onPress={() => load(page - 1)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: page <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : accent }}>
                <Text style={{ color: page <= 1 ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Prev</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 12, fontWeight: '800', color: C.text }}>Page {page} of {totalPages} • {total} apps</Text>
              <TouchableOpacity disabled={page >= totalPages} onPress={() => load(page + 1)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: page >= totalPages ? (isDark ? '#1E293B' : '#E2E8F0') : accent }}>
                <Text style={{ color: page >= totalPages ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}

      {/* Filter modal */}
      <Modal visible={showFilter} transparent animationType="slide" onRequestClose={() => setShowFilter(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '75%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Filters</Text>
              <TouchableOpacity onPress={() => setShowFilter(false)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {([
                ['Final Stage', sbi ? SBI_STAGE_FILTERS : FINAL_STAGE_FILTERS, finalStage, setFinalStage],
                ['QD Status', QD_FILTERS, qdStatus, setQdStatus],
                ['Dispatch Stage', DISPATCH_FILTERS, dispatchStage, setDispatchStage],
                ['Card Category', categories, category, setCategory],
              ] as const).map(([label, opts, val, setter]: any) => (
                <View key={label} style={{ marginBottom: 14 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>{label}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {opts.map((o: string) => (
                      <TouchableOpacity key={o} onPress={() => setter(o)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: val === o ? accent : (isDark ? '#1E293B' : '#E2E8F0') }}>
                        <Text style={{ fontSize: 11, fontWeight: '600', color: val === o ? '#fff' : C.text }}>{o ? o.replace(/_/g, ' ') : 'All'}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity onPress={() => { setFinalStage(''); setQdStatus(''); setDispatchStage(''); setCategory(''); }} style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingVertical: 10, alignItems: 'center', marginTop: 4 }}>
              <Text style={{ color: C.textLight, fontWeight: '700', fontSize: 12 }}>Clear All</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowFilter(false)} style={{ backgroundColor: accent, borderRadius: 8, paddingVertical: 11, alignItems: 'center', marginTop: 8 }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>Apply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Detail modal */}
      <Modal visible={!!detail} transparent animationType="slide" onRequestClose={() => setDetail(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '88%', padding: spacing.md }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>{detail?.customer_name || 'Application'}</Text>
                <Text style={{ fontSize: 12, color: C.textLight }}>#{(detail?.application_no || detail?.app_number || detail?.id || '').toString().toUpperCase()}</Text>
              </View>
              <TouchableOpacity onPress={() => setDetail(null)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
              {(['overview', 'timeline'] as const).map(t => (
                <TouchableOpacity key={t} onPress={() => setDetailTab(t)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: detailTab === t ? accent : (isDark ? '#1E293B' : '#E2E8F0') }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: detailTab === t ? '#fff' : C.text, textTransform: 'capitalize' }}>{t}</Text>
                </TouchableOpacity>
              ))}
              <View style={{ flex: 1 }} />
              {detailSource === 'bank-card' && (
                <>
                  <TouchableOpacity onPress={() => { const record = detail; closeDetailThen(() => setEditing({ record, tab: 'details' })); }} style={{ borderWidth: 1, borderColor: accent, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: accent }}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { const record = detail; closeDetailThen(() => setEditing({ record, tab: 'status' })); }} style={{ backgroundColor: accent, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>Status</Text>
                  </TouchableOpacity>
                </>
              )}
              {detailSource === 'application' && (
                <TouchableOpacity onPress={() => { const id = detail.id; setDetail(null); router.push({ pathname: '/(app)/application-details', params: { id } }); }} style={{ backgroundColor: accent, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>Open application</Text>
                </TouchableOpacity>
              )}
            </View>
            {detailLoading ? <ActivityIndicator color={accent} style={{ marginVertical: 30 }} /> : (
              <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
                {detailTab === 'overview' && detail && (
                  <View>
                    {[
                      ['Customer', detail.customer_name],
                      ['Mobile', detail.customer_mobile || detail.mobile],
                      ['PAN', detail.pan_number],
                      ['Card Category', detail.credit_card_category || detail.category],
                      ['Process By', detail.executive_name],
                      ['Pincode', detail.resident_pincode],
                      ['Final Stage', detail.final_stage],
                      ['QD Status', detail.qd_status],
                      ['Income Status', detail.income_status],
                      ['Dispatch Stage', detail.dispatch_stage || detail.dispatch_stage_name],
                      ['PAN Check Exec', detail.pan_check_executive_name || detail.pan_check_executive],
                      ['Remarks', detail.timeline_note || detail.remarks || detail.notes],
                      ['Created', detail.created_at ? new Date(detail.created_at).toLocaleString('en-IN') : ''],
                      ['Updated', detail.updated_at ? new Date(detail.updated_at).toLocaleString('en-IN') : ''],
                    ].filter(([, v]) => v != null && v !== '').map(([k, v]) => (
                      <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.border }}>
                        <Text style={{ fontSize: 12, color: C.textLight, fontWeight: '600' }}>{k}</Text>
                        <Text style={{ fontSize: 12, color: C.text, fontWeight: '700', flex: 1, textAlign: 'right' }}>{String(v)}</Text>
                      </View>
                    ))}
                  </View>
                )}
                {detailTab === 'timeline' && (timeline.length === 0 ? <Text style={{ color: C.textLight, textAlign: 'center', paddingVertical: 30 }}>No timeline events</Text> :
                  timeline.map((ev: any, i: number) => (
                    <View key={i} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: C.text }}>{ev.stage || ev.event || ev.status || ev.action || `Event ${i + 1}`}</Text>
                      <Text style={{ fontSize: 11, color: C.textLight }}>{ev.created_at ? new Date(ev.created_at).toLocaleString('en-IN') : ''} {ev.note || ev.timeline_note || ev.remarks || ''}</Text>
                    </View>
                  )))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <BankCardEditModal
        visible={!!editing}
        record={editing?.record}
        sbi={sbi}
        initialTab={editing?.tab}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); load(page, true); }}
      />
      <BankCardReportsModal visible={showReports} bank={selectedBank} sbi={sbi} onClose={() => setShowReports(false)} />

      {/* Add application modal */}
      <Modal visible={showAddModal} transparent animationType="slide" onRequestClose={() => setShowAddModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '85%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>New Application — {selectedBank?.name || selectedBank?.bank_name}</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {([
                ['Customer Name *', 'customer_name', 'e.g. Rahul Sharma'],
                ['Mobile *', 'customer_mobile', '10-digit mobile'],
                ['PAN *', 'pan_number', 'ABCDE1234F'],
                ['Pincode', 'resident_pincode', '6-digit pincode'],
              ] as const).map(([label, key, ph]) => (
                <View key={key} style={{ marginBottom: 10 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight, marginBottom: 4 }}>{label}</Text>
                  <TextInput
                    value={(addForm as any)[key]}
                    onChangeText={v => setAddForm(f => ({ ...f, [key]: key === 'pan_number' ? v.toUpperCase() : v }))}
                    placeholder={ph}
                    placeholderTextColor={C.textLight}
                    style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 10, fontSize: 13, color: C.text, backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }}
                  />
                </View>
              ))}
              <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight, marginBottom: 4 }}>Process By</Text>
              <TouchableOpacity onPress={() => setShowExecutivePicker(true)} style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 12, marginBottom: 10 }}>
                <Text style={{ fontSize: 13, color: processByName ? C.text : C.textLight }}>{processByName || 'Choose staff member (optional)'}</Text>
              </TouchableOpacity>
              <SearchPickerModal
                visible={showExecutivePicker}
                title="Process by"
                search={searchExecutives}
                onSelect={item => { setAddForm(f => ({ ...f, process_by: item.id })); setProcessByName(item.label); setShowExecutivePicker(false); }}
                onClose={() => setShowExecutivePicker(false)}
              />
              <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight, marginBottom: 4 }}>Card Category</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                {categories.filter(Boolean).map(c => (
                  <TouchableOpacity key={c} onPress={() => setAddForm(f => ({ ...f, credit_card_category: c }))} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: addForm.credit_card_category === c ? accent : (isDark ? '#1E293B' : '#E2E8F0') }}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: addForm.credit_card_category === c ? '#fff' : C.text }}>{c}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <TouchableOpacity onPress={submitAdd} disabled={submitting} style={{ backgroundColor: accent, borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 8 }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>{submitting ? 'Creating...' : 'Create Application'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({});
