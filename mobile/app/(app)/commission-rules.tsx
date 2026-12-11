import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';

// ─────────────────────────────────────────────────────────────────────────────
// Super Admin palette — mirrors website frontend/src/contexts/ThemeContext.jsx
// (LIGHT / DARK tokens) so this page matches the super admin panel theme.
// ─────────────────────────────────────────────────────────────────────────────
const getSAColors = (isDark: boolean) => ({
  bg: isDark ? '#0A0F0D' : '#F5F8F7',
  bgSecondary: isDark ? '#0D1411' : '#E8F7EF',
  card: isDark ? '#0F1A17' : '#FFFFFF',
  text: isDark ? '#F1F5F9' : '#101828',
  textMid: isDark ? '#CBD5E1' : '#475569',
  textLight: isDark ? '#94A3B8' : '#64748B',
  primary: isDark ? '#00D4AA' : '#008A60',
  primaryDark: isDark ? '#00B898' : '#007F5B',
  green: isDark ? '#00D4AA' : '#008A60',
  red: isDark ? '#F87171' : '#F04444',
  border: isDark ? '#1E293B' : '#E3EBE8',
  borderLight: isDark ? '#334155' : '#F1F5F9',
  success: '#10b981',
  successSoft: 'rgba(16,185,129,0.12)',
  danger: '#ef4444',
  dangerSoft: 'rgba(239,68,68,0.12)',
  primarySoft: isDark ? 'rgba(0,212,170,0.15)' : 'rgba(0,138,96,0.10)',
  fieldBg: isDark ? '#0F172A' : '#F8FAFC',
  chipBg: isDark ? '#1E293B' : '#E2E8F0',
  segBg: isDark ? '#1A1A1A' : '#F1F5F9',
  overlay: 'rgba(15,23,42,0.65)',
});

type SAColors = ReturnType<typeof getSAColors>;

interface ProductOption {
  id: string;
  name?: string;
}

interface CommissionRule {
  id: string;
  product_id?: string;
  product_name?: string;
  partner_percentage?: number;
  parent_percentage?: number;
  campaign_bonus?: number;
  status?: string;
  created_at?: string;
}

interface TeamMember {
  id: string;
  user_id?: string;
  partner_code?: string;
  full_name?: string;
  email?: string;
  mobile?: string;
  status?: string;
  level?: number;
  commission_rate?: number;
  parent_share?: number;
}

interface PartnerOverview {
  id: string;
  user_id?: string;
  partner_code?: string;
  full_name?: string;
  email?: string;
  mobile?: string;
  rank?: string;
  status?: string;
  team_count?: number;
  team_members?: TeamMember[];
}

export default function CommissionRulesScreen() {
  const { isDark } = useTheme();
  const C = useMemo(() => getSAColors(isDark), [isDark]);
  const styles = useMemo(() => createStyles(C), [C]);

  // Toast
  const [toast, setToast] = useState<{ show: boolean; type: 'success' | 'error'; msg: string }>({
    show: false,
    type: 'success',
    msg: '',
  });
  const showToast = useCallback((type: 'success' | 'error', msg: string) => {
    setToast({ show: true, type, msg });
    setTimeout(() => setToast((t) => ({ ...t, show: false })), 4000);
  }, []);

  const [activeTab, setActiveTab] = useState<'global' | 'partner_hierarchy'>('global');
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [partnersOverview, setPartnersOverview] = useState<PartnerOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedPartners, setExpandedPartners] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');

  // Add-rule form
  const [formData, setFormData] = useState({
    productId: '',
    partnerPercentage: '90',
    parentPercentage: '10',
  });
  const [submitting, setSubmitting] = useState(false);
  const [productPickerVisible, setProductPickerVisible] = useState(false);

  // Inline member-split editing
  const [editingMember, setEditingMember] = useState<string | null>(null);
  const [newRate, setNewRate] = useState('');
  const [savingRate, setSavingRate] = useState(false);

  // ── Loaders ────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, productsRes, overviewRes] = await Promise.all([
        apiClient.get('/superadmin/commission-rules'),
        apiClient.get('/public/products'),
        apiClient.get('/superadmin/partners-commission-overview').catch(() => ({ data: { data: [] } })),
      ]);
      setRules(rulesRes.data?.data || []);
      setProducts(productsRes.data?.data || []);
      setPartnersOverview(overviewRes.data?.data || []);
    } catch (err) {
      console.error('Failed to fetch commission data:', err);
      showToast('error', 'Failed to load commission data');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (submitting) return;
    if (!formData.productId) {
      showToast('error', 'Please select a product');
      return;
    }
    const partnerPct = Number(formData.partnerPercentage);
    const parentPct = Number(formData.parentPercentage);
    if (
      isNaN(partnerPct) || isNaN(parentPct) ||
      partnerPct < 0 || partnerPct > 100 ||
      parentPct < 0 || parentPct > 100
    ) {
      showToast('error', 'Percentages must be between 0 and 100');
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.post('/superadmin/commission-rules', {
        productId: formData.productId,
        partnerPercentage: partnerPct,
        parentPercentage: parentPct,
        campaignBonus: 0,
        status: 'active',
      });
      showToast('success', 'Commission rule created successfully!');
      setFormData({ productId: '', partnerPercentage: '90', parentPercentage: '10' });
      await fetchData();
    } catch (err: any) {
      showToast('error', err.response?.data?.message || 'Failed to create commission rule');
    } finally {
      setSubmitting(false);
    }
  };

  const togglePartnerExpand = (partnerId: string) => {
    setExpandedPartners((prev) => ({ ...prev, [partnerId]: !prev[partnerId] }));
  };

  const handleSaveMemberRate = async (memberId: string) => {
    const rateNum = parseFloat(newRate);
    if (isNaN(rateNum) || rateNum < 0 || rateNum > 100) {
      showToast('error', 'Commission percentage must be between 0 and 100');
      return;
    }
    setSavingRate(true);
    try {
      const res = await apiClient.patch(`/team/${memberId}/commission-rate`, { commission_rate: rateNum });
      if (res.data?.success !== false) {
        showToast('success', res.data?.message || 'Commission rate updated successfully');
        setEditingMember(null);
        await fetchData();
      }
    } catch (err: any) {
      showToast('error', err.response?.data?.message || 'Failed to update commission rate');
    } finally {
      setSavingRate(false);
    }
  };

  const filteredPartners = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = Array.isArray(partnersOverview) ? partnersOverview : [];
    if (!q) return list;
    return list.filter(
      (p) =>
        (p.full_name || '').toLowerCase().includes(q) ||
        (p.partner_code || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q)
    );
  }, [partnersOverview, search]);

  const selectedProductName = useMemo(() => {
    const p = products.find((x) => x.id === formData.productId);
    return p?.name || '';
  }, [products, formData.productId]);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
      {/* Toast */}
      {toast.show && (
        <View
          style={[
            styles.toast,
            {
              backgroundColor: toast.type === 'success' ? C.successSoft : C.dangerSoft,
              borderColor: toast.type === 'success' ? C.success : C.danger,
            },
          ]}
        >
          <Ionicons
            name={toast.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color={toast.type === 'success' ? C.success : C.danger}
          />
          <Text style={[styles.toastText, { color: toast.type === 'success' ? C.success : C.danger }]}>
            {toast.msg}
          </Text>
        </View>
      )}

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[C.primary]} tintColor={C.primary} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <Ionicons name="options" size={22} color={C.primary} />
            <Text style={styles.headerTitle}>Commission Management</Text>
          </View>
          <Text style={styles.headerSubtitle}>
            Configure product defaults &amp; oversee partner team commission splits
          </Text>

          {/* Tab Navigation */}
          <View style={styles.tabBar}>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'global' && styles.tabBtnActive]}
              onPress={() => setActiveTab('global')}
              activeOpacity={0.85}
            >
              <Text style={[styles.tabBtnText, activeTab === 'global' && styles.tabBtnTextActive]}>
                Product Commission Rules
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'partner_hierarchy' && styles.tabBtnActive]}
              onPress={() => setActiveTab('partner_hierarchy')}
              activeOpacity={0.85}
            >
              <Ionicons
                name="people"
                size={15}
                color={activeTab === 'partner_hierarchy' ? '#fff' : C.textLight}
              />
              <Text style={[styles.tabBtnText, activeTab === 'partner_hierarchy' && styles.tabBtnTextActive]}>
                Partner Team Commission Splits
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {activeTab === 'global' ? (
          <>
            {/* Add New Product Default Rule */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Add New Product Default Rule</Text>

              <Text style={styles.label}>Product</Text>
              <TouchableOpacity
                style={styles.selectField}
                onPress={() => setProductPickerVisible(true)}
                activeOpacity={0.85}
              >
                <Text style={[styles.selectFieldText, !formData.productId && { color: C.textLight }]}>
                  {selectedProductName || 'Select Product...'}
                </Text>
                <Ionicons name="chevron-down" size={18} color={C.textLight} />
              </TouchableOpacity>

              <Text style={styles.label}>Partner Default %</Text>
              <TextInput
                style={styles.input}
                value={formData.partnerPercentage}
                onChangeText={(t) => setFormData({ ...formData, partnerPercentage: t.replace(/[^0-9.]/g, '') })}
                keyboardType="numeric"
                placeholder="90"
                placeholderTextColor={C.textLight}
              />

              <Text style={styles.label}>Parent Partner %</Text>
              <TextInput
                style={styles.input}
                value={formData.parentPercentage}
                onChangeText={(t) => setFormData({ ...formData, parentPercentage: t.replace(/[^0-9.]/g, '') })}
                keyboardType="numeric"
                placeholder="10"
                placeholderTextColor={C.textLight}
              />

              <TouchableOpacity
                style={[styles.primaryBtn, submitting && { opacity: 0.7 }]}
                onPress={handleSubmit}
                disabled={submitting}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="save" size={17} color="#fff" />
                    <Text style={styles.primaryBtnText}>Save Default Rule</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* Rules list */}
            <View style={styles.tableCard}>
              {loading ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator color={C.primary} />
                  <Text style={styles.subtleText}>Loading rules...</Text>
                </View>
              ) : rules.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No product rules defined yet.</Text>
                </View>
              ) : (
                rules.map((r) => {
                  const isActive = (r.status || '').toLowerCase() === 'active';
                  return (
                    <View key={r.id} style={styles.ruleRow}>
                      <View style={styles.ruleRowTop}>
                        <Text style={styles.ruleName}>{r.product_name || r.product_id}</Text>
                        <View
                          style={[
                            styles.statusTag,
                            { backgroundColor: (isActive ? C.green : C.red) + '20' },
                          ]}
                        >
                          <Text style={[styles.statusTagText, { color: isActive ? C.green : C.red }]}>
                            {r.status || 'active'}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.ruleDate}>
                        {r.created_at ? new Date(r.created_at).toLocaleDateString() : '—'}
                      </Text>

                      <View style={styles.ruleStats}>
                        <View style={styles.statItem}>
                          <Text style={styles.statLabel}>Partner Default Split</Text>
                          <Text style={styles.statValue}>{r.partner_percentage}%</Text>
                        </View>
                        <View style={styles.statItem}>
                          <Text style={styles.statLabel}>Parent Split</Text>
                          <Text style={styles.statValue}>{r.parent_percentage}%</Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </>
        ) : (
          <>
            {/* Search */}
            <View style={styles.searchRow}>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={18} color={C.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search partner name, code or email..."
                  placeholderTextColor={C.textLight}
                  value={search}
                  onChangeText={setSearch}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <Text style={styles.showingText}>Showing {filteredPartners.length} Partners</Text>
            </View>

            {/* Partner hierarchy list */}
            <View style={styles.tableCard}>
              {loading ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator color={C.primary} />
                  <Text style={styles.subtleText}>Loading partner hierarchy...</Text>
                </View>
              ) : filteredPartners.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No partners found.</Text>
                </View>
              ) : (
                filteredPartners.map((p) => {
                  const isExpanded = !!expandedPartners[p.id];
                  const members = p.team_members || [];
                  const hasMembers = members.length > 0;
                  return (
                    <View key={p.id} style={styles.partnerCard}>
                      <TouchableOpacity
                        style={[styles.partnerRow, isExpanded && styles.partnerRowExpanded]}
                        onPress={() => togglePartnerExpand(p.id)}
                        activeOpacity={0.85}
                      >
                        <View style={styles.partnerInfo}>
                          <Ionicons
                            name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                            size={18}
                            color={C.primary}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.partnerName}>
                              {p.full_name}{' '}
                              <Text style={styles.partnerCode}>({p.partner_code})</Text>
                            </Text>
                            <Text style={styles.partnerSub}>
                              {p.email} • {p.mobile}
                            </Text>
                          </View>
                        </View>

                        <View
                          style={[
                            styles.teamChip,
                            { backgroundColor: hasMembers ? C.primarySoft : C.chipBg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.teamChipText,
                              { color: hasMembers ? C.primary : C.textLight },
                            ]}
                          >
                            {p.team_count ?? members.length} Team Members
                          </Text>
                        </View>
                      </TouchableOpacity>

                      {isExpanded && (
                        <View style={styles.memberArea}>
                          <Text style={styles.memberAreaTitle}>
                            Downline Member Commission Splits (Partner Share vs Member Share)
                          </Text>

                          {!hasMembers ? (
                            <Text style={styles.memberEmpty}>
                              This partner has not added any direct team members yet.
                            </Text>
                          ) : (
                            members.map((m) => {
                              const isEditing = editingMember === m.id;
                              const parsed = parseFloat(newRate);
                              const parentPreview = !isNaN(parsed) ? (100 - parsed).toFixed(2) : '0';
                              return (
                                <View key={m.id} style={styles.memberRow}>
                                  <View style={styles.memberInfo}>
                                    <Text style={styles.memberName}>{m.full_name}</Text>
                                    <Text style={styles.memberEmail}>{m.email}</Text>
                                    <Text style={styles.memberCellLabel}>
                                      Partner Code: <Text style={styles.memberCellValue}>{m.partner_code}</Text>
                                    </Text>
                                  </View>

                                  <View style={styles.memberShares}>
                                    <View style={styles.shareItem}>
                                      <Text style={styles.memberCellLabel}>Member Share %</Text>
                                      {isEditing ? (
                                        <TextInput
                                          style={styles.editInput}
                                          value={newRate}
                                          onChangeText={(t) => setNewRate(t.replace(/[^0-9.]/g, ''))}
                                          keyboardType="numeric"
                                          autoFocus
                                        />
                                      ) : (
                                        <Text style={[styles.shareValue, { color: C.success }]}>
                                          {m.commission_rate}%
                                        </Text>
                                      )}
                                    </View>

                                    <View style={styles.shareItem}>
                                      <Text style={styles.memberCellLabel}>Partner Share %</Text>
                                      <Text style={[styles.shareValue, { color: C.primary }]}>
                                        {isEditing ? parentPreview : m.parent_share}%
                                      </Text>
                                    </View>
                                  </View>

                                  <View style={styles.memberActions}>
                                    {isEditing ? (
                                      <>
                                        <TouchableOpacity
                                          style={[styles.iconActionBtn, { backgroundColor: C.success }]}
                                          onPress={() => handleSaveMemberRate(m.id)}
                                          disabled={savingRate}
                                          activeOpacity={0.85}
                                        >
                                          {savingRate ? (
                                            <ActivityIndicator size="small" color="#fff" />
                                          ) : (
                                            <Ionicons name="checkmark" size={16} color="#fff" />
                                          )}
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                          style={[styles.iconActionBtn, { backgroundColor: C.danger }]}
                                          onPress={() => setEditingMember(null)}
                                          activeOpacity={0.85}
                                        >
                                          <Ionicons name="close" size={16} color="#fff" />
                                        </TouchableOpacity>
                                      </>
                                    ) : (
                                      <TouchableOpacity
                                        style={styles.editSplitBtn}
                                        onPress={() => {
                                          setEditingMember(m.id);
                                          setNewRate(String(m.commission_rate ?? ''));
                                        }}
                                        activeOpacity={0.85}
                                      >
                                        <Ionicons name="create-outline" size={13} color={C.primary} />
                                        <Text style={styles.editSplitText}>Edit Split</Text>
                                      </TouchableOpacity>
                                    )}
                                  </View>
                                </View>
                              );
                            })
                          )}
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Product Picker Modal */}
      <Modal
        visible={productPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setProductPickerVisible(false)}
      >
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setProductPickerVisible(false)}
        >
          <View style={styles.pickerSheet}>
            <Text style={styles.pickerTitle}>Select Product</Text>
            <ScrollView style={{ maxHeight: 380 }}>
              {products.length === 0 ? (
                <Text style={styles.pickerEmpty}>No products available.</Text>
              ) : (
                products.map((p) => {
                  const selected = p.id === formData.productId;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={styles.pickerOption}
                      onPress={() => {
                        setFormData({ ...formData, productId: p.id });
                        setProductPickerVisible(false);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.pickerOptionText,
                          { color: selected ? C.primary : C.text, fontWeight: selected ? '800' : '500' },
                        ]}
                      >
                        {p.name || p.id}
                      </Text>
                      {selected ? <Ionicons name="checkmark" size={18} color={C.primary} /> : null}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

// ── Styles (built from the Super Admin green palette) ───────────────────────
const createStyles = (C: SAColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    container: { flex: 1 },
    contentContainer: { padding: 16, paddingBottom: 48 },

    toast: {
      position: 'absolute', top: 12, left: 16, right: 16, zIndex: 1000,
      flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1,
      shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 6,
    },
    toastText: { fontSize: 13, fontWeight: '700', flex: 1 },

    header: { marginBottom: 20 },
    headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
    headerTitle: { fontSize: 22, fontWeight: '800', color: C.text, flexShrink: 1 },
    headerSubtitle: { fontSize: 13, color: C.textLight, marginTop: 6, lineHeight: 19 },

    tabBar: {
      flexDirection: 'row', gap: 6, backgroundColor: C.segBg, padding: 4, borderRadius: 12, marginTop: 16,
    },
    tabBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8,
    },
    tabBtnActive: { backgroundColor: C.primary },
    tabBtnText: { fontSize: 12.5, fontWeight: '700', color: C.textLight, flexShrink: 1 },
    tabBtnTextActive: { color: '#fff' },

    card: {
      backgroundColor: C.card, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: C.border, marginBottom: 24,
      shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
    },
    cardTitle: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: 6 },

    label: { fontSize: 13, fontWeight: '600', color: C.textMid, marginTop: 14, marginBottom: 6 },
    input: {
      backgroundColor: C.fieldBg, borderRadius: 10, borderWidth: 1, borderColor: C.border,
      paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: C.text,
    },
    selectField: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: C.fieldBg, borderRadius: 10, borderWidth: 1, borderColor: C.border,
      paddingHorizontal: 14, paddingVertical: 13,
    },
    selectFieldText: { fontSize: 14, color: C.text, flex: 1, marginRight: 8 },

    primaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: C.primary, paddingHorizontal: 18, paddingVertical: 13, borderRadius: 10, marginTop: 20,
      shadowColor: C.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 10, elevation: 3,
    },
    primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },

    tableCard: {
      backgroundColor: C.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border,
      shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
    },
    loadingBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 28, gap: 10 },
    subtleText: { fontSize: 13, color: C.textLight },
    emptyBox: {
      padding: 22, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: C.border,
      backgroundColor: C.fieldBg, alignItems: 'center',
    },
    emptyText: { fontSize: 13, color: C.textLight, textAlign: 'center', lineHeight: 20 },

    ruleRow: { borderTopWidth: 1, borderTopColor: C.border, paddingTop: 14, marginTop: 14 },
    ruleRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    ruleName: { fontSize: 14.5, fontWeight: '700', color: C.text, flex: 1 },
    ruleDate: { fontSize: 12, color: C.textLight, marginTop: 4 },
    statusTag: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
    statusTagText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    ruleStats: { flexDirection: 'row', gap: 12, marginTop: 12 },
    statItem: { flex: 1, backgroundColor: C.fieldBg, borderRadius: 10, padding: 12 },
    statLabel: { fontSize: 11, color: C.textLight, fontWeight: '600' },
    statValue: { fontSize: 16, fontWeight: '800', color: C.text, marginTop: 4 },

    searchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    searchBox: {
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: C.card, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10,
      borderWidth: 1, borderColor: C.border,
    },
    searchInput: { flex: 1, fontSize: 14, color: C.text, padding: 0 },
    showingText: { fontSize: 12.5, color: C.textLight },

    partnerCard: { borderTopWidth: 1, borderTopColor: C.border },
    partnerRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingVertical: 16, gap: 10,
    },
    partnerRowExpanded: { backgroundColor: C.fieldBg, borderRadius: 10, paddingHorizontal: 10 },
    partnerInfo: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
    partnerName: { fontSize: 14, fontWeight: '700', color: C.text },
    partnerCode: { fontSize: 12, fontWeight: '500', color: C.textLight },
    partnerSub: { fontSize: 12, color: C.textLight, marginTop: 2 },
    teamChip: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
    teamChipText: { fontSize: 11.5, fontWeight: '700' },

    memberArea: {
      backgroundColor: C.fieldBg, borderRadius: 10, padding: 12, marginBottom: 8,
    },
    memberAreaTitle: {
      fontSize: 11, fontWeight: '800', textTransform: 'uppercase', color: C.textLight,
      letterSpacing: 0.4, marginBottom: 10,
    },
    memberEmpty: { fontSize: 13, color: C.textLight, fontStyle: 'italic', paddingVertical: 6 },
    memberRow: {
      backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.border,
      padding: 12, marginBottom: 10,
    },
    memberInfo: { marginBottom: 10 },
    memberName: { fontSize: 13.5, fontWeight: '700', color: C.text },
    memberEmail: { fontSize: 11.5, color: C.textLight, marginTop: 2 },
    memberCellLabel: { fontSize: 11, color: C.textLight, marginTop: 6 },
    memberCellValue: { color: C.text, fontWeight: '600' },
    memberShares: { flexDirection: 'row', gap: 12 },
    shareItem: { flex: 1 },
    shareValue: { fontSize: 16, fontWeight: '800', marginTop: 4 },
    editInput: {
      backgroundColor: C.fieldBg, borderRadius: 8, borderWidth: 1, borderColor: C.primary,
      paddingHorizontal: 10, paddingVertical: 6, fontSize: 14, color: C.text, marginTop: 4, width: 90,
    },
    memberActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
    iconActionBtn: {
      width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
    },
    editSplitBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      backgroundColor: C.primarySoft, borderWidth: 1, borderColor: C.primary + '30',
      paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8,
    },
    editSplitText: { fontSize: 11.5, fontWeight: '700', color: C.primary },

    pickerOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'center', padding: 24 },
    pickerSheet: {
      backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border,
      padding: 16, maxHeight: '70%',
    },
    pickerTitle: { fontSize: 15, fontWeight: '800', color: C.text, marginBottom: 10 },
    pickerEmpty: { fontSize: 13, color: C.textLight, paddingVertical: 12 },
    pickerOption: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.border,
    },
    pickerOptionText: { fontSize: 13.5, flex: 1, marginRight: 8 },
  });
