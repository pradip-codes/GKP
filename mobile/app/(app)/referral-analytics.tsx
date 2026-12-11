import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  FlatList,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';

interface EmployeeReferralItem {
  id: string | number;
  referral_code?: string;
  referred_name?: string;
  referred_email?: string;
  referred_mobile?: string;
  status?: string;
  referral_type?: string;
  created_at?: string;
  referrer_name?: string;
  referrer_code?: string;
  total_applications?: number | string;
  total_earned?: number | string;
}

interface TopReferrerItem {
  id: string | number;
  first_name?: string;
  last_name?: string;
  partner_code?: string;
  referral_count?: number;
  children_count?: number;
  team_commission?: number | string;
  email?: string;
  mobile?: string;
  status?: string;
}

interface TopTeamItem {
  id: string | number;
  first_name?: string;
  last_name?: string;
  partner_code?: string;
  children_count?: number;
  team_commission?: number | string;
  email?: string;
  mobile?: string;
}

interface PartnerMemberItem {
  id: string | number;
  full_name?: string;
  partner_code?: string;
  mobile?: string;
  joined_at?: string;
  commission_rate?: number | string;
}

interface ReferralAnalyticsPayload {
  total_partners?: number;
  active_partners?: number;
  inactive_partners?: number;
  pending_kyc?: number;
  approved_kyc?: number;
  total_team_members?: number;
  largest_team_size?: number;
  highest_team_commission?: number;
  daily_registrations?: number;
  weekly_registrations?: number;
  monthly_registrations?: number;
  referral_conversion_rate?: number;
  average_team_size?: number;
  top_referrers?: TopReferrerItem[];
  top_performing_teams?: TopTeamItem[];
  employee_candidate_referrals?: EmployeeReferralItem[];
  employee_partner_referrals?: EmployeeReferralItem[];
  employee_referral_summary?: {
    total_candidate_referrals?: number;
    total_partner_referrals?: number;
    total_employee_referrals?: number;
  };
}

export default function ReferralAnalyticsScreen() {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const C = isDark ? darkColors : lightThemeColors;
  const styles = useMemo(() => createThemedStyles(isDark, C), [isDark, C]);

  const [data, setData] = useState<ReferralAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');

  // Website ReferralAnalyticsView.jsx tab state: 'employee' | 'partner'
  const [activeTab, setActiveTab] = useState<'employee' | 'partner'>('employee');
  const [searchText, setSearchText] = useState('');

  // Partner Team Hierarchy State for Super Admin inspection (website parity)
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');
  const [partnerMembers, setPartnerMembers] = useState<PartnerMemberItem[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [partnerPickerOpen, setPartnerPickerOpen] = useState(false);

  const fetchTeamMembersForPartner = useCallback(async (pId: string) => {
    if (!pId) return;
    setLoadingMembers(true);
    try {
      const res = await apiClient.get(`/team/members?partner_id=${encodeURIComponent(pId)}&limit=50`);
      if (res.data?.success) {
        setPartnerMembers(Array.isArray(res.data.data) ? res.data.data : []);
      } else {
        setPartnerMembers([]);
      }
    } catch (e) {
      console.error('Failed to load partner team members:', e);
      setPartnerMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  const fetchReferralAnalytics = useCallback(async () => {
    setErr('');
    try {
      const res = await apiClient.get('/superadmin/referral-analytics');
      if (res.data?.success) {
        setData(res.data.data || {});
      } else {
        setErr(res.data?.message || 'No referral data available.');
      }
    } catch (e: any) {
      console.error('Failed to load referral analytics:', e);
      setErr(e?.response?.data?.message || e?.message || 'Failed to load referral analytics');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchReferralAnalytics();
  }, [fetchReferralAnalytics]);

  // Automatically select first top-performing partner team (matching website lines 86-91)
  useEffect(() => {
    const teams = data?.top_performing_teams || [];
    if (teams.length > 0 && !selectedPartnerId) {
      const firstId = String(teams[0].id);
      setSelectedPartnerId(firstId);
      fetchTeamMembersForPartner(firstId);
    }
  }, [data?.top_performing_teams, selectedPartnerId, fetchTeamMembersForPartner]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchReferralAnalytics();
    if (selectedPartnerId) {
      fetchTeamMembersForPartner(selectedPartnerId);
    }
  };

  const {
    total_partners = 0,
    active_partners = 0,
    inactive_partners = 0,
    pending_kyc = 0,
    approved_kyc = 0,
    total_team_members = 0,
    largest_team_size = 0,
    highest_team_commission = 0,
    daily_registrations = 0,
    weekly_registrations = 0,
    monthly_registrations = 0,
    referral_conversion_rate = 0,
    average_team_size = 0,
    top_referrers = [],
    top_performing_teams = [],
    employee_candidate_referrals = [],
    employee_partner_referrals = [],
    employee_referral_summary = {
      total_candidate_referrals: 0,
      total_partner_referrals: 0,
      total_employee_referrals: 0,
    },
  } = data || {};

  // Search filtering helper across candidate referrals, partner referrals, and leaderboards
  const q = searchText.trim().toLowerCase();

  const filteredCandidates = useMemo(() => {
    if (!q) return employee_candidate_referrals;
    return employee_candidate_referrals.filter(
      (c) =>
        (c.referred_name || '').toLowerCase().includes(q) ||
        (c.referral_code || '').toLowerCase().includes(q) ||
        (c.referrer_name || '').toLowerCase().includes(q) ||
        (c.referrer_code || '').toLowerCase().includes(q) ||
        (c.referred_mobile || '').toLowerCase().includes(q)
    );
  }, [employee_candidate_referrals, q]);

  const filteredReferredPartners = useMemo(() => {
    if (!q) return employee_partner_referrals;
    return employee_partner_referrals.filter(
      (p) =>
        (p.referred_name || '').toLowerCase().includes(q) ||
        (p.referral_code || '').toLowerCase().includes(q) ||
        (p.referrer_name || '').toLowerCase().includes(q) ||
        (p.referrer_code || '').toLowerCase().includes(q) ||
        (p.referred_mobile || '').toLowerCase().includes(q)
    );
  }, [employee_partner_referrals, q]);

  const filteredTopReferrers = useMemo(() => {
    if (!q) return top_referrers;
    return top_referrers.filter(
      (r) =>
        `${r.first_name || ''} ${r.last_name || ''}`.toLowerCase().includes(q) ||
        (r.partner_code || '').toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q)
    );
  }, [top_referrers, q]);

  const filteredTopTeams = useMemo(() => {
    if (!q) return top_performing_teams;
    return top_performing_teams.filter(
      (t) =>
        `${t.first_name || ''} ${t.last_name || ''}`.toLowerCase().includes(q) ||
        (t.partner_code || '').toLowerCase().includes(q)
    );
  }, [top_performing_teams, q]);

  const selectedTeamObj = top_performing_teams.find((t) => String(t.id) === selectedPartnerId);

  if (loading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={22} color={C.text} />
          </TouchableOpacity>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>Referral Analytics</Text>
            <Text style={styles.headerSubtitle}>Platform referral & downline insights</Text>
          </View>
        </View>
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={C.primary} />
          <Text style={styles.centerStateText}>Loading Platform Referral Insights...</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header matching Super Admin mobile pages */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.iconBtn}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={C.text} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Referral Analytics
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Employee referrals & partner downline network
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleRefresh}
          style={styles.iconBtn}
          accessibilityLabel="Refresh referral analytics"
        >
          <Ionicons name="refresh-outline" size={20} color={C.primary} />
        </TouchableOpacity>
      </View>

      {err || !data ? (
        <View style={styles.centerState}>
          <Ionicons name="alert-circle-outline" size={40} color={C.error} />
          <Text style={[styles.centerStateText, { color: C.error, fontWeight: '600' }]}>
            {err || 'No referral data available.'}
          </Text>
          <TouchableOpacity style={styles.retryBtn} onPress={handleRefresh}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={C.primary}
              colors={[C.primary]}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {/* 4 Metric KPI Cards (exact website ReferralAnalyticsView.jsx parity) */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <Text style={styles.kpiTopLabel}>TOTAL NETWORK SIZE</Text>
                <View style={[styles.kpiIconBox, { backgroundColor: C.primarySoft }]}>
                  <Ionicons name="people" size={17} color={C.primary} />
                </View>
              </View>
              <Text style={styles.kpiValue}>{Number(total_partners).toLocaleString('en-IN')}</Text>
              <Text style={styles.kpiSubtext}>
                {total_team_members} Downline Referral Members
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <Text style={styles.kpiTopLabel}>EMPLOYEE REFERRALS</Text>
                <View style={[styles.kpiIconBox, { backgroundColor: C.primarySoft }]}>
                  <Ionicons name="person-add" size={17} color={C.primaryDark} />
                </View>
              </View>
              <Text style={styles.kpiValue}>
                {employee_referral_summary.total_employee_referrals ?? 0}
              </Text>
              <Text style={[styles.kpiSubtext, { color: C.primary, fontWeight: '600' }]}>
                {employee_referral_summary.total_candidate_referrals ?? 0} Candidates •{' '}
                {employee_referral_summary.total_partner_referrals ?? 0} Partners
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <Text style={styles.kpiTopLabel}>REFERRAL CONVERSION</Text>
                <View style={[styles.kpiIconBox, { backgroundColor: C.successSoft }]}>
                  <Ionicons
                    name="trending-up"
                    size={17}
                    color={isDark ? C.accent : '#15803D'}
                  />
                </View>
              </View>
              <Text style={styles.kpiValue}>{referral_conversion_rate}%</Text>
              <Text
                style={[
                  styles.kpiSubtext,
                  { color: isDark ? C.accent : '#15803D', fontWeight: '600' },
                ]}
              >
                Avg Team Size: {average_team_size} members
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <Text style={styles.kpiTopLabel}>HIGHEST TEAM COMM.</Text>
                <View style={[styles.kpiIconBox, { backgroundColor: C.purpleLight }]}>
                  <Ionicons name="wallet" size={17} color={C.purple} />
                </View>
              </View>
              <Text style={styles.kpiValue}>
                ₹{Number(highest_team_commission).toLocaleString('en-IN')}
              </Text>
              <Text style={styles.kpiSubtext}>Largest Team: {largest_team_size} partners</Text>
            </View>
          </View>

          {/* Compact Partner Health Pills (extra summary fields returned by API) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.healthStrip}
          >
            <View style={styles.healthPill}>
              <View style={[styles.dot, { backgroundColor: C.accent }]} />
              <Text style={styles.healthText}>Active: {active_partners}</Text>
            </View>
            <View style={styles.healthPill}>
              <View style={[styles.dot, { backgroundColor: C.textLight }]} />
              <Text style={styles.healthText}>Inactive: {inactive_partners}</Text>
            </View>
            <View style={styles.healthPill}>
              <View style={[styles.dot, { backgroundColor: C.primary }]} />
              <Text style={styles.healthText}>Approved KYC: {approved_kyc}</Text>
            </View>
            <View style={styles.healthPill}>
              <View style={[styles.dot, { backgroundColor: C.warning }]} />
              <Text style={styles.healthText}>Pending KYC: {pending_kyc}</Text>
            </View>
          </ScrollView>

          {/* Search Input */}
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={17} color={C.textLight} />
            <TextInput
              style={styles.searchInput}
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search name, referral code, employee or mobile..."
              placeholderTextColor={C.textLight}
            />
            {searchText.length > 0 && (
              <TouchableOpacity onPress={() => setSearchText('')}>
                <Ionicons name="close-circle" size={17} color={C.textLight} />
              </TouchableOpacity>
            )}
          </View>

          {/* Referral Analytics Tabs Switcher (matching website lines 138-169) */}
          <View style={styles.tabsRow}>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'employee' && styles.tabBtnEmployeeActive]}
              onPress={() => setActiveTab('employee')}
            >
              <Ionicons
                name="people-outline"
                size={16}
                color={activeTab === 'employee' ? C.primary : C.textMid}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'employee' && { color: C.primary, fontWeight: '800' },
                ]}
                numberOfLines={1}
              >
                Employee Referral Hub ({employee_referral_summary.total_employee_referrals ?? 0})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'partner' && styles.tabBtnPartnerActive]}
              onPress={() => setActiveTab('partner')}
            >
              <Ionicons
                name="git-network-outline"
                size={16}
                color={activeTab === 'partner' ? C.primaryDark : C.textMid}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'partner' && {
                    color: isDark ? C.primary : C.primaryDark,
                    fontWeight: '800',
                  },
                ]}
                numberOfLines={1}
              >
                Partner Network ({total_team_members})
              </Text>
            </TouchableOpacity>
          </View>

          {/* TAB 1: EMPLOYEE REFERRAL HUB */}
          {activeTab === 'employee' && (
            <View style={styles.tabContent}>
              {/* Employee Referred Candidates Table */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <Ionicons name="people" size={18} color={C.primary} />
                  <Text style={styles.sectionTitle}>
                    Employee Referred Candidates (Career Registration)
                  </Text>
                </View>

                {filteredCandidates.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>
                      No candidate referrals registered via employee links yet.
                    </Text>
                  </View>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View>
                      <View style={styles.tableHeaderRow}>
                        <Text style={[styles.thCell, { width: 115 }]}>Ref Code</Text>
                        <Text style={[styles.thCell, { width: 145 }]}>Candidate Name</Text>
                        <Text style={[styles.thCell, { width: 185 }]}>Contact Info</Text>
                        <Text style={[styles.thCell, { width: 155 }]}>Referred By (Employee)</Text>
                        <Text style={[styles.thCell, { width: 120 }]}>Interview Status</Text>
                        <Text style={[styles.thCell, { width: 110 }]}>Registered Date</Text>
                      </View>

                      {filteredCandidates.map((cand, idx) => {
                        const isSelected = (cand.status || '').toUpperCase() === 'SELECTED';
                        return (
                          <View
                            key={`${cand.id}-${idx}`}
                            style={[
                              styles.tableDataRow,
                              idx % 2 === 1 && styles.tableDataRowAlt,
                            ]}
                          >
                            <Text
                              style={[
                                styles.tdCell,
                                { width: 115, fontWeight: '800', color: C.primary },
                              ]}
                              numberOfLines={1}
                            >
                              {cand.referral_code || '—'}
                            </Text>
                            <Text
                              style={[styles.tdCell, { width: 145, fontWeight: '700' }]}
                              numberOfLines={1}
                            >
                              {cand.referred_name || '—'}
                            </Text>
                            <View style={{ width: 185, paddingRight: 8 }}>
                              <Text
                                style={{ fontSize: 12, color: C.textMid }}
                                numberOfLines={1}
                              >
                                {cand.referred_email || '—'}
                              </Text>
                              <Text
                                style={{ fontSize: 11, color: C.textLight }}
                                numberOfLines={1}
                              >
                                {cand.referred_mobile || '—'}
                              </Text>
                            </View>
                            <View style={{ width: 155, paddingRight: 8 }}>
                              <Text
                                style={{ fontSize: 12, fontWeight: '800', color: C.primary }}
                                numberOfLines={1}
                              >
                                {cand.referrer_name || 'Employee Referral'}
                              </Text>
                              <Text
                                style={{ fontSize: 11, color: C.textLight }}
                                numberOfLines={1}
                              >
                                ID: {cand.referrer_code || 'EMP'}
                              </Text>
                            </View>
                            <View style={{ width: 120, justifyContent: 'center' }}>
                              <View
                                style={[
                                  styles.statusBadge,
                                  {
                                    backgroundColor: isSelected
                                      ? C.successSoft
                                      : C.warningSoft,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusBadgeText,
                                    {
                                      color: isSelected
                                        ? isDark
                                          ? C.accent
                                          : '#059669'
                                        : isDark
                                        ? '#FBBF24'
                                        : '#D97706',
                                    },
                                  ]}
                                >
                                  {cand.status || 'REGISTERED'}
                                </Text>
                              </View>
                            </View>
                            <Text
                              style={[
                                styles.tdCell,
                                { width: 110, fontSize: 12, color: C.textLight },
                              ]}
                            >
                              {cand.created_at
                                ? new Date(cand.created_at).toLocaleDateString('en-IN')
                                : '—'}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </ScrollView>
                )}
              </View>

              {/* Employee Referred Partners Table */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <Ionicons name="person-add" size={18} color={C.primaryDark} />
                  <Text style={styles.sectionTitle}>
                    Employee Referred Partners (Partner Onboarding)
                  </Text>
                </View>

                {filteredReferredPartners.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>
                      No partners onboarded via employee referral links yet.
                    </Text>
                  </View>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View>
                      <View style={styles.tableHeaderRow}>
                        <Text style={[styles.thCell, { width: 115 }]}>Partner Code</Text>
                        <Text style={[styles.thCell, { width: 145 }]}>Partner Name</Text>
                        <Text style={[styles.thCell, { width: 185 }]}>Contact Info</Text>
                        <Text style={[styles.thCell, { width: 155 }]}>Referred By (Employee)</Text>
                        <Text style={[styles.thCell, { width: 110 }]}>KYC Status</Text>
                        <Text style={[styles.thCell, { width: 130 }]}>Applications Lead</Text>
                      </View>

                      {filteredReferredPartners.map((part, idx) => {
                        const isApproved = (part.status || '').toLowerCase() === 'approved';
                        return (
                          <View
                            key={`${part.id}-${idx}`}
                            style={[
                              styles.tableDataRow,
                              idx % 2 === 1 && styles.tableDataRowAlt,
                            ]}
                          >
                            <Text
                              style={[
                                styles.tdCell,
                                { width: 115, fontWeight: '800', color: C.primary },
                              ]}
                              numberOfLines={1}
                            >
                              {part.referral_code || '—'}
                            </Text>
                            <Text
                              style={[styles.tdCell, { width: 145, fontWeight: '700' }]}
                              numberOfLines={1}
                            >
                              {part.referred_name || '—'}
                            </Text>
                            <View style={{ width: 185, paddingRight: 8 }}>
                              <Text
                                style={{ fontSize: 12, color: C.textMid }}
                                numberOfLines={1}
                              >
                                {part.referred_email || '—'}
                              </Text>
                              <Text
                                style={{ fontSize: 11, color: C.textLight }}
                                numberOfLines={1}
                              >
                                {part.referred_mobile || '—'}
                              </Text>
                            </View>
                            <View style={{ width: 155, paddingRight: 8 }}>
                              <Text
                                style={{ fontSize: 12, fontWeight: '800', color: C.primaryDark }}
                                numberOfLines={1}
                              >
                                {part.referrer_name || 'Employee Referral'}
                              </Text>
                              <Text
                                style={{ fontSize: 11, color: C.textLight }}
                                numberOfLines={1}
                              >
                                ID: {part.referrer_code || 'EMP'}
                              </Text>
                            </View>
                            <View style={{ width: 110, justifyContent: 'center' }}>
                              <View
                                style={[
                                  styles.statusBadge,
                                  {
                                    backgroundColor: isApproved
                                      ? C.successSoft
                                      : C.warningSoft,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusBadgeText,
                                    {
                                      color: isApproved
                                        ? isDark
                                          ? C.accent
                                          : '#059669'
                                        : isDark
                                        ? '#FBBF24'
                                        : '#D97706',
                                    },
                                  ]}
                                >
                                  {(part.status || 'DRAFT').toUpperCase()}
                                </Text>
                              </View>
                            </View>
                            <Text
                              style={[
                                styles.tdCell,
                                {
                                  width: 130,
                                  fontWeight: '700',
                                  color: isDark ? C.accent : '#15803D',
                                },
                              ]}
                            >
                              {part.total_applications || 0} Apps Submitted
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </ScrollView>
                )}
              </View>
            </View>
          )}

          {/* TAB 2: PARTNER DOWNLINE NETWORK */}
          {activeTab === 'partner' && (
            <View style={styles.tabContent}>
              {/* Growth Trends Banner (Partner Registration Trajectory) */}
              <View style={[styles.sectionCard, { backgroundColor: C.bgSecondary }]}>
                <View style={styles.sectionHeaderRow}>
                  <Ionicons name="person-add" size={18} color={C.primary} />
                  <Text style={styles.sectionTitle}>Partner Registration Trajectory</Text>
                </View>
                <View style={styles.trajectoryGrid}>
                  <View style={styles.trajectoryBox}>
                    <Text style={styles.trajectoryLabel}>Today</Text>
                    <Text style={styles.trajectoryValue}>+{daily_registrations}</Text>
                  </View>
                  <View style={styles.trajectoryBox}>
                    <Text style={styles.trajectoryLabel}>This Week</Text>
                    <Text style={[styles.trajectoryValue, { color: C.primary }]}>
                      +{weekly_registrations}
                    </Text>
                  </View>
                  <View style={styles.trajectoryBox}>
                    <Text style={styles.trajectoryLabel}>This Month</Text>
                    <Text
                      style={[
                        styles.trajectoryValue,
                        { color: isDark ? C.accent : '#15803D' },
                      ]}
                    >
                      +{monthly_registrations}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Super Admin Partner Team Commission Split Hierarchy Inspector */}
              <View
                style={[
                  styles.sectionCard,
                  {
                    backgroundColor: C.bgSecondary,
                    borderColor: isDark ? C.borderAccent : '#BFDBFE',
                  },
                ]}
              >
                <View style={styles.inspectorHeader}>
                  <View style={styles.sectionHeaderRow}>
                    <Ionicons name="people" size={18} color={C.primary} />
                    <Text style={styles.sectionTitle}>
                      Partner Team Commission Split Hierarchy
                    </Text>
                  </View>
                  <Text style={styles.inspectorSub}>
                    Inspect Partner → Team Member percentages set by partners
                  </Text>
                </View>

                {top_performing_teams.length > 0 && (
                  <TouchableOpacity
                    style={styles.partnerSelectorBtn}
                    onPress={() => setPartnerPickerOpen(true)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.partnerSelectorLabel}>Selected Parent Partner</Text>
                      <Text style={styles.partnerSelectorValue} numberOfLines={1}>
                        {selectedTeamObj
                          ? `${selectedTeamObj.first_name || ''} ${selectedTeamObj.last_name || ''} (${selectedTeamObj.partner_code || ''})`
                          : 'Choose partner team'}
                      </Text>
                    </View>
                    <Ionicons name="chevron-down" size={18} color={C.primary} />
                  </TouchableOpacity>
                )}

                {loadingMembers ? (
                  <View style={styles.emptyBox}>
                    <ActivityIndicator size="small" color={C.primary} />
                    <Text style={styles.emptyText}>Loading downline team members...</Text>
                  </View>
                ) : partnerMembers.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>
                      No team members in this partner&apos;s downline network yet.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.hierarchyList}>
                    <View style={styles.hierarchyRootBar}>
                      <Text style={styles.hierarchyRootText}>
                        Parent Partner ↓ Downline Team Member Split Breakdown
                      </Text>
                    </View>

                    {partnerMembers.map((m) => {
                      const memberPct = parseFloat(String(m.commission_rate || 90));
                      const partnerPct = parseFloat((100 - memberPct).toFixed(2));
                      return (
                        <View key={String(m.id)} style={styles.hierarchyMemberCard}>
                          <View style={styles.hierarchyMemberTop}>
                            <Text style={styles.hierarchyTreeBranch}>├──</Text>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.hierarchyMemberName}>
                                {m.full_name || 'Team Member'} ({m.partner_code || 'N/A'})
                              </Text>
                              <Text style={styles.hierarchyMemberMeta}>
                                Mobile: {m.mobile || '—'} • Joined:{' '}
                                {m.joined_at
                                  ? new Date(m.joined_at).toLocaleDateString('en-IN')
                                  : '—'}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.splitBadgesRow}>
                            <View
                              style={[
                                styles.splitBadge,
                                {
                                  backgroundColor: C.successSoft,
                                  borderColor: isDark ? 'rgba(156,216,61,0.35)' : '#BBF7D0',
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.splitBadgeText,
                                  { color: isDark ? C.accent : '#15803D' },
                                ]}
                              >
                                Member: {memberPct}%
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.splitBadge,
                                {
                                  backgroundColor: C.purpleLight,
                                  borderColor: isDark ? 'rgba(139,92,246,0.35)' : '#DDD6FE',
                                },
                              ]}
                            >
                              <Text style={[styles.splitBadgeText, { color: C.purple }]}>
                                Partner Split: {partnerPct}%
                              </Text>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Top Referrers Leaderboard (Direct Invites) */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <Ionicons name="star" size={18} color={C.gold} />
                  <Text style={styles.sectionTitle}>Top Referrers (Direct Invites)</Text>
                </View>

                {filteredTopReferrers.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>No referrer records found.</Text>
                  </View>
                ) : (
                  <View style={styles.leaderboardList}>
                    {filteredTopReferrers.map((ref, idx) => (
                      <View key={String(ref.id)} style={styles.leaderboardRow}>
                        <View style={styles.leaderboardLeft}>
                          <Text style={styles.leaderboardName} numberOfLines={1}>
                            #{idx + 1} {ref.first_name || ''} {ref.last_name || ''} (
                            {ref.partner_code || 'N/A'})
                          </Text>
                          <Text style={styles.leaderboardMeta} numberOfLines={1}>
                            {ref.email || ref.mobile || '—'}
                          </Text>
                        </View>
                        <View style={styles.leaderboardRight}>
                          <Text
                            style={[
                              styles.leaderboardPrimaryStat,
                              { color: isDark ? C.accent : '#15803D' },
                            ]}
                          >
                            {ref.referral_count || 0} Invites
                          </Text>
                          <Text style={styles.leaderboardSecondaryStat}>
                            {ref.children_count || 0} Direct Children
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              {/* Top Performing Teams Leaderboard (Overrides) */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <Ionicons name="analytics" size={18} color={C.purple} />
                  <Text style={styles.sectionTitle}>Top Performing Teams (Overrides)</Text>
                </View>

                {filteredTopTeams.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>No team commission overrides generated yet.</Text>
                  </View>
                ) : (
                  <View style={styles.leaderboardList}>
                    {filteredTopTeams.map((team, idx) => (
                      <TouchableOpacity
                        key={String(team.id)}
                        style={styles.leaderboardRow}
                        onPress={() => {
                          const pId = String(team.id);
                          setSelectedPartnerId(pId);
                          fetchTeamMembersForPartner(pId);
                        }}
                      >
                        <View style={styles.leaderboardLeft}>
                          <Text style={styles.leaderboardName} numberOfLines={1}>
                            #{idx + 1} {team.first_name || ''} {team.last_name || ''} (
                            {team.partner_code || 'N/A'})
                          </Text>
                          <Text style={styles.leaderboardMeta}>
                            Team Members: {team.children_count || 0}
                          </Text>
                        </View>
                        <View style={styles.leaderboardRight}>
                          <Text style={[styles.leaderboardPrimaryStat, { color: C.purple }]}>
                            ₹{parseFloat(String(team.team_commission || 0)).toLocaleString('en-IN')}
                          </Text>
                          <Text style={styles.leaderboardSecondaryStat}>Team Overrides</Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* Partner Team Selector Modal */}
      <Modal
        visible={partnerPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPartnerPickerOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setPartnerPickerOpen(false)}
        >
          <View style={styles.modalSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Parent Partner</Text>
              <TouchableOpacity onPress={() => setPartnerPickerOpen(false)}>
                <Ionicons name="close" size={20} color={C.textMid} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={top_performing_teams}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => {
                const pId = String(item.id);
                const isSelected = selectedPartnerId === pId;
                return (
                  <TouchableOpacity
                    style={[styles.modalOption, isSelected && styles.modalOptionActive]}
                    onPress={() => {
                      setSelectedPartnerId(pId);
                      fetchTeamMembersForPartner(pId);
                      setPartnerPickerOpen(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.modalOptionTitle,
                          isSelected && { color: C.primary, fontWeight: '700' },
                        ]}
                      >
                        {item.first_name || ''} {item.last_name || ''} ({item.partner_code || ''})
                      </Text>
                      <Text style={styles.modalOptionSub}>
                        Team Members: {item.children_count || 0} • Overrides: ₹
                        {parseFloat(String(item.team_commission || 0)).toLocaleString('en-IN')}
                      </Text>
                    </View>
                    {isSelected && <Ionicons name="checkmark" size={18} color={C.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const createThemedStyles = (isDark: boolean, C: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: C.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      gap: 10,
    },
    iconBtn: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTextWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: C.text,
    },
    headerSubtitle: {
      fontSize: 12,
      color: C.textMid,
      marginTop: 1,
    },
    centerState: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
      gap: 12,
    },
    centerStateText: {
      fontSize: 14,
      color: C.textLight,
      textAlign: 'center',
    },
    retryBtn: {
      backgroundColor: C.primary,
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 10,
    },
    retryBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: spacing.md,
      paddingBottom: 40,
      gap: 14,
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    kpiCard: {
      width: '48.5%',
      flexGrow: 1,
      minWidth: 155,
      backgroundColor: C.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: C.border,
      padding: 14,
    },
    kpiTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 6,
    },
    kpiTopLabel: {
      flex: 1,
      fontSize: 10.5,
      fontWeight: '700',
      color: C.textLight,
      letterSpacing: 0.4,
    },
    kpiIconBox: {
      width: 32,
      height: 32,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kpiValue: {
      fontSize: 22,
      fontWeight: '800',
      color: C.text,
      marginTop: 8,
    },
    kpiSubtext: {
      fontSize: 11.5,
      color: C.textMid,
      marginTop: 4,
    },
    healthStrip: {
      gap: 8,
      paddingVertical: 2,
    },
    healthPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 999,
      paddingHorizontal: 11,
      paddingVertical: 6,
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: 999,
    },
    healthText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: C.textMid,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 4,
    },
    searchInput: {
      flex: 1,
      fontSize: 13,
      color: C.text,
      paddingVertical: 8,
    },
    tabsRow: {
      flexDirection: 'row',
      gap: 8,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      paddingBottom: 10,
    },
    tabBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      paddingHorizontal: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    tabBtnEmployeeActive: {
      borderColor: C.primary,
      backgroundColor: C.primarySoft,
    },
    tabBtnPartnerActive: {
      borderColor: C.primaryDark,
      backgroundColor: C.primarySoft,
    },
    tabBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: C.textMid,
      flexShrink: 1,
    },
    tabContent: {
      gap: 14,
    },
    sectionCard: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 14,
      gap: 12,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    sectionTitle: {
      flex: 1,
      fontSize: 14.5,
      fontWeight: '800',
      color: C.text,
    },
    emptyBox: {
      paddingVertical: 20,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    emptyText: {
      fontSize: 13,
      color: C.textLight,
      textAlign: 'center',
    },
    tableHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.bgSecondary,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      paddingHorizontal: 10,
      paddingVertical: 10,
      borderTopLeftRadius: 8,
      borderTopRightRadius: 8,
    },
    thCell: {
      fontSize: 11.5,
      fontWeight: '700',
      color: C.textLight,
      paddingRight: 8,
    },
    tableDataRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderBottomWidth: 1,
      borderBottomColor: C.borderLight,
      paddingHorizontal: 10,
      paddingVertical: 11,
    },
    tableDataRowAlt: {
      backgroundColor: isDark ? C.bgTertiary : '#F8FAFC',
    },
    tdCell: {
      fontSize: 12.5,
      color: C.text,
      paddingRight: 8,
    },
    statusBadge: {
      alignSelf: 'flex-start',
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
    },
    statusBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
    },
    trajectoryGrid: {
      flexDirection: 'row',
      gap: 10,
    },
    trajectoryBox: {
      flex: 1,
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      paddingVertical: 12,
      paddingHorizontal: 8,
      alignItems: 'center',
    },
    trajectoryLabel: {
      fontSize: 11.5,
      color: C.textLight,
      fontWeight: '600',
    },
    trajectoryValue: {
      fontSize: 20,
      fontWeight: '800',
      color: C.text,
      marginTop: 4,
    },
    inspectorHeader: {
      gap: 3,
    },
    inspectorSub: {
      fontSize: 12,
      color: C.textMid,
    },
    partnerSelectorBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    partnerSelectorLabel: {
      fontSize: 10.5,
      fontWeight: '700',
      color: C.textLight,
      textTransform: 'uppercase',
    },
    partnerSelectorValue: {
      fontSize: 13,
      fontWeight: '700',
      color: C.text,
      marginTop: 1,
    },
    hierarchyList: {
      gap: 8,
    },
    hierarchyRootBar: {
      backgroundColor: C.card,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    hierarchyRootText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: C.primary,
    },
    hierarchyMemberCard: {
      backgroundColor: C.card,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      padding: 12,
      gap: 10,
    },
    hierarchyMemberTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    hierarchyTreeBranch: {
      fontSize: 14,
      color: C.textLight,
    },
    hierarchyMemberName: {
      fontSize: 13,
      fontWeight: '700',
      color: C.text,
    },
    hierarchyMemberMeta: {
      fontSize: 11,
      color: C.textLight,
      marginTop: 2,
    },
    splitBadgesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    splitBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 6,
      borderWidth: 1,
    },
    splitBadgeText: {
      fontSize: 11.5,
      fontWeight: '800',
    },
    leaderboardList: {
      gap: 9,
    },
    leaderboardRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.borderLight,
      borderRadius: 10,
      padding: 11,
      gap: 10,
    },
    leaderboardLeft: {
      flex: 1,
    },
    leaderboardName: {
      fontSize: 13,
      fontWeight: '700',
      color: C.text,
    },
    leaderboardMeta: {
      fontSize: 11,
      color: C.textLight,
      marginTop: 2,
    },
    leaderboardRight: {
      alignItems: 'flex-end',
    },
    leaderboardPrimaryStat: {
      fontSize: 13,
      fontWeight: '800',
    },
    leaderboardSecondaryStat: {
      fontSize: 11,
      color: C.textLight,
      marginTop: 2,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.55)',
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    modalSheet: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      maxHeight: '70%',
      overflow: 'hidden',
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    modalTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: C.text,
    },
    modalOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: C.borderLight,
      gap: 10,
    },
    modalOptionActive: {
      backgroundColor: C.primarySoft,
    },
    modalOptionTitle: {
      fontSize: 13.5,
      color: C.text,
      fontWeight: '600',
    },
    modalOptionSub: {
      fontSize: 11.5,
      color: C.textLight,
      marginTop: 2,
    },
  });
