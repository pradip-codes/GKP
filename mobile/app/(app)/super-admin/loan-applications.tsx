import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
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

const CATEGORY_TABS = [
  { key: 'all', label: 'All Applications' },
  { key: 'loans', label: 'Loans' },
  { key: 'loc_eoc', label: 'LOC / EOC' },
];

const LOAN_SUBS = ['Personal Loan', 'Car Loan', 'Home Loan', 'Business Loan', 'Education Loan'];
const LOC_TYPES = ['LOC', 'EOC'];

const UPDATE_STATUSES = ['new', 'in_review', 'verified', 'disbursed', 'rejected'];

const statusColor = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'disbursed' || s === 'verified' || s === 'approved') return '#1D4ED8';
  if (s === 'rejected' || s === 'declined') return '#DC2626';
  if (s === 'in_review' || s === 'in review' || s === 'pending') return '#D97706';
  return '#1D4ED8';
};

const loanTypeLabel = (slug: string) =>
  (slug || 'personal loan').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Same normalization as website ManageLoanApplications.jsx
const normalizeItem = (item: any) => {
  const cat = (item.category || '').toLowerCase();
  const cName = (item.card_name || '').toLowerCase();
  const subCat = (item.sub_category || '').toLowerCase();

  const isEmi = cat.includes('emi') || cat === 'eoc' || cName.includes('emi') || subCat.includes('eoc');
  const isLoc = cat.includes('credit_card') || cat === 'loc' || cName.includes('loan on credit card') || cName.includes('loan on card') || subCat.includes('loc');
  const isLocEoc = cat === 'loc_eoc' || isEmi || isLoc;

  let category = 'Loan';
  let subCategory = 'Personal Loan';
  let type = 'Loan';

  if (isLocEoc) {
    category = 'LOC/EOC';
    if (isEmi) { subCategory = 'EOC'; type = 'EOC'; }
    else { subCategory = 'LOC'; type = 'LOC'; }
  } else {
    if (cName.includes('car') || subCat.includes('car')) subCategory = 'Car Loan';
    else if (cName.includes('home') || subCat.includes('home')) subCategory = 'Home Loan';
    else if (cName.includes('business') || subCat.includes('business')) subCategory = 'Business Loan';
    else if (cName.includes('education') || subCat.includes('education')) subCategory = 'Education Loan';
    else if (cName.includes('personal') || subCat.includes('personal')) subCategory = 'Personal Loan';
    else if (item.sub_category) subCategory = item.sub_category;
    type = subCategory;
  }

  const numAmount = Number(item.loan_amount || item.requested_loan_amount || 0);
  return {
    ...item,
    id: item.id,
    app_number: item.app_number || (category === 'LOC/EOC' ? `LOCE${String(item.id).substring(0, 8)}` : `LOAN${String(item.id).substring(0, 8)}`),
    category,
    sub_category: subCategory,
    loan_type: subCategory,
    type,
    bank_name: item.bank_name || 'Partner Bank',
    card_name: item.card_name || (category === 'LOC/EOC' ? 'Loan on Credit Card' : 'Personal Loan'),
    loan_amount: numAmount > 0 ? numAmount.toLocaleString('en-IN') : '',
    raw_amount: numAmount,
    status: (item.status || 'new').toLowerCase(),
    created_at: item.created_at || new Date().toISOString(),
    source: item.source || item.processed_by || 'Direct Link',
  };
};

export default function SuperAdminLoanApplicationsScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors);
  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [bankFilter, setBankFilter] = useState('all');
  const [recentTab, setRecentTab] = useState<'all' | 'loans' | 'loc_eoc'>('all');
  const [subFilter, setSubFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(10);

  const [selected, setSelected] = useState<any>(null);
  const [processStep, setProcessStep] = useState<1 | 2 | 3>(1);
  const [newStatus, setNewStatus] = useState('');
  const [remarks, setRemarks] = useState('');
  const [processForm, setProcessForm] = useState({
    pan_number: '',
    employer_name: '',
    gross_monthly_income: '',
    requested_loan_amount: '',
    sanctioned_loan_amount: '',
    interest_rate: '12.5',
    tenure_months: '24',
    monthly_emi: '',
    processing_fee: '1499',
    disbursal_utr: '',
    bank_reference_no: '',
  });
  const [saving, setSaving] = useState(false);

  // Same dual-source merge as website: /card-applications (loan_applications) + /crm/loan-applications
  const load = useCallback(async (refresh = false) => {
    try {
      if (refresh) setRefreshing(true); else setLoading(true);
      const [cardRes, loanRes] = await Promise.allSettled([
        apiClient.get('/card-applications', { params: { page: 1, limit: 1000, category: 'loan_applications' } }),
        apiClient.get('/crm/loan-applications', { params: { page: 1, limit: 1000 } }),
      ]);

      let combined: any[] = [];
      if (cardRes.status === 'fulfilled' && Array.isArray(cardRes.value?.data?.data)) {
        combined = [...cardRes.value.data.data];
      }
      if (loanRes.status === 'fulfilled' && Array.isArray(loanRes.value?.data?.data)) {
        const existingIds = new Set(combined.map((c) => String(c.id)));
        loanRes.value.data.data.forEach((item: any) => {
          if (!existingIds.has(String(item.id))) {
            combined.push({
              ...item,
              category: 'loan',
              source: 'CRM Punch',
            });
          }
        });
      }

      const normalized = combined.map(normalizeItem)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setApplications(normalized);
    } catch (e) {
      console.error('Failed to load loan applications', e);
      Alert.alert('Error', 'Failed to load loan applications');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Client-side filtering — same logic as website filteredApplications
  const filtered = useMemo(() => {
    let list = applications;
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((a) =>
        (a.customer_name || '').toLowerCase().includes(q) ||
        (a.mobile || '').includes(q) ||
        (a.app_number || '').toLowerCase().includes(q) ||
        (a.bank_name || '').toLowerCase().includes(q)
      );
    }
    if (recentTab === 'loans') list = list.filter((a) => a.category === 'Loan');
    else if (recentTab === 'loc_eoc') list = list.filter((a) => a.category === 'LOC/EOC');

    if (recentTab === 'loans' || (recentTab === 'all' && list.some((a) => a.category === 'Loan'))) {
      // sub-category filter applies to Loan records
    }
    if (subFilter !== 'all') {
      if (recentTab === 'loc_eoc' || (recentTab === 'all' && LOC_TYPES.includes(subFilter))) {
        list = list.filter((a) => a.category === 'LOC/EOC' && (a.type === subFilter || a.sub_category === subFilter));
      } else {
        list = list.filter((a) => a.category === 'Loan' && (a.sub_category === subFilter || a.loan_type === subFilter));
      }
    }
    if (bankFilter !== 'all') {
      list = list.filter((a) => String(a.bank_name || '').toLowerCase() === bankFilter.toLowerCase());
    }
    if (statusFilter !== 'all') {
      list = list.filter((a) => {
        const s = (a.status || '').toLowerCase();
        if (statusFilter === 'in_review') return ['in_review', 'in review', 'pending'].includes(s);
        if (statusFilter === 'verified') return ['verified', 'approved'].includes(s);
        if (statusFilter === 'rejected') return ['rejected', 'declined'].includes(s);
        return s === statusFilter;
      });
    }
    return list;
  }, [applications, search, recentTab, subFilter, bankFilter, statusFilter]);

  const uniqueBanks = useMemo(() => {
    const set = new Set<string>();
    applications.forEach((a) => {
      if (a.bank_name && String(a.bank_name).trim()) set.add(String(a.bank_name).trim());
    });
    return Array.from(set).sort();
  }, [applications]);

  const totalFiltered = filtered.length;
  const effSize = pageSize === 'ALL' ? Math.max(totalFiltered, 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / effSize));
  const safePage = Math.min(page, totalPages);
  const pagedApplications = pageSize === 'ALL'
    ? filtered
    : filtered.slice((safePage - 1) * effSize, safePage * effSize);

  // Stats — same buckets as website
  const stats = useMemo(() => {
    const loans = applications.filter((a) => a.category === 'Loan');
    const locEoc = applications.filter((a) => a.category === 'LOC/EOC');
    const count = (arr: any[], s: string) => arr.filter((a) => (a.status || '') === s).length;
    return {
      total: applications.length,
      loans: loans.length,
      locEoc: locEoc.length,
      new: count(applications, 'new'),
      inReview: applications.filter((a) => ['in_review', 'in review', 'pending'].includes((a.status || '').toLowerCase())).length,
      verified: applications.filter((a) => ['verified', 'approved'].includes((a.status || '').toLowerCase())).length,
      disbursed: count(applications, 'disbursed'),
      rejected: applications.filter((a) => ['rejected', 'declined'].includes((a.status || '').toLowerCase())).length,
      loc: locEoc.filter((a) => a.type === 'LOC').length,
      eoc: locEoc.filter((a) => a.type === 'EOC').length,
    };
  }, [applications]);

  const subOptions = recentTab === 'loc_eoc' ? LOC_TYPES : LOAN_SUBS;

  const openUpdate = (app: any) => {
    setSelected(app);
    setProcessStep(1);
    setNewStatus((app.status || 'new').toLowerCase());
    setRemarks('');
    setProcessForm({
      pan_number: app.pan_number || '',
      employer_name: app.employer_name || app.company_name || '',
      gross_monthly_income: app.monthly_income ? String(app.monthly_income).replace(/,/g, '') : '',
      requested_loan_amount: app.raw_amount ? String(app.raw_amount) : '',
      sanctioned_loan_amount: app.sanctioned_loan_amount ? String(app.sanctioned_loan_amount) : (app.raw_amount ? String(app.raw_amount) : ''),
      interest_rate: String(app.interest_rate || '12.5'),
      tenure_months: String(app.tenure_months || '24'),
      monthly_emi: String(app.monthly_emi || ''),
      processing_fee: String(app.processing_fee || '1499'),
      disbursal_utr: String(app.disbursal_utr || ''),
      bank_reference_no: String(app.bank_reference_no || ''),
    });
  };

  const submitStatus = async () => {
    if (!selected || !newStatus) return;
    try {
      setSaving(true);
      await apiClient.put(`/card-applications/${selected.id}/status`, {
        status: newStatus,
        remarks: remarks.trim() || undefined,
        ...processForm,
      });
      Alert.alert('Success', `Application updated to ${newStatus.toUpperCase()}`);
      setSelected(null);
      load(true);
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
            <Text style={styles.appName} numberOfLines={1}>{item.customer_name || '—'}</Text>
            <Text style={styles.appSub}>
              {item.app_number} • {item.category === 'LOC/EOC' ? `${item.sub_category}` : loanTypeLabel(item.sub_category || item.loan_type_slug || item.loan_type)}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: sc + '18' }]}>
            <Text style={[styles.statusText, { color: sc }]}>{(item.status || 'new').toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <Icon name="call" size={13} color={colors.textLight} />
          <Text style={styles.metaText}>{item.mobile || '—'}</Text>
          {item.raw_amount ? (
            <>
              <Icon name="cash" size={13} color={colors.textLight} style={{ marginLeft: 10 }} />
              <Text style={styles.metaText}>₹{item.raw_amount.toLocaleString('en-IN')}</Text>
            </>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Icon name="business" size={13} color={colors.textLight} />
          <Text style={styles.metaText} numberOfLines={1}>{item.bank_name} • {item.card_name}</Text>
        </View>

        <View style={styles.metaRow}>
          <Icon name="person" size={13} color={colors.textLight} />
          <Text style={styles.metaText}>
            {partnerName || item.source || 'Direct'} • {item.created_at ? new Date(item.created_at).toLocaleDateString('en-IN') : ''}
          </Text>
        </View>

        <TouchableOpacity style={styles.updateBtn} onPress={() => openUpdate(item)} activeOpacity={0.8}>
          <Icon name="create" size={14} color="#FFF" />
          <Text style={styles.updateBtnText}>Process & Update</Text>
        </TouchableOpacity>
      </Card>
    );
  };

  const listHeader = (
    <View style={{ marginBottom: spacing.xs }}>
      {/* 8 KPI Cards Grid (Website Parity, Super Admin Theme) */}
      <View style={styles.statsGrid}>
        {[
          ['Total', stats.total, colors.primary],
          ['Loans', stats.loans, '#6366F1'],
          ['LOC / EOC', stats.locEoc, '#8B5CF6'],
          ['New', stats.new, colors.primary],
          ['In Review', stats.inReview, '#D97706'],
          ['Verified', stats.verified, colors.primary],
          ['Disbursed', stats.disbursed, colors.primary],
          ['Rejected', stats.rejected, '#DC2626'],
        ].map(([label, val, color]) => (
          <View key={label as string} style={styles.statChip}>
            <Text style={[styles.statLabel, { color: colors.textLight }]}>{label}</Text>
            <Text style={[styles.statNum, { color: color as string }]}>{val}</Text>
          </View>
        ))}
      </View>

      {/* Search Bar */}
      <View style={styles.searchWrap}>
        <Icon name="search" size={16} color={colors.textLight} />
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search name, mobile, app no, bank..."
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

      {/* Category tabs — All / Loans / LOC-EOC */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {CATEGORY_TABS.map((f) => {
          const active = recentTab === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.chip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.border }]}
              onPress={() => { setRecentTab(f.key as any); setSubFilter('all'); setPage(1); }}
            >
              <Text style={[styles.chipText, { color: active ? '#FFF' : colors.textMid }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Sub-category filter — loan types or LOC/EOC */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <TouchableOpacity
          style={[styles.chip, { backgroundColor: subFilter === 'all' ? colors.primary : colors.card, borderColor: subFilter === 'all' ? colors.primary : colors.border }]}
          onPress={() => { setSubFilter('all'); setPage(1); }}
        >
          <Text style={[styles.chipText, { color: subFilter === 'all' ? '#FFF' : colors.textMid }]}>All Types</Text>
        </TouchableOpacity>
        {subOptions.map((s) => {
          const active = subFilter === s;
          return (
            <TouchableOpacity
              key={s}
              style={[styles.chip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.border }]}
              onPress={() => { setSubFilter(s); setPage(1); }}
            >
              <Text style={[styles.chipText, { color: active ? '#FFF' : colors.textMid }]}>{s}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Bank filter */}
      {uniqueBanks.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <TouchableOpacity
            style={[styles.chip, { backgroundColor: bankFilter === 'all' ? colors.primary : colors.card, borderColor: bankFilter === 'all' ? colors.primary : colors.border }]}
            onPress={() => { setBankFilter('all'); setPage(1); }}
          >
            <Text style={[styles.chipText, { color: bankFilter === 'all' ? '#FFF' : colors.textMid }]}>All Banks</Text>
          </TouchableOpacity>
          {uniqueBanks.map((b) => {
            const active = bankFilter === b;
            return (
              <TouchableOpacity
                key={b}
                style={[styles.chip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.border }]}
                onPress={() => { setBankFilter(b); setPage(1); }}
              >
                <Text style={[styles.chipText, { color: active ? '#FFF' : colors.textMid }]}>{b}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Status filter */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.chip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.border }]}
              onPress={() => { setStatusFilter(f.key); setPage(1); }}
            >
              <Text style={[styles.chipText, { color: active ? '#FFF' : colors.textMid }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]}>Loan & LOC/EOC Applications</Text>
        </View>
        <TouchableOpacity onPress={() => load(true)} style={[styles.refreshBtn, { borderColor: colors.border, backgroundColor: colors.bg }]}>
          <Icon name="refresh-cw" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={pagedApplications}
          keyExtractor={(item, idx) => String(item.id || idx)}
          renderItem={renderItem}
          ListHeaderComponent={listHeader}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} colors={[colors.primary]} />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Icon name="document-text-outline" size={44} color={colors.textLight} />
              <Text style={[styles.emptyText, { color: colors.textLight }]}>No applications found</Text>
            </View>
          }
          ListFooterComponent={
            <View style={styles.paginationFooter}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {([10, 25, 50, 'ALL'] as const).map((n) => (
                  <TouchableOpacity
                    key={String(n)}
                    onPress={() => { setPageSize(n); setPage(1); }}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: pageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: pageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={[styles.footerCount, { color: colors.textLight }]}>
                Page {safePage} of {totalPages} • {totalFiltered} of {applications.length}
              </Text>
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
          }
        />
      )}

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Process Application</Text>
              <TouchableOpacity onPress={() => setSelected(null)}>
                <Icon name="close" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            {selected && (
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={[styles.modalSub, { color: colors.textLight }]}>
                  {selected.app_number} • {selected.customer_name} • {selected.category === 'LOC/EOC' ? selected.sub_category : loanTypeLabel(selected.sub_category)}
                </Text>

                {/* 3-Step Workflow Tabs (Website Parity) */}
                <View style={styles.stepTabsRow}>
                  {([
                    [1, '1. Loan QD'],
                    [2, '2. Assist & Terms'],
                    [3, '3. Disbursal'],
                  ] as const).map(([stepNum, label]) => {
                    const active = processStep === stepNum;
                    return (
                      <TouchableOpacity
                        key={stepNum}
                        style={[styles.stepTab, { backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border }]}
                        onPress={() => setProcessStep(stepNum)}
                      >
                        <Text style={[styles.stepTabText, { color: active ? '#FFF' : colors.textMid }]}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {processStep === 1 && (
                  <View>
                    {([
                      ['pan_number', 'PAN Number'],
                      ['employer_name', 'Employer / Company Name'],
                      ['gross_monthly_income', 'Gross Monthly Income (₹)'],
                      ['requested_loan_amount', 'Requested Loan Amount (₹)'],
                    ] as const).map(([key, label]) => (
                      <View key={key}>
                        <Text style={[styles.fieldLabel, { color: colors.textLight }]}>{label}</Text>
                        <TextInput
                          style={[styles.formInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
                          value={(processForm as any)[key]}
                          onChangeText={(t) => setProcessForm((p) => ({ ...p, [key]: t }))}
                          keyboardType={key.includes('income') || key.includes('amount') ? 'numeric' : 'default'}
                        />
                      </View>
                    ))}
                    <TouchableOpacity style={styles.saveBtn} onPress={() => setProcessStep(2)}>
                      <Text style={styles.saveBtnText}>Next: Assist & Terms</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {processStep === 2 && (
                  <View>
                    {([
                      ['sanctioned_loan_amount', 'Sanctioned Amount (₹)'],
                      ['interest_rate', 'Interest Rate (%)'],
                      ['tenure_months', 'Tenure (Months)'],
                      ['monthly_emi', 'Monthly EMI (₹)'],
                      ['processing_fee', 'Processing Fee (₹)'],
                      ['bank_reference_no', 'Bank Reference No.'],
                    ] as const).map(([key, label]) => (
                      <View key={key}>
                        <Text style={[styles.fieldLabel, { color: colors.textLight }]}>{label}</Text>
                        <TextInput
                          style={[styles.formInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
                          value={(processForm as any)[key]}
                          onChangeText={(t) => setProcessForm((p) => ({ ...p, [key]: t }))}
                          keyboardType={key === 'bank_reference_no' ? 'default' : 'numeric'}
                        />
                      </View>
                    ))}
                    <TouchableOpacity style={styles.saveBtn} onPress={() => setProcessStep(3)}>
                      <Text style={styles.saveBtnText}>Next: Disbursal & Status</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {processStep === 3 && (
                  <View>
                    <Text style={[styles.fieldLabel, { color: colors.textLight }]}>Application Status</Text>
                    <View style={styles.statusOptions}>
                      {UPDATE_STATUSES.map((s) => {
                        const active = newStatus === s;
                        return (
                          <TouchableOpacity
                            key={s}
                            style={[styles.statusOption, { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? '#1D4ED815' : 'transparent' }]}
                            onPress={() => setNewStatus(s)}
                          >
                            <Text style={[styles.statusOptionText, { color: active ? colors.primary : colors.textLight }]}>
                              {s.replace('_', ' ').toUpperCase()}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <Text style={[styles.fieldLabel, { color: colors.textLight }]}>Disbursal UTR (Optional)</Text>
                    <TextInput
                      style={[styles.formInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
                      placeholder="UTR / Reference number"
                      placeholderTextColor={colors.textLight}
                      value={processForm.disbursal_utr}
                      onChangeText={(t) => setProcessForm((p) => ({ ...p, disbursal_utr: t }))}
                    />
                    <Text style={[styles.fieldLabel, { color: colors.textLight }]}>Remarks (optional)</Text>
                    <TextInput
                      style={[styles.remarksInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
                      placeholder="Add remarks..."
                      placeholderTextColor={colors.textLight}
                      value={remarks}
                      onChangeText={setRemarks}
                      multiline
                    />
                    <TouchableOpacity style={styles.saveBtn} onPress={submitStatus} disabled={saving} activeOpacity={0.85}>
                      {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveBtnText}>Save & Update Application</Text>}
                    </TouchableOpacity>
                  </View>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 4 },
  refreshBtn: {
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  title: { fontSize: 19, fontWeight: '800' },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.sm,
  },
  statChip: {
    width: '23%',
    minWidth: 74,
    flexGrow: 1,
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  statNum: { fontSize: 16, fontWeight: '800', marginTop: 2 },
  statLabel: { fontSize: 10, fontWeight: '600' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.sm,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 13 },
  chips: { gap: 8, paddingBottom: spacing.xs },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  list: { padding: spacing.md, paddingBottom: 40, gap: 10 },
  card: { padding: spacing.md, borderRadius: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  appName: { fontSize: 15, fontWeight: '800', color: C.text },
  appSub: { fontSize: 12, marginTop: 2, textTransform: 'capitalize', color: C.primary, fontWeight: '700' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 10, fontWeight: '800' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  metaText: { fontSize: 12, flexShrink: 1, color: C.textMid },
  updateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingVertical: 9,
    marginTop: 12,
  },
  updateBtnText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: 10 },
  emptyText: { fontSize: 14 },
  paginationFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 10,
  },
  pageBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: C.primary,
  },
  pageBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  footerCount: { fontSize: 11, fontWeight: '600' },
  stepTabsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
  },
  stepTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  stepTabText: { fontSize: 11, fontWeight: '700' },
  formInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    marginBottom: 8,
  },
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
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
  },
  saveBtnText: { color: '#FFF', fontSize: 14, fontWeight: '800' },
});
};;
