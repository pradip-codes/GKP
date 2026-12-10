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
  Clipboard,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import { fetchAuditLogs } from '../../../services/super-admin.service';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

const BRAND_BLUE = '#1B74BB';
const PAGE_LIMIT = 15;

// Exact System Action options from website AuditLogs.jsx
const ACTION_OPTIONS = [
  { key: '', label: 'All Actions' },
  { key: 'CREATE_ADMIN', label: 'Create Admin' },
  { key: 'BLOCK_USER', label: 'Block User' },
  { key: 'UNBLOCK_USER', label: 'Unblock User' },
  { key: 'APPROVE_KYC', label: 'Approve KYC' },
  { key: 'REJECT_KYC', label: 'Reject KYC' },
  { key: 'MANUAL_WALLET_ADJUSTMENT', label: 'Wallet Adjust' },
  { key: 'APPROVE_WITHDRAWAL', label: 'Approve Payout' },
  { key: 'REJECT_WITHDRAWAL', label: 'Reject Payout' },
  { key: 'UPDATE_APPLICATION_STATUS', label: 'Update Application' },
  { key: 'SET_COMMISSION_RULE', label: 'Set Commission' },
];

export default function SuperAdminAuditLogsScreen() {
  useTranslation(); // subscribe to language changes
  const { isDark } = useTheme();
  const C = useMemo(() => (isDark ? darkColors : lightThemeColors), [isDark]);
  const styles = useMemo(() => createThemedStyles(isDark, C), [isDark, C]);

  const [logs, setLogs] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [action, setAction] = useState('');
  const [adminUser, setAdminUser] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');

  // Action Dropdown Modal & Log Detail Modal
  const [actionPickerVisible, setActionPickerVisible] = useState(false);
  const [selectedLog, setSelectedLog] = useState<any | null>(null);

  const fetchLogs = useCallback(
    async (override?: {
      page?: number;
      action?: string;
      adminUser?: string;
      startDate?: string;
      endDate?: string;
      isRefresh?: boolean;
    }) => {
      const targetPage = override?.page ?? page;
      const targetAction = override?.action !== undefined ? override.action : action;
      const targetAdminUser = (override?.adminUser !== undefined ? override.adminUser : adminUser).trim();
      const targetStart = (override?.startDate !== undefined ? override.startDate : startDate).trim();
      const targetEnd = (override?.endDate !== undefined ? override.endDate : endDate).trim();

      if (targetStart && !/^\d{4}-\d{2}-\d{2}$/.test(targetStart)) {
        setErr('Start Date must be in YYYY-MM-DD format.');
        return;
      }
      if (targetEnd && !/^\d{4}-\d{2}-\d{2}$/.test(targetEnd)) {
        setErr('End Date must be in YYYY-MM-DD format.');
        return;
      }

      if (override?.isRefresh) setRefreshing(true);
      else setLoading(true);
      setErr('');

      try {
        const res = await fetchAuditLogs({
          page: targetPage,
          limit: PAGE_LIMIT,
          action: targetAction || undefined,
          admin_user: targetAdminUser || undefined,
          start_date: targetStart || undefined,
          end_date: targetEnd || undefined,
        });

        if (res?.success !== false) {
          const list = Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res?.logs)
            ? res.logs
            : Array.isArray(res)
            ? res
            : [];
          setLogs(list);
          const pg = res?.pagination;
          const totalCount = pg?.total ?? list.length;
          setTotal(totalCount);
          setTotalPages(pg?.totalPages || Math.max(1, Math.ceil(totalCount / PAGE_LIMIT)));
        } else {
          setErr(res?.message || 'Failed to load audit logs');
        }
      } catch (e: any) {
        console.error('Audit logs fetch failed:', e);
        setErr(e?.message || 'Failed to load audit logs');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, action, adminUser, startDate, endDate]
  );

  // Fetch when page or action changes — mirrors website AuditLogs.jsx useEffect([page, action])
  useEffect(() => {
    fetchLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, action]);

  const handleFilterSubmit = () => {
    if (page !== 1) {
      setPage(1);
    } else {
      fetchLogs({ page: 1 });
    }
  };

  const handleResetFilters = () => {
    setAction('');
    setAdminUser('');
    setStartDate('');
    setEndDate('');
    setPage(1);
    setErr('');
    fetchLogs({
      page: 1,
      action: '',
      adminUser: '',
      startDate: '',
      endDate: '',
    });
  };

  const onRefresh = () => {
    fetchLogs({ isRefresh: true });
  };

  const selectedActionLabel = useMemo(
    () => ACTION_OPTIONS.find((opt) => opt.key === action)?.label || 'All Actions',
    [action]
  );

  const getActionBadgeStyle = (act: string) => {
    const upper = String(act || '').toUpperCase();
    if (upper.includes('CREATE') || upper.includes('APPROVE') || upper.includes('UNBLOCK')) {
      return { bg: C.successSoft, text: C.success };
    }
    if (upper.includes('BLOCK') || upper.includes('REJECT') || upper.includes('DELETE')) {
      return { bg: C.errorSoft, text: C.error };
    }
    return { bg: C.primarySoft, text: isDark ? C.primaryLight : BRAND_BLUE };
  };

  const formatTimestamp = (ts?: string) => {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return String(ts);
    }
  };

  const formatDetails = (details: any) => {
    if (details === null || details === undefined || details === '') return '—';
    if (typeof details === 'string') {
      try {
        return JSON.stringify(JSON.parse(details), null, 2);
      } catch {
        return details;
      }
    }
    try {
      return JSON.stringify(details, null, 2);
    } catch {
      return String(details);
    }
  };

  const copyDetails = (details: any) => {
    Clipboard.setString(formatDetails(details));
    Alert.alert('Copied', 'Audit log parameters copied to clipboard.');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
      {/* Standard Super Admin Header Bar */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={C.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('audit_logs.super_admin', 'SUPER ADMIN')}</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {i18n.t('audit_logs.audit_trail_security', 'System Audit Logs')}
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshIconBtn} onPress={onRefresh} disabled={refreshing || loading}>
          <Icon name="refresh-cw" size={16} color={BRAND_BLUE} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.contentList}
        contentContainerStyle={styles.contentContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BRAND_BLUE]} tintColor={BRAND_BLUE} />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Title & Description Card (mirrors website AuditLogs.jsx header) */}
        <View style={styles.introCard}>
          <View style={styles.introTitleRow}>
            <View style={styles.introIconBox}>
              <Icon name="shield" size={20} color={BRAND_BLUE} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.introTitle}>System Audit Logs</Text>
              <Text style={styles.introDesc}>
                Monitor administrative actions, policy changes, wallet updates, and profile updates across the platform
              </Text>
            </View>
          </View>

          <View style={styles.kpiRow}>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Total Records</Text>
              <Text style={[styles.kpiValue, { color: BRAND_BLUE }]}>{total}</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Showing</Text>
              <Text style={[styles.kpiValue, { color: C.success }]}>{logs.length}</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Page</Text>
              <Text style={[styles.kpiValue, { color: C.text }]}>
                {page}/{totalPages}
              </Text>
            </View>
          </View>
        </View>

        {/* Filter Panel (mirrors website AuditLogs.jsx filter card) */}
        <View style={styles.filterCard}>
          <Text style={styles.fieldLabel}>Admin Username / ID</Text>
          <View style={styles.inputBox}>
            <Icon name="search" size={16} color={C.textLight} />
            <TextInput
              style={styles.textInput}
              placeholder="Filter by Admin Email or ID"
              placeholderTextColor={C.textLight}
              value={adminUser}
              onChangeText={setAdminUser}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={handleFilterSubmit}
            />
            {adminUser.length > 0 && (
              <TouchableOpacity onPress={() => setAdminUser('')}>
                <Icon name="x" size={16} color={C.textLight} />
              </TouchableOpacity>
            )}
          </View>

          <Text style={styles.fieldLabel}>System Action</Text>
          <TouchableOpacity
            style={styles.selectField}
            onPress={() => setActionPickerVisible(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.selectFieldText}>{selectedActionLabel}</Text>
            <Icon name="chevron-down" size={16} color={C.textLight} />
          </TouchableOpacity>

          {/* Quick Action Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterContainer}
          >
            {ACTION_OPTIONS.map((opt) => {
              const selected = action === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key || 'ALL'}
                  style={[styles.filterPill, selected && styles.activeFilterPill]}
                  onPress={() => {
                    setAction(opt.key);
                    setPage(1);
                  }}
                >
                  <Text style={[styles.filterText, selected && styles.activeFilterText]}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.dateRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Start Date</Text>
              <TextInput
                style={styles.dateInput}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={C.textLight}
                value={startDate}
                onChangeText={setStartDate}
                autoCapitalize="none"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>End Date</Text>
              <TextInput
                style={styles.dateInput}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={C.textLight}
                value={endDate}
                onChangeText={setEndDate}
                autoCapitalize="none"
              />
            </View>
          </View>

          <View style={styles.filterBtnRow}>
            <TouchableOpacity style={styles.filterSubmitBtn} onPress={handleFilterSubmit} activeOpacity={0.85}>
              <Icon name="search" size={15} color="#fff" />
              <Text style={styles.filterSubmitText}>Filter</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.resetBtn} onPress={handleResetFilters} activeOpacity={0.85}>
              <Text style={styles.resetBtnText}>Reset</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Inline Error Banner */}
        {err ? (
          <View style={styles.errorBanner}>
            <Icon name="alert-circle" size={18} color={C.error} />
            <Text style={styles.errorBannerText}>{err}</Text>
            <TouchableOpacity onPress={() => fetchLogs()} style={styles.errorRetryBtn}>
              <Text style={styles.errorRetryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Logs List */}
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={BRAND_BLUE} />
            <Text style={styles.loadingText}>Loading audit logs...</Text>
          </View>
        ) : logs.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Icon name="shield" size={44} color={C.textLight} />
            <Text style={styles.emptyTitle}>No Audit Logs Found</Text>
            <Text style={styles.emptyDesc}>No audit logs recorded matching criteria.</Text>
          </View>
        ) : (
          <>
            {logs.map((log, index) => {
              const rawAction = String(log.action || log.event || 'ACTION');
              const badge = getActionBadgeStyle(rawAction);
              const actorEmail = log.admin_email || log.user_name || log.admin_name || log.performed_by || 'System';
              const actorRole = log.admin_role || 'automated';
              const targetId = log.target_id || log.target || '—';
              const detailsStr = formatDetails(log.details);

              return (
                <Card key={log.id || index} style={styles.logCard}>
                  {/* Top Row: Action Badge & Timestamp */}
                  <View style={styles.cardHeader}>
                    <View style={[styles.actionBadge, { backgroundColor: badge.bg }]}>
                      <Icon name="activity" size={12} color={badge.text} />
                      <Text style={[styles.actionText, { color: badge.text }]}>
                        {rawAction.replace(/_/g, ' ')}
                      </Text>
                    </View>
                    <Text style={styles.timestamp}>{formatTimestamp(log.created_at)}</Text>
                  </View>

                  {/* Triggered By & Target ID */}
                  <View style={styles.metaGrid}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.metaLabel}>TRIGGERED BY</Text>
                      <Text style={styles.metaValue} numberOfLines={1}>
                        {actorEmail}
                      </Text>
                      <Text style={styles.roleText}>{actorRole}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.metaLabel}>TARGET ID</Text>
                      <Text style={styles.targetIdText} numberOfLines={1}>
                        {String(targetId)}
                      </Text>
                    </View>
                  </View>

                  {/* Detailed Parameters */}
                  {log.details !== undefined && log.details !== null && (
                    <View style={styles.detailsSection}>
                      <View style={styles.detailsHeaderRow}>
                        <Text style={styles.metaLabel}>DETAILED PARAMETERS</Text>
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                          <TouchableOpacity onPress={() => copyDetails(log.details)}>
                            <Text style={styles.detailActionLink}>Copy</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setSelectedLog(log)}>
                            <Text style={styles.detailActionLink}>Inspect</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      <Text style={styles.detailsText} numberOfLines={6}>
                        {detailsStr}
                      </Text>
                    </View>
                  )}
                </Card>
              );
            })}

            {/* Pagination controls (mirrors website AuditLogs.jsx) */}
            {(total > PAGE_LIMIT || totalPages > 1) && (
              <View style={styles.paginationCard}>
                <Text style={styles.pageSummary}>
                  Showing {logs.length} of {total} records
                </Text>
                <View style={styles.paginationRow}>
                  <TouchableOpacity
                    style={[styles.pageBtn, page === 1 && styles.pageBtnDisabled]}
                    disabled={page === 1}
                    onPress={() => setPage((p) => Math.max(p - 1, 1))}
                  >
                    <Text style={styles.pageBtnText}>Previous</Text>
                  </TouchableOpacity>
                  <Text style={styles.pageInfo}>
                    Page {page} of {totalPages}
                  </Text>
                  <TouchableOpacity
                    style={[styles.pageBtn, (logs.length < PAGE_LIMIT || page >= totalPages) && styles.pageBtnDisabled]}
                    disabled={logs.length < PAGE_LIMIT || page >= totalPages}
                    onPress={() => setPage((p) => p + 1)}
                  >
                    <Text style={styles.pageBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* System Action Picker Modal */}
      <Modal
        visible={actionPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setActionPickerVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setActionPickerVisible(false)}
        >
          <View style={styles.pickerSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Select System Action</Text>
              <TouchableOpacity onPress={() => setActionPickerVisible(false)}>
                <Icon name="x" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              {ACTION_OPTIONS.map((opt) => {
                const selected = action === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key || 'ALL'}
                    style={[styles.pickerOption, selected && { backgroundColor: C.primarySoft }]}
                    onPress={() => {
                      setAction(opt.key);
                      setPage(1);
                      setActionPickerVisible(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.pickerOptionText,
                        { color: selected ? BRAND_BLUE : C.text, fontWeight: selected ? '800' : '600' },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {selected && <Icon name="check" size={16} color={BRAND_BLUE} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Full Log Details Modal */}
      <Modal
        visible={!!selectedLog}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedLog(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setSelectedLog(null)}
        >
          <View style={styles.detailModalCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {String(selectedLog?.action || 'Audit Log').replace(/_/g, ' ')}
              </Text>
              <TouchableOpacity onPress={() => setSelectedLog(null)}>
                <Icon name="x" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 400 }}>
              <Text style={styles.modalMetaLine}>
                Timestamp: {formatTimestamp(selectedLog?.created_at)}
              </Text>
              <Text style={styles.modalMetaLine}>
                Triggered By: {selectedLog?.admin_email || 'System'} ({selectedLog?.admin_role || 'automated'})
              </Text>
              <Text style={styles.modalMetaLine}>
                Target ID: {String(selectedLog?.target_id || '—')}
              </Text>
              <Text style={[styles.metaLabel, { marginTop: 12, marginBottom: 6 }]}>DETAILED PARAMETERS</Text>
              <Text style={styles.modalJsonBox}>{formatDetails(selectedLog?.details)}</Text>
            </ScrollView>
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.resetBtn}
                onPress={() => copyDetails(selectedLog?.details)}
              >
                <Text style={styles.resetBtnText}>Copy JSON</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.filterSubmitBtn}
                onPress={() => setSelectedLog(null)}
              >
                <Text style={styles.filterSubmitText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const createThemedStyles = (_isDark: boolean, C: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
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
    headerSubtitle: {
      fontSize: 10,
      fontWeight: '800',
      color: C.textLight,
      letterSpacing: 1.4,
    },
    headerTitle: {
      fontSize: 19,
      fontWeight: '800',
      color: C.text,
    },
    refreshIconBtn: {
      padding: 8,
      borderRadius: 8,
      backgroundColor: C.bg,
      borderWidth: 1,
      borderColor: C.border,
    },
    contentList: {
      flex: 1,
    },
    contentContainer: {
      padding: spacing.md,
      paddingBottom: 48,
    },

    introCard: {
      backgroundColor: C.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 14,
    },
    introTitleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
    },
    introIconBox: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: C.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    introTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: C.text,
    },
    introDesc: {
      fontSize: 12.5,
      color: C.textMid,
      marginTop: 4,
      lineHeight: 18,
    },
    kpiRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 14,
    },
    kpiBox: {
      flex: 1,
      backgroundColor: C.bgTertiary,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      paddingVertical: 10,
      paddingHorizontal: 8,
      alignItems: 'center',
    },
    kpiLabel: {
      fontSize: 10.5,
      fontWeight: '700',
      color: C.textLight,
    },
    kpiValue: {
      fontSize: 16,
      fontWeight: '900',
      marginTop: 2,
    },

    filterCard: {
      backgroundColor: C.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 16,
    },
    fieldLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: C.textLight,
      marginBottom: 6,
      marginTop: 8,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    inputBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.bgTertiary,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      gap: 8,
    },
    textInput: {
      flex: 1,
      fontSize: 13.5,
      color: C.text,
      padding: 0,
    },
    selectField: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.bgTertiary,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    selectFieldText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: C.text,
    },
    filterContainer: {
      paddingVertical: 10,
      gap: 6,
    },
    filterPill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      backgroundColor: C.bgTertiary,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
    },
    activeFilterPill: {
      backgroundColor: BRAND_BLUE,
      borderColor: BRAND_BLUE,
    },
    filterText: {
      fontSize: 12,
      fontWeight: '700',
      color: C.textMid,
    },
    activeFilterText: {
      color: '#FFFFFF',
    },
    dateRow: {
      flexDirection: 'row',
      gap: 10,
    },
    dateInput: {
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
      color: C.text,
      backgroundColor: C.bgTertiary,
    },
    filterBtnRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 14,
    },
    filterSubmitBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: BRAND_BLUE,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    filterSubmitText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    resetBtn: {
      paddingVertical: 11,
      paddingHorizontal: 18,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bgTertiary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    resetBtnText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: C.textMid,
    },

    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 14,
      backgroundColor: C.errorSoft,
      borderWidth: 1,
      borderColor: C.error,
      borderRadius: 12,
      marginBottom: 14,
    },
    errorBannerText: {
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
      color: C.error,
    },
    errorRetryBtn: {
      backgroundColor: C.error,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
    },
    errorRetryText: {
      color: '#fff',
      fontSize: 12,
      fontWeight: '700',
    },

    centered: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 48,
    },
    loadingText: {
      marginTop: spacing.md,
      fontSize: 13,
      color: C.textMid,
    },
    emptyContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 56,
      backgroundColor: C.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 20,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: C.text,
      marginTop: spacing.md,
    },
    emptyDesc: {
      fontSize: 12.5,
      color: C.textMid,
      marginTop: 4,
      textAlign: 'center',
    },

    logCard: {
      padding: spacing.md,
      marginBottom: spacing.sm,
      borderRadius: 12,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    actionBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 6,
      gap: 5,
    },
    actionText: {
      fontSize: 10.5,
      fontWeight: '800',
      textTransform: 'uppercase',
    },
    timestamp: {
      fontSize: 11,
      color: C.textLight,
      fontWeight: '600',
    },
    metaGrid: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: C.border,
    },
    metaLabel: {
      fontSize: 10,
      fontWeight: '800',
      color: C.textLight,
      letterSpacing: 0.5,
    },
    metaValue: {
      fontSize: 13,
      fontWeight: '700',
      color: C.text,
      marginTop: 2,
    },
    roleText: {
      fontSize: 11,
      color: C.textMid,
      textTransform: 'capitalize',
      marginTop: 1,
    },
    targetIdText: {
      fontSize: 12,
      fontFamily: 'monospace',
      color: C.textMid,
      marginTop: 3,
    },
    detailsSection: {
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: C.border,
    },
    detailsHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
    },
    detailActionLink: {
      fontSize: 11.5,
      fontWeight: '700',
      color: BRAND_BLUE,
    },
    detailsText: {
      fontSize: 11.5,
      color: C.textMid,
      backgroundColor: C.bgTertiary,
      padding: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      fontFamily: 'monospace',
    },

    paginationCard: {
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 12,
      marginTop: 8,
      gap: 10,
    },
    pageSummary: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textLight,
      textAlign: 'center',
    },
    paginationRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    pageBtn: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: BRAND_BLUE,
    },
    pageBtnDisabled: {
      opacity: 0.45,
    },
    pageBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#fff',
    },
    pageInfo: {
      fontSize: 12,
      color: C.textMid,
      fontWeight: '700',
    },

    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.65)',
      justifyContent: 'center',
      padding: 20,
    },
    pickerSheet: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 16,
      maxHeight: '75%',
    },
    detailModalCard: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 18,
      maxHeight: '80%',
    },
    modalHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    modalTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: C.text,
      flex: 1,
      marginRight: 8,
    },
    pickerOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    pickerOptionText: {
      fontSize: 13.5,
    },
    modalMetaLine: {
      fontSize: 12.5,
      color: C.textMid,
      marginBottom: 4,
    },
    modalJsonBox: {
      fontSize: 11.5,
      color: C.text,
      backgroundColor: C.bgTertiary,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      fontFamily: 'monospace',
    },
    modalFooter: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
      marginTop: 14,
    },
  });
