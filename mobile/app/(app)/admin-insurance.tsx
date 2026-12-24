import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import apiClient from '../../services/api';

const INSURANCE_TYPES = [
  { slug: 'health-insurance', title: 'Health Insurance' },
  { slug: 'life-insurance', title: 'Life Insurance' },
  { slug: 'term-insurance', title: 'Term Insurance' },
  { slug: 'general-insurance', title: 'General Insurance' },
  { slug: 'motor-insurance', title: 'Motor Insurance' },
];
const POLICY_TYPES = ['Individual', 'Family Floater'];

const STATUS_FILTERS = ['all', 'submitted', 'approved', 'rejected'] as const;
type TabId = 'list' | 'add' | 'reports';

const inr = (n: any) => `₹${parseFloat(n || 0).toLocaleString('en-IN')}`;

export default function AdminInsuranceScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const cardBg = isDark ? colors.card : '#FFFFFF';
  const accent = '#D97706';

  const [insuranceType, setInsuranceType] = useState(INSURANCE_TYPES[0].slug);
  const [tab, setTab] = useState<TabId>('list');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [applications, setApplications] = useState<any[]>([]);
  const [reports, setReports] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    customer_name: '',
    mobile: '',
    email: '',
    policy_type: 'Individual',
    sum_insured: '',
    premium_amount: '',
    nominee_name: '',
    pincode: '',
    city: '',
    state: '',
    remarks: '',
  });

  useEffect(() => {
    const t = setTimeout(() => setAppliedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const fetchData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const [listRes, repRes] = await Promise.allSettled([
        apiClient.get('/crm/insurance-applications', {
          params: {
            insurance_type_slug: insuranceType,
            status: statusFilter,
            search: appliedSearch,
          },
        }),
        apiClient.get('/crm/insurance-applications/reports', {
          params: { insurance_type_slug: insuranceType },
        }),
      ]);
      if (listRes.status === 'fulfilled' && listRes.value.data?.success) {
        setApplications(Array.isArray(listRes.value.data.data) ? listRes.value.data.data : []);
      }
      if (repRes.status === 'fulfilled' && repRes.value.data?.success) {
        setReports(repRes.value.data.data || null);
      }
    } catch (err) {
      console.warn('AdminInsurance fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [insuranceType, statusFilter, appliedSearch]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCreateApplication = async () => {
    if (!formData.customer_name.trim() || !formData.mobile.trim()) {
      Alert.alert('Validation', 'Customer name and mobile number are required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post('/crm/insurance-applications', {
        ...formData,
        insurance_type_slug: insuranceType,
      });
      if (res.data?.success) {
        Alert.alert('Success', 'Insurance application created successfully.');
        setFormData({
          customer_name: '',
          mobile: '',
          email: '',
          policy_type: 'Individual',
          sum_insured: '',
          premium_amount: '',
          nominee_name: '',
          pincode: '',
          city: '',
          state: '',
          remarks: '',
        });
        setTab('list');
        fetchData(true);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to create insurance application');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (id: string, status: 'approved' | 'rejected') => {
    setUpdatingId(id);
    try {
      const res = await apiClient.put(`/crm/insurance-applications/${id}/status`, { status });
      if (res.data?.success) {
        fetchData(true);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  const activeMeta = INSURANCE_TYPES.find((i) => i.slug === insuranceType) || INSURANCE_TYPES[0];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.header, { backgroundColor: cardBg, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 10 }}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.overline, { color: accent }]}>Admin Insurance Management</Text>
          <Text style={styles.title}>{activeMeta.title}</Text>
        </View>
        <TouchableOpacity onPress={() => fetchData(true)} style={[styles.iconBtn, { borderColor: colors.border }]}>
          <Icon name="refresh" size={18} color={accent} />
        </TouchableOpacity>
      </View>

      <View style={{ paddingHorizontal: spacing.md, paddingTop: 10 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {INSURANCE_TYPES.map((ins) => {
            const active = insuranceType === ins.slug;
            return (
              <TouchableOpacity
                key={ins.slug}
                onPress={() => setInsuranceType(ins.slug)}
                style={[
                  styles.chip,
                  { backgroundColor: cardBg, borderColor: colors.border },
                  active && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFF' : colors.textMid }}>
                  {ins.title}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 6 }}>
          {([
            { id: 'list', label: 'Applications' },
            { id: 'add', label: 'Add Application' },
            { id: 'reports', label: 'Reports' },
          ] as const).map((t) => {
            const active = tab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setTab(t.id)}
                style={[
                  styles.tabBtn,
                  { backgroundColor: cardBg, borderColor: colors.border },
                  active && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: active ? '#FFF' : colors.textMid }}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 100, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchData(true)} tintColor={accent} />}
        keyboardShouldPersistTaps="handled"
      >
        {tab === 'list' && (
          <>
            <View style={[styles.searchBox, { backgroundColor: cardBg, borderColor: colors.border }]}>
              <Icon name="search" size={15} color={colors.textLight} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                value={search}
                onChangeText={setSearch}
                placeholder="Search policy applicant, mobile, city..."
                placeholderTextColor={colors.textLight}
              />
              {search.length > 0 && (
                <TouchableOpacity onPress={() => setSearch('')}>
                  <Icon name="x" size={15} color={colors.textLight} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {STATUS_FILTERS.map((s) => {
                const active = statusFilter === s;
                return (
                  <TouchableOpacity
                    key={s}
                    onPress={() => setStatusFilter(s)}
                    style={[
                      styles.chip,
                      { backgroundColor: cardBg, borderColor: colors.border },
                      active && { backgroundColor: accent, borderColor: accent },
                    ]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#FFF' : colors.textMid, textTransform: 'capitalize' }}>
                      {s}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {loading ? (
              <ActivityIndicator size="large" color={accent} style={{ paddingVertical: 40 }} />
            ) : applications.length === 0 ? (
              <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border, alignItems: 'center', paddingVertical: 36 }]}>
                <Text style={{ color: colors.textMid, fontSize: 13 }}>No {activeMeta.title} applications found.</Text>
              </View>
            ) : (
              applications.map((app) => {
                const st = String(app.status || 'submitted').toLowerCase();
                const badgeColor = st === 'approved' ? '#10B981' : st === 'rejected' ? '#EF4444' : accent;
                return (
                  <View key={app.id} style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{app.customer_name}</Text>
                        <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{app.mobile}</Text>
                      </View>
                      <View style={{ backgroundColor: badgeColor + '22', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: badgeColor, textTransform: 'uppercase' }}>{st}</Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
                      <View>
                        <Text style={styles.metaLabel}>Sum Insured</Text>
                        <Text style={styles.metaVal}>{inr(app.sum_insured)}</Text>
                      </View>
                      <View>
                        <Text style={styles.metaLabel}>Premium</Text>
                        <Text style={[styles.metaVal, { color: '#10B981' }]}>{inr(app.premium_amount)}</Text>
                      </View>
                      {!!app.policy_type && (
                        <View>
                          <Text style={styles.metaLabel}>Type</Text>
                          <Text style={styles.metaVal}>{app.policy_type}</Text>
                        </View>
                      )}
                    </View>

                    {app.application_id ? (
                      <Text style={{ fontSize: 11.5, color: colors.textMid, marginTop: 12 }}>
                        Application #{app.app_number || ''}: change its status in Applications.
                      </Text>
                    ) : (
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
                        onPress={() => handleUpdateStatus(app.id, 'approved')}
                        disabled={updatingId === app.id}
                      >
                        {updatingId === app.id ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.actionText}>Approve</Text>}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                        onPress={() => handleUpdateStatus(app.id, 'rejected')}
                        disabled={updatingId === app.id}
                      >
                        <Text style={styles.actionText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}

        {tab === 'add' && (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border, gap: 10 }]}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 4 }}>
              New {activeMeta.title} Policy Application
            </Text>
            <View>
              <Text style={[styles.fieldLabel, { color: colors.textMid }]}>Policy Type</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {POLICY_TYPES.map((type) => {
                  const active = formData.policy_type === type;
                  return (
                    <TouchableOpacity
                      key={type}
                      onPress={() => setFormData((p) => ({ ...p, policy_type: type }))}
                      style={[styles.chip, { backgroundColor: colors.bg, borderColor: colors.border }, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFF' : colors.textMid }}>{type}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            {([
              ['customer_name', 'Customer Full Name *', 'default'],
              ['mobile', 'Mobile Number *', 'phone-pad'],
              ['email', 'Email Address', 'email-address'],
              ['sum_insured', 'Sum Insured (₹)', 'numeric'],
              ['premium_amount', 'Annual Premium Amount (₹)', 'numeric'],
              ['nominee_name', 'Nominee Name', 'default'],
              ['pincode', 'Pincode', 'number-pad'],
              ['city', 'City', 'default'],
              ['remarks', 'Remarks', 'default'],
            ] as const).map(([key, label, kb]) => (
              <View key={key}>
                <Text style={[styles.fieldLabel, { color: colors.textMid }]}>{label}</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                  value={(formData as any)[key]}
                  onChangeText={(v) => setFormData((p) => ({ ...p, [key]: v }))}
                  keyboardType={kb as any}
                  placeholder={label.replace(' *', '')}
                  placeholderTextColor={colors.textLight}
                />
              </View>
            ))}

            <TouchableOpacity
              style={[styles.submitBtn, { backgroundColor: accent }]}
              onPress={handleCreateApplication}
              disabled={submitting}
            >
              {submitting ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>Submit {activeMeta.title} Application</Text>}
            </TouchableOpacity>
          </View>
        )}

        {tab === 'reports' && (
          <View style={styles.kpiGrid}>
            {[
              { label: 'Total Applications', value: String(reports?.total_applications || 0), color: colors.text },
              { label: 'Approved', value: String(reports?.approved_count || 0), color: '#10B981' },
              { label: 'Rejected', value: String(reports?.rejected_count || 0), color: '#EF4444' },
              { label: 'Total Premium Collected', value: inr(reports?.total_premium_amount), color: '#10B981' },
            ].map((k) => (
              <View key={k.label} style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid }}>{k.label}</Text>
                <Text style={{ fontSize: 24, fontWeight: '900', color: k.color, marginTop: 6 }}>{k.value}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: 14, borderBottomWidth: 1 },
  overline: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  title: { fontSize: 19, fontWeight: '900', color: colors.text },
  iconBtn: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, gap: 8 },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 13 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14 },
  metaLabel: { fontSize: 10, fontWeight: '700', color: colors.textLight, textTransform: 'uppercase' },
  metaVal: { fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 2 },
  actionBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  actionText: { color: '#FFF', fontWeight: '800', fontSize: 12 },
  fieldLabel: { fontSize: 11.5, fontWeight: '700', marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5 },
  submitBtn: { marginTop: 8, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  kpiCard: { width: '48%', borderWidth: 1, borderRadius: 14, padding: 16 },
});
