import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import { Icon } from '../../../components/Icon';
import {
  fetchCommissionRules,
  createCommissionRule,
  deleteCommissionRule,
  fetchCommissionReports,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

const inr = (n: any) => '₹' + (Number(n) || 0).toLocaleString('en-IN');

export default function SuperAdminCommissionsScreen() {
  useTranslation();
  const { colors: themeC, isDark } = useTheme();
  const styles = createThemedStyles(themeC);
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<'OVERRIDES' | 'PARTNERS' | 'BASE' | 'TEAM' | 'OVERVIEW'>('OVERRIDES');
  const [rules, setRules] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Search & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Partners tab — /superadmin/partners-commission-overview
  const [partners, setPartners] = useState<any[]>([]);
  const [partnerStatusFilter, setPartnerStatusFilter] = useState('all');
  const [selectedPartnerIds, setSelectedPartnerIds] = useState<string[]>([]);
  const [bulkModalVisible, setBulkModalVisible] = useState(false);
  const [bulkProductId, setBulkProductId] = useState('');
  const [bulkCommissionType, setBulkCommissionType] = useState<'fixed' | 'percentage'>('fixed');
  const [bulkCommissionValue, setBulkCommissionValue] = useState('');

  // Team splits tab — DSA hierarchy + split %
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [childPct, setChildPct] = useState('');
  const [parentPct, setParentPct] = useState('');
  const [editingMember, setEditingMember] = useState<any>(null);
  const [memberRate, setMemberRate] = useState('');

  // New Rule Modal
  const [modalVisible, setModalVisible] = useState(false);
  const [productType, setProductType] = useState('CREDIT_CARD');
  const [partnerTier, setPartnerTier] = useState('SILVER');
  const [commissionAmount, setCommissionAmount] = useState('');
  const [commissionType, setCommissionType] = useState<'FLAT' | 'PERCENTAGE'>('FLAT');
  const [submitting, setSubmitting] = useState(false);

  const commissionTabs = [
    { id: 'OVERRIDES', label: 'Overrides' },
    { id: 'PARTNERS', label: 'Partners' },
    { id: 'BASE', label: 'Base Rates' },
    { id: 'TEAM', label: 'Team Splits' },
    { id: 'OVERVIEW', label: 'Overview' },
  ] as const;

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const [rulesRes, overviewRes, partnersRes, settingsRes, productsRes] = await Promise.allSettled([
        fetchCommissionRules(),
        fetchCommissionReports(),
        apiClient.get('/superadmin/partners-commission-overview', { params: { limit: 1000 } }),
        apiClient.get('/settings'),
        apiClient.get('/products', { params: { is_active: 'all', limit: 200 } }),
      ]);

      if (rulesRes.status === 'fulfilled') {
        const rList = Array.isArray(rulesRes.value) ? rulesRes.value : rulesRes.value.data || rulesRes.value.rules || [];
        setRules(Array.isArray(rList) ? rList : []);
      }
      if (overviewRes.status === 'fulfilled') {
        setOverview(overviewRes.value);
      }
      if (partnersRes.status === 'fulfilled') {
        const pData = partnersRes.value?.data?.data || partnersRes.value?.data || [];
        setPartners(Array.isArray(pData) ? pData : []);
      }
      if (settingsRes.status === 'fulfilled') {
        const s = settingsRes.value?.data?.data || settingsRes.value?.data || {};
        if (s.team_commission_child_pct) setChildPct(String(s.team_commission_child_pct));
        if (s.team_commission_parent_pct) setParentPct(String(s.team_commission_parent_pct));
      }
      if (productsRes.status === 'fulfilled') {
        const prodList = productsRes.value?.data?.data || productsRes.value?.data || [];
        setProducts(Array.isArray(prodList) ? prodList : []);
      }

      try {
        const tmRes = await apiClient.get('/admin/partners', { params: { limit: 1000 } });
        const tmData = tmRes?.data?.data || tmRes?.data?.partners || [];
        setTeamMembers(Array.isArray(tmData) ? tmData.filter((p: any) => p.role === 'PARTNER' || p.is_partner) : []);
      } catch {}
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load commission data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, searchQuery, partnerStatusFilter, pageSize]);

  const handleCreateRule = async () => {
    if (!commissionAmount || isNaN(Number(commissionAmount))) {
      Alert.alert(
        i18n.t('app_app_super_admin_commission.alert_validation', 'Validation'),
        i18n.t('app_app_super_admin_commission.alertmsg_please_enter_a_valid_commissio', 'Please enter a valid commission amount or percentage.')
      );
      return;
    }

    setSubmitting(true);
    try {
      await createCommissionRule({
        product_type: productType,
        partner_tier: partnerTier,
        commission_type: commissionType,
        commission_value: Number(commissionAmount),
      });
      Alert.alert(
        i18n.t('app_app_super_admin_commission.alert_success', 'Success'),
        i18n.t('app_app_super_admin_commission.alertmsg_commission_rule_configured_suc', 'Commission rule configured successfully')
      );
      setModalVisible(false);
      setCommissionAmount('');
      loadData(true);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to create commission rule');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkAssign = async () => {
    if (selectedPartnerIds.length === 0) return;
    if (!bulkCommissionValue || isNaN(Number(bulkCommissionValue))) {
      Alert.alert('Validation', 'Please enter a valid commission value.');
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post('/admin/commission-rules/bulk', {
        partner_ids: selectedPartnerIds,
        product_id: bulkProductId || undefined,
        commission_type: bulkCommissionType,
        commission_value: Number(bulkCommissionValue),
        effective_from: new Date().toISOString().split('T')[0],
      });
      Alert.alert('Success', `Commission override assigned to ${selectedPartnerIds.length} partner(s).`);
      setBulkModalVisible(false);
      setBulkCommissionValue('');
      setSelectedPartnerIds([]);
      loadData(true);
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to assign bulk override');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRule = (rule: any) => {
    Alert.alert('Delete Rule', 'Delete this commission rule permanently?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteCommissionRule(rule.id);
            Alert.alert('Deleted', 'Commission rule removed');
            loadData(true);
          } catch (err: any) {
            Alert.alert('Failed', err.message || 'Could not delete rule');
          }
        },
      },
    ]);
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredRules = rules.filter((r) => {
    if (!q) return true;
    return (
      String(r.product_name || r.product_type || '').toLowerCase().includes(q) ||
      String(r.partner_tier || r.tier || r.partner_name || '').toLowerCase().includes(q)
    );
  });

  const filteredPartners = partners.filter((p) => {
    const statusOk =
      partnerStatusFilter === 'all' ||
      String(p.status || p.user_status || 'ACTIVE').toUpperCase() === partnerStatusFilter;
    if (!statusOk) return false;
    if (!q) return true;
    return (
      String(p.partner_name || p.name || '').toLowerCase().includes(q) ||
      String(p.partner_code || p.mobile || p.email || '').toLowerCase().includes(q)
    );
  });

  const filteredProducts = products.filter((p) => {
    if (!q) return true;
    return (
      String(p.name || p.title || '').toLowerCase().includes(q) ||
      String(p.category || p.bank_name || '').toLowerCase().includes(q)
    );
  });

  const filteredTeam = teamMembers.filter((m) => {
    if (!q) return true;
    return (
      String(m.name || m.partner_name || m.full_name || '').toLowerCase().includes(q) ||
      String(m.mobile || m.email || '').toLowerCase().includes(q)
    );
  });

  const paginate = (list: any[]) => {
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    const safePage = Math.min(page, totalPages);
    return {
      items: list.slice((safePage - 1) * pageSize, safePage * pageSize),
      totalPages,
      safePage,
      total: list.length,
    };
  };

  const renderPagination = (total: number, totalPages: number, safePage: number) => {
    if (total === 0) return null;
    return (
      <View style={styles.paginationBox}>
        <View style={styles.limitRow}>
          <Text style={styles.limitLabel}>Show:</Text>
          {[10, 20, 50].map((sz) => (
            <TouchableOpacity
              key={sz}
              style={[styles.limitPill, pageSize === sz && styles.limitPillActive]}
              onPress={() => {
                setPageSize(sz);
                setPage(1);
              }}
            >
              <Text style={[styles.limitPillText, pageSize === sz && styles.limitPillTextActive]}>{sz}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {totalPages > 1 && (
          <View style={styles.pageNavRow}>
            <TouchableOpacity
              disabled={safePage <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              style={[styles.pageBtn, safePage <= 1 && styles.pageBtnDisabled]}
            >
              <Text style={styles.pageBtnText}>Previous</Text>
            </TouchableOpacity>
            <Text style={styles.pageInfo}>
              Page {safePage} of {totalPages} ({total})
            </Text>
            <TouchableOpacity
              disabled={safePage >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={[styles.pageBtn, safePage >= totalPages && styles.pageBtnDisabled]}
            >
              <Text style={styles.pageBtnText}>Next</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  const rulesPaged = paginate(filteredRules);
  const partnersPaged = paginate(filteredPartners);
  const productsPaged = paginate(filteredProducts);
  const teamPaged = paginate(filteredTeam);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Icon name="chevron-left" size={24} color={themeC.text} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle}>{i18n.t('commissions.commission_structure', 'Partner Commissions')}</Text>
            <Text style={styles.headerSubtitle}>{i18n.t('commissions.configure_payout_rates_partner_rewards', 'Configure payout rates, overrides & partner splits')}</Text>
          </View>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => loadData(true)}>
            <Icon name="refresh-cw" size={16} color={themeC.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.flex1}
          contentContainerStyle={styles.mainScrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} tintColor={themeC.primary} />}
        >
          {/* Tab Navigation */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabScroll}>
            {commissionTabs.map((tab) => (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabButton, activeTab === tab.id && styles.tabButtonActive]}
                onPress={() => setActiveTab(tab.id)}
                activeOpacity={0.7}
              >
                <Text style={[styles.tabButtonText, activeTab === tab.id && styles.tabButtonTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Search Bar (for list tabs) */}
          {activeTab !== 'OVERVIEW' && (
            <View style={styles.searchRow}>
              <Icon name="search" size={16} color={themeC.textLight} />
              <TextInput
                style={styles.searchInput}
                placeholder={
                  activeTab === 'PARTNERS'
                    ? 'Search partners by name, code or mobile...'
                    : activeTab === 'BASE'
                    ? 'Search products or categories...'
                    : activeTab === 'TEAM'
                    ? 'Search team members...'
                    : 'Search commission rules...'
                }
                placeholderTextColor={themeC.textLight}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Icon name="x" size={16} color={themeC.textLight} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Content */}
          {loading ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={themeC.primary} />
              <Text style={styles.loadingText}>{i18n.t('commissions.loading_commission_data', 'Loading commission data...')}</Text>
            </View>
          ) : activeTab === 'OVERRIDES' ? (
            <>
              <View style={styles.actionBar}>
                <Text style={styles.sectionHeader}>Active Commission Matrix ({filteredRules.length})</Text>
                <TouchableOpacity style={styles.addBtn} onPress={() => setModalVisible(true)}>
                  <Icon name="plus" size={15} color="#fff" />
                  <Text style={styles.addBtnText}>{i18n.t('commissions.add_rule', 'Add Rule')}</Text>
                </TouchableOpacity>
              </View>

              {rulesPaged.items.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Icon name="dollar-sign" size={40} color={themeC.textLight} />
                  <Text style={styles.emptyTitle}>{i18n.t('commissions.no_rules_configured', 'No rules configured')}</Text>
                  <Text style={styles.emptySub}>{i18n.t('commissions.click_add_rule_to_create_commission_tiers', 'Click Add Rule to create commission tiers.')}</Text>
                </View>
              ) : (
                <>
                  {rulesPaged.items.map((item, index) => (
                    <View key={String(item.id || item._id || index)} style={styles.card}>
                      <View style={styles.cardHeader}>
                        <View style={styles.tierBadge}>
                          <Icon name="award" size={13} color="#D97706" />
                          <Text style={styles.tierText}>
                            {item.partner_name || item.partner_tier || item.tier || 'ALL TIERS'}
                          </Text>
                        </View>
                        <View style={styles.payoutBadge}>
                          <Text style={styles.payoutText}>
                            {String(item.commission_type).toUpperCase() === 'PERCENTAGE'
                              ? `${item.commission_value || item.rate || 0}%`
                              : inr(item.commission_value || item.amount || 0)}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.productName}>{item.product_name || item.product_type || 'Financial Product'}</Text>
                      <Text style={styles.subDetail}>Payout Basis: {item.commission_type || 'FLAT'}</Text>

                      <View style={styles.cardFooter}>
                        {item.created_at ? (
                          <Text style={styles.dateText}>Effective: {new Date(item.created_at).toLocaleDateString('en-IN')}</Text>
                        ) : (
                          <View />
                        )}
                        <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDeleteRule(item)}>
                          <Icon name="trash-2" size={13} color="#EF4444" />
                          <Text style={styles.deleteBtnText}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {renderPagination(rulesPaged.total, rulesPaged.totalPages, rulesPaged.safePage)}
                </>
              )}
            </>
          ) : activeTab === 'PARTNERS' ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {['all', 'ACTIVE', 'INACTIVE', 'SUSPENDED'].map((s) => (
                  <TouchableOpacity
                    key={s}
                    style={[styles.statusChip, partnerStatusFilter === s && styles.statusChipActive]}
                    onPress={() => setPartnerStatusFilter(s)}
                  >
                    <Text style={[styles.statusChipText, partnerStatusFilter === s && styles.statusChipTextActive]}>
                      {s === 'all' ? 'All Status' : s}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {selectedPartnerIds.length > 0 && (
                <View style={styles.bulkBar}>
                  <Text style={styles.bulkBarText}>{selectedPartnerIds.length} partner(s) selected</Text>
                  <TouchableOpacity style={styles.addBtn} onPress={() => setBulkModalVisible(true)}>
                    <Icon name="sliders" size={14} color="#FFFFFF" />
                    <Text style={styles.addBtnText}>Bulk Assign</Text>
                  </TouchableOpacity>
                </View>
              )}

              {partnersPaged.items.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Icon name="users" size={38} color={themeC.textLight} />
                  <Text style={styles.emptyTitle}>No partner commission data</Text>
                </View>
              ) : (
                <>
                  {partnersPaged.items.map((item: any, i: number) => {
                    const id = String(item.id || item.partner_id || i);
                    const isChecked = selectedPartnerIds.includes(id);
                    return (
                      <View key={id} style={styles.partnerCard}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <TouchableOpacity
                            onPress={() =>
                              setSelectedPartnerIds((prev) =>
                                prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                              )
                            }
                          >
                            <View style={[styles.checkbox, isChecked && { backgroundColor: themeC.primary, borderColor: themeC.primary }]}>
                              {isChecked && <Icon name="check" size={12} color="#FFFFFF" />}
                            </View>
                          </TouchableOpacity>
                          <View style={{ flex: 1, marginLeft: 10 }}>
                            <Text style={styles.partnerName}>{item.partner_name || item.name || item.partner_code || 'Partner'}</Text>
                            <Text style={styles.partnerMeta}>{item.mobile || item.email || item.partner_code || ''}</Text>
                          </View>
                        </View>
                        <View style={styles.partnerStats}>
                          <View>
                            <Text style={[styles.partnerStatNum, { color: themeC.primary }]}>
                              {inr(item.total_commission || item.commission_earned || 0)}
                            </Text>
                            <Text style={styles.partnerStatLabel}>Earned</Text>
                          </View>
                          <View>
                            <Text style={[styles.partnerStatNum, { color: '#D97706' }]}>
                              {inr(item.pending_commission || item.pending || 0)}
                            </Text>
                            <Text style={styles.partnerStatLabel}>Pending</Text>
                          </View>
                          <View>
                            <Text style={[styles.partnerStatNum, { color: themeC.primary }]}>
                              {item.applications_count ?? item.total_applications ?? '—'}
                            </Text>
                            <Text style={styles.partnerStatLabel}>Apps</Text>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                  {renderPagination(partnersPaged.total, partnersPaged.totalPages, partnersPaged.safePage)}
                </>
              )}
            </>
          ) : activeTab === 'BASE' ? (
            <>
              <Text style={styles.sectionHeader}>Product Base Commission Rates ({filteredProducts.length})</Text>
              <Text style={[styles.partnerMeta, { marginBottom: 10 }]}>
                Default commission structure applied across products when no partner override exists.
              </Text>
              {productsPaged.items.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Icon name="package" size={38} color={themeC.textLight} />
                  <Text style={styles.emptyTitle}>No product base rates found</Text>
                </View>
              ) : (
                <>
                  {productsPaged.items.map((p: any, i: number) => (
                    <View key={String(p.id || i)} style={styles.ruleCard}>
                      <View style={styles.cardHeader}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.ruleName}>{p.name || p.title || 'Product'}</Text>
                          <Text style={styles.partnerMeta}>
                            {p.category || p.product_type || 'General'} {p.bank_name ? `· ${p.bank_name}` : ''}
                          </Text>
                        </View>
                        <View style={styles.payoutBadge}>
                          <Text style={styles.payoutText}>
                            {String(p.commission_type || '').toUpperCase() === 'PERCENTAGE'
                              ? `${p.commission_amount ?? p.commission_value ?? 0}%`
                              : inr(p.commission_amount ?? p.commission_value ?? 0)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))}
                  {renderPagination(productsPaged.total, productsPaged.totalPages, productsPaged.safePage)}
                </>
              )}
            </>
          ) : activeTab === 'TEAM' ? (
            <>
              <Text style={styles.sectionHeader}>Team Commission Split</Text>
              <View style={styles.ruleCard}>
                <Text style={styles.label}>Child Partner Share (%)</Text>
                <TextInput
                  style={styles.rateInput}
                  keyboardType="numeric"
                  value={childPct}
                  onChangeText={setChildPct}
                  placeholder="e.g. 90"
                  placeholderTextColor={themeC.textLight}
                />
                <Text style={styles.label}>Parent Partner Share (%)</Text>
                <TextInput
                  style={styles.rateInput}
                  keyboardType="numeric"
                  value={parentPct}
                  onChangeText={setParentPct}
                  placeholder="e.g. 10"
                  placeholderTextColor={themeC.textLight}
                />
                <TouchableOpacity
                  style={[styles.saveBtn, { marginTop: 12 }]}
                  onPress={async () => {
                    try {
                      await Promise.all([
                        apiClient.post('/settings', { key: 'team_commission_child_pct', value: childPct }),
                        apiClient.post('/settings', { key: 'team_commission_parent_pct', value: parentPct }),
                      ]);
                      Alert.alert('Saved', 'Team split percentages updated');
                    } catch (e: any) {
                      Alert.alert('Error', e?.response?.data?.message || 'Failed to save split');
                    }
                  }}
                >
                  <Text style={styles.saveBtnText}>Save Split</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.sectionHeader, { marginTop: 10, marginBottom: 8 }]}>
                Team Members ({filteredTeam.length})
              </Text>
              {teamPaged.items.map((m: any, idx: number) => (
                <View key={String(m.id || m.user_id || idx)} style={styles.ruleCard}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ruleName}>{m.name || m.partner_name || m.full_name || 'Member'}</Text>
                      <Text style={styles.partnerMeta}>
                        {m.mobile || m.email || ''} · {m.role || 'PARTNER'}
                      </Text>
                      <Text style={[styles.partnerMeta, { color: themeC.primary, fontWeight: '700' }]}>
                        Rate: {m.commission_rate != null ? `${m.commission_rate}%` : 'Default'}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.addBtn}
                      onPress={() => {
                        setEditingMember(m);
                        setMemberRate(String(m.commission_rate ?? ''));
                      }}
                    >
                      <Text style={styles.addBtnText}>Edit Rate</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
              {renderPagination(teamPaged.total, teamPaged.totalPages, teamPaged.safePage)}
            </>
          ) : (
            <View>
              <View style={[styles.metricCard, { borderLeftWidth: 4, borderLeftColor: themeC.primary }]}>
                <Text style={styles.metricLabel}>{i18n.t('commissions.total_commission_disbursed', 'Total Commission Disbursed')}</Text>
                <Text style={[styles.metricValue, { color: themeC.primary }]}>{inr(overview?.total_paid || 0)}</Text>
              </View>
              <View style={[styles.metricCard, { borderLeftWidth: 4, borderLeftColor: '#F59E0B' }]}>
                <Text style={styles.metricLabel}>{i18n.t('commissions.pending_approval_payouts', 'Pending Approval Payouts')}</Text>
                <Text style={[styles.metricValue, { color: '#D97706' }]}>{inr(overview?.pending_payouts || 0)}</Text>
              </View>
              <View style={[styles.metricCard, { borderLeftWidth: 4, borderLeftColor: themeC.primary }]}>
                <Text style={styles.metricLabel}>{i18n.t('commissions.active_earning_partners', 'Active Earning Partners')}</Text>
                <Text style={[styles.metricValue, { color: themeC.primary }]}>{overview?.active_earners || partners.length || 0} Partners</Text>
              </View>
              <View style={[styles.metricCard, { borderLeftWidth: 4, borderLeftColor: '#8B5CF6' }]}>
                <Text style={styles.metricLabel}>Configured Override Rules</Text>
                <Text style={[styles.metricValue, { color: '#8B5CF6' }]}>{rules.length} Rules</Text>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Member Commission Rate Modal */}
        <Modal visible={!!editingMember} transparent animationType="fade" onRequestClose={() => setEditingMember(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit Commission Rate</Text>
                <TouchableOpacity onPress={() => setEditingMember(null)}>
                  <Icon name="x" size={20} color={themeC.textMid} />
                </TouchableOpacity>
              </View>
              <Text style={styles.partnerMeta}>
                {editingMember?.name || editingMember?.partner_name || editingMember?.full_name}
              </Text>
              <Text style={styles.label}>Commission Rate (%)</Text>
              <TextInput
                style={styles.rateInput}
                keyboardType="numeric"
                value={memberRate}
                onChangeText={setMemberRate}
                placeholder="e.g. 2.5"
                placeholderTextColor={themeC.textLight}
              />
              <View style={[styles.modalActions, { marginTop: 14 }]}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditingMember(null)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.saveBtn}
                  onPress={async () => {
                    try {
                      await apiClient.patch(`/team/${editingMember.id || editingMember.user_id}/commission-rate`, {
                        commission_rate: Number(memberRate),
                      });
                      Alert.alert('Saved', 'Commission rate updated');
                      setEditingMember(null);
                      loadData(true);
                    } catch (e: any) {
                      Alert.alert('Error', e?.response?.data?.message || 'Failed to update rate');
                    }
                  }}
                >
                  <Text style={styles.saveBtnText}>Save</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Bulk Assign Modal */}
        <Modal visible={bulkModalVisible} transparent animationType="fade" onRequestClose={() => setBulkModalVisible(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Bulk Assign Commission ({selectedPartnerIds.length})</Text>
                <TouchableOpacity onPress={() => setBulkModalVisible(false)}>
                  <Icon name="x" size={20} color={themeC.textMid} />
                </TouchableOpacity>
              </View>
              <Text style={styles.label}>Commission Type</Text>
              <View style={styles.chipRow}>
                {(['fixed', 'percentage'] as const).map((ct) => (
                  <TouchableOpacity
                    key={ct}
                    style={[styles.chip, bulkCommissionType === ct && styles.activeChip]}
                    onPress={() => setBulkCommissionType(ct)}
                  >
                    <Text style={[styles.chipText, bulkCommissionType === ct && styles.activeChipText]}>
                      {ct === 'fixed' ? 'Fixed (₹)' : 'Percentage (%)'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.label}>Product ID (optional, blank = global)</Text>
              <TextInput
                style={styles.input}
                placeholder="Optional product ID"
                placeholderTextColor={themeC.textLight}
                value={bulkProductId}
                onChangeText={setBulkProductId}
              />
              <Text style={styles.label}>Commission Value</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 500 or 2.5"
                placeholderTextColor={themeC.textLight}
                keyboardType="numeric"
                value={bulkCommissionValue}
                onChangeText={setBulkCommissionValue}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setBulkModalVisible(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveBtn} onPress={handleBulkAssign} disabled={submitting}>
                  {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveBtnText}>Assign</Text>}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Add Rule Modal */}
        <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={() => setModalVisible(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{i18n.t('commissions.new_commission_rule', 'New Commission Rule')}</Text>
                <TouchableOpacity onPress={() => setModalVisible(false)}>
                  <Icon name="x" size={20} color={themeC.textMid} />
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>{i18n.t('commissions.product_type', 'Product Type')}</Text>
              <View style={styles.chipRow}>
                {['CREDIT_CARD', 'PERSONAL_LOAN', 'BUSINESS_LOAN', 'HOME_LOAN'].map((pt) => (
                  <TouchableOpacity
                    key={pt}
                    style={[styles.chip, productType === pt && styles.activeChip]}
                    onPress={() => setProductType(pt)}
                  >
                    <Text style={[styles.chipText, productType === pt && styles.activeChipText]}>
                      {pt.replace('_', ' ')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>{i18n.t('commissions.partner_tier', 'Partner Tier')}</Text>
              <View style={styles.chipRow}>
                {['SILVER', 'GOLD', 'DIAMOND', 'PLATINUM'].map((tier) => (
                  <TouchableOpacity
                    key={tier}
                    style={[styles.chip, partnerTier === tier && styles.activeChip]}
                    onPress={() => setPartnerTier(tier)}
                  >
                    <Text style={[styles.chipText, partnerTier === tier && styles.activeChipText]}>{tier}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Commission Type</Text>
              <View style={styles.chipRow}>
                {(['FLAT', 'PERCENTAGE'] as const).map((ct) => (
                  <TouchableOpacity
                    key={ct}
                    style={[styles.chip, commissionType === ct && styles.activeChip]}
                    onPress={() => setCommissionType(ct)}
                  >
                    <Text style={[styles.chipText, commissionType === ct && styles.activeChipText]}>{ct}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>{i18n.t('commissions.payout_value_or', 'Payout Value (₹ or %)')}</Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('commissions.e_g_1500_or_1_5', 'e.g. 1500 or 1.5')}
                placeholderTextColor={themeC.textLight}
                keyboardType="numeric"
                value={commissionAmount}
                onChangeText={setCommissionAmount}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setModalVisible(false)}>
                  <Text style={styles.cancelBtnText}>{i18n.t('commissions.cancel', 'Cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveBtn} onPress={handleCreateRule} disabled={submitting}>
                  {submitting ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.saveBtnText}>{i18n.t('commissions.save_rule', 'Save Rule')}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaView>
  );
}

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    container: { flex: 1, backgroundColor: C.bg },
    flex1: { flex: 1 },
    mainScrollContent: { padding: spacing.md, paddingBottom: 48 },
    header: {
      backgroundColor: C.bg,
      paddingHorizontal: spacing.md,
      paddingTop: 10,
      paddingBottom: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    backBtn: { padding: 4 },
    headerTitleWrap: { flex: 1 },
    headerTitle: { fontSize: 19, fontWeight: '800', color: C.text },
    headerSubtitle: { fontSize: 12, color: C.textMid, marginTop: 1 },
    refreshBtn: {
      width: 36,
      height: 36,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabScroll: { paddingBottom: 10, gap: 8 },
    tabButton: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    tabButtonActive: { backgroundColor: C.primary, borderColor: C.primary },
    tabButtonText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    tabButtonTextActive: { color: '#FFFFFF' },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 8,
      marginBottom: 12,
    },
    searchInput: { flex: 1, fontSize: 13.5, color: C.text, padding: 0 },
    actionBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    sectionHeader: { fontSize: 14, fontWeight: '800', color: C.text },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.primary,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
      gap: 5,
    },
    addBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
    centerContainer: { paddingVertical: 60, justifyContent: 'center', alignItems: 'center' },
    loadingText: { marginTop: spacing.sm, fontSize: 13.5, color: C.textMid },
    card: {
      backgroundColor: C.card,
      borderRadius: 8,
      padding: spacing.md,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: C.border,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
      gap: 8,
    },
    tierBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#F59E0B20',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      gap: 4,
    },
    tierText: { fontSize: 11, fontWeight: '700', color: '#D97706' },
    payoutBadge: {
      backgroundColor: '#1D4ED820',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 6,
    },
    payoutText: { fontSize: 13, fontWeight: '800', color: C.primary },
    productName: { fontSize: 15, fontWeight: '700', color: C.text, marginBottom: 4 },
    subDetail: { fontSize: 12, color: C.textMid, marginBottom: 4 },
    cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
    dateText: { fontSize: 11, color: C.textLight },
    deleteBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      backgroundColor: '#EF444418',
    },
    deleteBtnText: { fontSize: 11.5, fontWeight: '700', color: '#EF4444' },
    metricCard: {
      backgroundColor: C.card,
      borderRadius: 8,
      padding: spacing.lg,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: C.border,
    },
    metricLabel: { fontSize: 11.5, fontWeight: '700', color: C.textMid, textTransform: 'uppercase' },
    metricValue: { fontSize: 22, fontWeight: '900', color: C.text, marginTop: 4 },
    emptyWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 48,
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
    },
    emptyTitle: { fontSize: 15, fontWeight: '700', color: C.text, marginTop: spacing.sm },
    emptySub: { fontSize: 12, color: C.textLight, marginTop: 4 },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      padding: spacing.lg,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md,
    },
    modalTitle: { fontSize: 17, fontWeight: '800', color: C.text },
    label: { fontSize: 12, fontWeight: '700', color: C.textMid, marginBottom: 6, marginTop: 8 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
    },
    activeChip: { backgroundColor: C.primary, borderColor: C.primary },
    chipText: { fontSize: 11.5, fontWeight: '600', color: C.textMid },
    activeChipText: { color: '#fff' },
    input: {
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 14,
      color: C.text,
      marginBottom: spacing.md,
    },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
    cancelBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
    },
    cancelBtnText: { fontSize: 13.5, fontWeight: '600', color: C.text },
    saveBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: C.primary,
      minWidth: 90,
      alignItems: 'center',
    },
    saveBtnText: { fontSize: 13.5, fontWeight: '700', color: '#fff' },
    statusChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      marginRight: 8,
    },
    statusChipActive: { backgroundColor: C.primary, borderColor: C.primary },
    statusChipText: { fontSize: 11.5, fontWeight: '700', color: C.textMid },
    statusChipTextActive: { color: '#fff' },
    bulkBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: '#1D4ED815',
      borderWidth: 1,
      borderColor: '#1D4ED840',
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginBottom: 10,
    },
    bulkBarText: { fontSize: 12.5, fontWeight: '700', color: C.primary },
    partnerCard: {
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      padding: spacing.md,
      marginBottom: 10,
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    partnerName: { fontSize: 14, fontWeight: '800', color: C.text },
    partnerMeta: { fontSize: 12, color: C.textLight, marginTop: 2 },
    partnerStats: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: C.border,
    },
    partnerStatNum: { fontSize: 14, fontWeight: '800', color: C.text, textAlign: 'center' },
    partnerStatLabel: { fontSize: 10.5, fontWeight: '600', color: C.textLight, textAlign: 'center', marginTop: 2 },
    ruleCard: {
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      padding: spacing.md,
      marginBottom: 10,
    },
    ruleName: { fontSize: 14, fontWeight: '800', color: C.text, marginBottom: 2 },
    rateInput: {
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 9,
      fontSize: 14,
      color: C.text,
      backgroundColor: C.bg,
    },
    paginationBox: {
      marginTop: 6,
      padding: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      gap: 10,
    },
    limitRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    limitLabel: { fontSize: 12, fontWeight: '600', color: C.textMid },
    limitPill: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    limitPillActive: { backgroundColor: C.primary, borderColor: C.primary },
    limitPillText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    limitPillTextActive: { color: '#FFFFFF' },
    pageNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    pageBtn: { backgroundColor: C.primary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    pageBtnDisabled: { opacity: 0.45 },
    pageBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    pageInfo: { fontSize: 12, fontWeight: '600', color: C.textMid },
  });
};
