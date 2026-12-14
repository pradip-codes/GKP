import React, { useState, useEffect, useCallback } from 'react';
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
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import { Icon } from '../../../components/Icon';
import {
  fetchSupportTicketsList,
  updateTicketStatus,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import { FaqAccordion } from '../../../components/FaqAccordion';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

const STATUS_TABS = [
  { id: 'ALL', label: 'All' },
  { id: 'OPEN', label: 'Open' },
  { id: 'IN_PROGRESS', label: 'Active' },
  { id: 'RESOLVED', label: 'Resolved' },
  { id: 'CLOSED', label: 'Closed' },
];

export default function SuperAdminSupportScreen() {
  useTranslation();
  const { colors: themeC, isDark } = useTheme();
  const styles = createThemedStyles(themeC);
  const router = useRouter();

  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Resolve Modal
  const [selectedTicket, setSelectedTicket] = useState<any>(null);
  const [ticketModalVisible, setTicketModalVisible] = useState(false);
  const [newStatus, setNewStatus] = useState('RESOLVED');
  const [responseNotes, setResponseNotes] = useState('');
  const [updating, setUpdating] = useState(false);

  // Detail / Conversation Modal
  const [detailVisible, setDetailVisible] = useState(false);
  const [detailTicket, setDetailTicket] = useState<any>(null);
  const [detailReplies, setDetailReplies] = useState<any[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadTickets = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const res = await fetchSupportTicketsList({});
      const list = Array.isArray(res) ? res : res.data || res.tickets || [];
      setTickets(Array.isArray(list) ? list : []);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load support tickets');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search, pageSize]);

  const filteredTickets = tickets.filter((t: any) => {
    const st = String(t.status || 'OPEN').toUpperCase();
    const statusOk =
      statusFilter === 'ALL' ||
      st === statusFilter ||
      (statusFilter === 'RESOLVED' && st === 'CLOSED');
    if (!statusOk) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const tktId = `tkt-${String(t.id || t._id || '').substring(0, 8)}`.toLowerCase();
    const fullName = `${t.first_name || ''} ${t.last_name || ''} ${t.user_name || ''} ${t.customer_name || ''}`.toLowerCase();
    return (
      (t.subject || t.title || '').toLowerCase().includes(q) ||
      (t.message || t.description || '').toLowerCase().includes(q) ||
      fullName.includes(q) ||
      String(t.mobile || '').includes(q) ||
      String(t.partner_email || '').toLowerCase().includes(q) ||
      String(t.partner_code || '').toLowerCase().includes(q) ||
      tktId.includes(q) ||
      String(t.id || '').toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedTickets = filteredTickets.slice((safePage - 1) * pageSize, safePage * pageSize);

  const openCount = tickets.filter((t) => String(t.status || '').toLowerCase() === 'open').length;
  const activeCount = tickets.filter((t) => String(t.status || '').toLowerCase() === 'in_progress').length;
  const resolvedCount = tickets.filter((t) => ['resolved', 'closed'].includes(String(t.status || '').toLowerCase())).length;

  const handleUpdateTicket = async () => {
    if (!selectedTicket) return;
    setUpdating(true);
    try {
      const id = selectedTicket.id || selectedTicket._id;
      // Reply first: the backend sets a ticket to in_progress whenever support replies
      if (responseNotes.trim()) {
        await apiClient.post(`/support/tickets/${id}/reply`, { message: responseNotes.trim() });
      }
      await updateTicketStatus(id, newStatus.toLowerCase());
      Alert.alert(
        i18n.t('app_app_super_admin_support.alert_success', 'Success'),
        i18n.t('app_app_super_admin_support.alertmsg_ticket_updated_successfully', 'Ticket updated successfully.')
      );
      setTicketModalVisible(false);
      setSelectedTicket(null);
      loadTickets(true);
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || err.message || 'Failed to update ticket');
    } finally {
      setUpdating(false);
    }
  };

  const openDetail = (t: any) => {
    setDetailTicket(t);
    setDetailReplies(t.replies || t.messages || t.conversation || []);
    setReplyText('');
    setDetailVisible(true);
  };

  const handleQuickStatusInDetail = async (nextSt: string) => {
    if (!detailTicket) return;
    try {
      const id = detailTicket.id || detailTicket._id;
      await apiClient.patch(`/support/tickets/${id}/status`, { status: nextSt.toLowerCase() });
      setDetailTicket((prev: any) => (prev ? { ...prev, status: nextSt.toLowerCase() } : prev));
      loadTickets(true);
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to update status');
    }
  };

  const sendReply = async () => {
    if (!replyText.trim() || !detailTicket) return;
    try {
      setSendingReply(true);
      const id = detailTicket.id || detailTicket._id;
      await apiClient.post(`/support/tickets/${id}/reply`, { message: replyText.trim() });
      setDetailReplies((prev) => [
        ...prev,
        { message: replyText.trim(), sender: 'admin', sent_at: new Date().toISOString() },
      ]);
      setReplyText('');
      loadTickets(true);
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Failed to send reply');
    } finally {
      setSendingReply(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const s = (status || 'OPEN').toUpperCase();
    switch (s) {
      case 'RESOLVED':
      case 'CLOSED':
        return { bg: '#1D4ED820', text: themeC.primary };
      case 'IN_PROGRESS':
        return { bg: '#1D4ED820', text: themeC.primary };
      default:
        return { bg: '#F59E0B20', text: '#D97706' };
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Icon name="chevron-left" size={24} color={themeC.text} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle}>{i18n.t('support.support_desk', 'Support Desk')}</Text>
            <Text style={styles.headerSubtitle}>{i18n.t('support.resolve_member_applicant_inquiries', 'Resolve member & applicant inquiries')}</Text>
          </View>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => loadTickets(true)}>
            <Icon name="refresh-cw" size={16} color={themeC.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.flex1}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadTickets(true)} tintColor={themeC.primary} />}
        >
          {/* KPI Summary Grid */}
          <View style={styles.kpiGrid}>
            {[
              { label: 'Total Tickets', value: tickets.length, color: themeC.primary },
              { label: 'Open', value: openCount, color: '#F59E0B' },
              { label: 'Active', value: activeCount, color: '#8B5CF6' },
              { label: 'Resolved', value: resolvedCount, color: themeC.primary },
            ].map((k) => (
              <View key={k.label} style={[styles.kpiCard, { borderLeftColor: k.color }]}>
                <Text style={styles.kpiLabel}>{k.label}</Text>
                <Text style={[styles.kpiValue, { color: k.color }]}>{k.value}</Text>
              </View>
            ))}
          </View>

          {/* Search */}
          <View style={styles.searchWrap}>
            <Icon name="search" size={16} color={themeC.textLight} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search name, code, subject, TKT ID..."
              placeholderTextColor={themeC.textLight}
              value={search}
              onChangeText={setSearch}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Icon name="x" size={16} color={themeC.textLight} />
              </TouchableOpacity>
            )}
          </View>

          {/* Filter Tabs */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterList}>
            {STATUS_TABS.map((tab) => (
              <TouchableOpacity
                key={tab.id}
                style={[styles.filterChip, statusFilter === tab.id && styles.activeFilterChip]}
                onPress={() => setStatusFilter(tab.id)}
              >
                <Text style={[styles.filterChipText, statusFilter === tab.id && styles.activeFilterChipText]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* FAQ Accordion */}
          <View style={{ marginBottom: spacing.md }}>
            <FaqAccordion
              categories={['general', 'super-admin', 'admin']}
              title={i18n.t('support.support_knowledge_base_faq', 'Support Knowledge Base — FAQ')}
            />
          </View>

          {/* Content */}
          {loading ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={themeC.primary} />
              <Text style={styles.loadingText}>{i18n.t('support.fetching_support_tickets', 'Fetching support tickets...')}</Text>
            </View>
          ) : paginatedTickets.length === 0 ? (
            <View style={styles.emptyWrap}>
              <Icon name="check-circle" size={40} color={themeC.primary} />
              <Text style={styles.emptyTitle}>{i18n.t('support.no_support_tickets', 'No support tickets')}</Text>
              <Text style={styles.emptySub}>{i18n.t('support.all_inquiries_are_up_to_date', 'All inquiries are up to date.')}</Text>
            </View>
          ) : (
            <>
              {paginatedTickets.map((item, idx) => {
                const badge = getStatusBadge(item.status);
                const senderName =
                  `${item.first_name || ''} ${item.last_name || ''}`.trim() ||
                  item.user_name ||
                  item.customer_name ||
                  'User';
                return (
                  <View key={String(item.id || item._id || idx)} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Text style={styles.ticketId}>
                        TKT-{String(item.id || item._id || '').substring(0, 8).toUpperCase()}
                        {item.partner_code ? ` · ${item.partner_code}` : ''}
                      </Text>
                      <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.statusText, { color: badge.text }]}>
                          {(item.status || 'OPEN').toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.ticketSubject}>{item.subject || item.title || 'Support Query'}</Text>
                    {!!item.category && <Text style={styles.ticketCategory}>{item.category}</Text>}
                    <Text style={styles.ticketMessage} numberOfLines={2}>
                      {item.message || item.description || ''}
                    </Text>

                    <View style={styles.metaRow}>
                      <View style={styles.metaItem}>
                        <Icon name="user" size={12} color={themeC.textMid} />
                        <Text style={styles.metaText}>{senderName}</Text>
                      </View>
                      <View style={styles.metaItem}>
                        <Icon name="clock" size={12} color={themeC.textMid} />
                        <Text style={styles.metaText}>
                          {item.created_at ? new Date(item.created_at).toLocaleDateString('en-IN') : 'Recent'}
                        </Text>
                      </View>
                    </View>

                    {(item.mobile || item.partner_email) && (
                      <Text style={styles.metaText}>{[item.mobile, item.partner_email].filter(Boolean).join(' • ')}</Text>
                    )}
                    <View style={styles.cardFooter}>
                      <TouchableOpacity style={styles.replyBtn} onPress={() => openDetail(item)}>
                        <Icon name="message-square" size={14} color={themeC.primary} />
                        <Text style={styles.replyBtnText}>View / Reply</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.replyBtn, { backgroundColor: '#1D4ED818', borderColor: '#1D4ED840' }]}
                        onPress={() => {
                          setSelectedTicket(item);
                          setNewStatus(String(item.status || 'OPEN').toUpperCase() === 'OPEN' ? 'RESOLVED' : String(item.status).toUpperCase());
                          setResponseNotes('');
                          setTicketModalVisible(true);
                        }}
                      >
                        <Icon name="check" size={14} color={themeC.primary} />
                        <Text style={[styles.replyBtnText, { color: themeC.primary }]}>Resolve</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {/* Pagination */}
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
                      Page {safePage} of {totalPages} ({filteredTickets.length})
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
            </>
          )}
        </ScrollView>

        {/* Ticket Detail / Conversation Modal */}
        <Modal visible={detailVisible} transparent animationType="slide" onRequestClose={() => setDetailVisible(false)}>
          <View style={styles.detailOverlay}>
            <View style={styles.detailCard}>
              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>{detailTicket?.subject || detailTicket?.title}</Text>
                  <Text style={styles.detailMeta}>
                    TKT-{String(detailTicket?.id || '').substring(0, 8).toUpperCase()} • {detailTicket?.category || 'General'} • {(detailTicket?.status || 'OPEN').toUpperCase()}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setDetailVisible(false)}>
                  <Icon name="x" size={22} color={themeC.textMid} />
                </TouchableOpacity>
              </View>

              {/* Quick Status Switch (Website Parity) */}
              <View style={styles.chipRow}>
                {['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((st) => {
                  const active = String(detailTicket?.status || '').toUpperCase() === st;
                  return (
                    <TouchableOpacity
                      key={st}
                      style={[styles.chip, active && styles.activeChip]}
                      onPress={() => handleQuickStatusInDetail(st)}
                    >
                      <Text style={[styles.chipText, active && styles.activeChipText]}>
                        {st === 'IN_PROGRESS' ? 'ACTIVE' : st}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.queryPreview}>
                <Text style={styles.bold}>From: </Text>
                {`${detailTicket?.first_name || ''} ${detailTicket?.last_name || ''}`.trim() || detailTicket?.user_name || detailTicket?.customer_name || 'User'}
              </Text>
              {!!detailTicket?.mobile && (
                <Text style={[styles.queryPreview, { color: themeC.primary }]} onPress={() => Linking.openURL(`tel:${detailTicket.mobile}`)}>
                  Call {detailTicket.mobile}
                </Text>
              )}
              {!!detailTicket?.partner_email && (
                <Text style={[styles.queryPreview, { color: themeC.primary }]} onPress={() => Linking.openURL(`mailto:${detailTicket.partner_email}`)}>
                  Email {detailTicket.partner_email}
                </Text>
              )}
              {!!detailTicket && !detailTicket.partner_id && (
                <Text style={styles.detailEmpty}>This person cannot see replies written here. Please call or email them.</Text>
              )}
              <Text style={styles.detailMessage}>{detailTicket?.message || detailTicket?.description}</Text>

              <ScrollView style={{ maxHeight: 220, marginVertical: 10 }}>
                {detailReplies.length === 0 ? (
                  <Text style={styles.detailEmpty}>No replies yet</Text>
                ) : (
                  detailReplies.map((r: any, i: number) => {
                    const isAdminReply = r.sender === 'admin' || r.is_admin || r.sender_role === 'SUPER_ADMIN';
                    return (
                      <View
                        key={r.id || i}
                        style={[
                          styles.replyBubble,
                          isAdminReply ? styles.replyBubbleRight : styles.replyBubbleLeft,
                        ]}
                      >
                        <Text style={[styles.replyBubbleText, isAdminReply && { color: '#FFFFFF' }]}>
                          {r.message || r.text || r.content}
                        </Text>
                        <Text style={[styles.replyBubbleTime, isAdminReply && { color: 'rgba(255,255,255,0.75)' }]}>
                          {r.sent_at ? new Date(r.sent_at).toLocaleString('en-IN') : ''}
                        </Text>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              {detailTicket?.status !== 'closed' && detailTicket?.status !== 'resolved' && (
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    style={[styles.input, { flex: 1, height: 44, marginBottom: 0 }]}
                    placeholder="Type your reply as Support Team..."
                    placeholderTextColor={themeC.textLight}
                    value={replyText}
                    onChangeText={setReplyText}
                  />
                  <TouchableOpacity
                    style={[styles.saveBtn, { minWidth: 50, height: 44, justifyContent: 'center' }]}
                    onPress={sendReply}
                    disabled={sendingReply || !replyText.trim()}
                  >
                    {sendingReply ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="send" size={16} color="#fff" />}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </Modal>

        {/* Resolve / Reply Modal */}
        <Modal visible={ticketModalVisible} transparent animationType="fade" onRequestClose={() => setTicketModalVisible(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{i18n.t('support.resolve_ticket', 'Resolve Ticket')}</Text>
                <TouchableOpacity onPress={() => setTicketModalVisible(false)}>
                  <Icon name="x" size={20} color={themeC.textMid} />
                </TouchableOpacity>
              </View>

              <Text style={styles.queryPreview}>
                <Text style={styles.bold}>{i18n.t('support.subject', 'Subject:')} </Text>
                {selectedTicket?.subject || selectedTicket?.title}
              </Text>

              <Text style={styles.label}>{i18n.t('support.set_status', 'Set Status:')}</Text>
              <View style={styles.chipRow}>
                {['IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((st) => (
                  <TouchableOpacity
                    key={st}
                    style={[styles.chip, newStatus === st && styles.activeChip]}
                    onPress={() => setNewStatus(st)}
                  >
                    <Text style={[styles.chipText, newStatus === st && styles.activeChipText]}>{st}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>{i18n.t('support.resolution_remarks_response_note', 'Resolution Remarks / Response Note:')}</Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('support.explain_actions_taken_to_resolve_user_request', 'Explain actions taken to resolve user request...')}
                placeholderTextColor={themeC.textLight}
                multiline
                numberOfLines={3}
                value={responseNotes}
                onChangeText={setResponseNotes}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setTicketModalVisible(false)}>
                  <Text style={styles.cancelBtnText}>{i18n.t('support.cancel', 'Cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveBtn} onPress={handleUpdateTicket} disabled={updating}>
                  {updating ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.saveBtnText}>{i18n.t('support.save', 'Save')}</Text>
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
    scrollContent: { padding: spacing.md, paddingBottom: 48 },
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
    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
    kpiCard: {
      flexGrow: 1,
      flexBasis: '47%',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderLeftWidth: 4,
      borderRadius: 8,
      padding: 12,
    },
    kpiLabel: { fontSize: 10.5, fontWeight: '700', color: C.textLight, textTransform: 'uppercase' },
    kpiValue: { fontSize: 20, fontWeight: '900', marginTop: 4 },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    searchInput: { flex: 1, padding: 0, fontSize: 13.5, color: C.text },
    filterList: { gap: 8, paddingBottom: 12 },
    filterChip: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    activeFilterChip: { backgroundColor: C.primary, borderColor: C.primary },
    filterChipText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    activeFilterChipText: { color: '#fff' },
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
      marginBottom: 6,
      gap: 8,
    },
    ticketId: { fontSize: 11.5, fontWeight: '800', color: C.primary },
    statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    statusText: { fontSize: 10.5, fontWeight: '800' },
    ticketSubject: { fontSize: 15, fontWeight: '800', color: C.text, marginBottom: 3 },
    ticketCategory: {
      fontSize: 10.5,
      fontWeight: '800',
      color: C.primary,
      textTransform: 'uppercase',
      marginBottom: 4,
    },
    ticketMessage: { fontSize: 13, color: C.textMid, lineHeight: 18, marginBottom: spacing.sm },
    metaRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      borderTopWidth: 1,
      borderTopColor: C.border,
      paddingTop: 8,
      marginBottom: 10,
    },
    metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    metaText: { fontSize: 11.5, color: C.textMid },
    cardFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
    replyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 7,
      paddingHorizontal: 12,
      backgroundColor: '#1D4ED815',
      borderWidth: 1,
      borderColor: '#1D4ED840',
      borderRadius: 8,
      gap: 5,
    },
    replyBtnText: { fontSize: 12, fontWeight: '700', color: C.primary },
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
    paginationBox: {
      marginTop: 4,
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
      marginBottom: spacing.sm,
    },
    modalTitle: { fontSize: 17, fontWeight: '800', color: C.text },
    queryPreview: { fontSize: 13, color: C.textMid, marginBottom: spacing.sm },
    bold: { fontWeight: '800', color: C.text },
    label: { fontSize: 12, fontWeight: '700', color: C.textMid, marginBottom: 6, marginTop: 6 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: spacing.sm },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
    },
    activeChip: { backgroundColor: C.primary, borderColor: C.primary },
    chipText: { fontSize: 11, fontWeight: '700', color: C.textMid },
    activeChipText: { color: '#fff' },
    input: {
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
      borderRadius: 8,
      padding: spacing.sm,
      fontSize: 13.5,
      color: C.text,
      height: 76,
      textAlignVertical: 'top',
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
      minWidth: 80,
      alignItems: 'center',
    },
    saveBtnText: { fontSize: 13.5, fontWeight: '700', color: '#fff' },
    detailOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end',
    },
    detailCard: {
      backgroundColor: C.card,
      borderTopLeftRadius: 14,
      borderTopRightRadius: 14,
      borderTopWidth: 1,
      borderColor: C.border,
      padding: spacing.md,
      paddingBottom: 24,
      maxHeight: '88%',
    },
    detailMeta: { fontSize: 11.5, color: C.textLight, marginTop: 2 },
    detailMessage: { fontSize: 13, color: C.textMid, marginTop: 4, lineHeight: 18 },
    detailEmpty: { fontSize: 12, color: C.textLight, textAlign: 'center', paddingVertical: 16 },
    replyBubble: { borderRadius: 8, padding: 10, marginBottom: 8, maxWidth: '85%' },
    replyBubbleLeft: {
      alignSelf: 'flex-start',
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
    },
    replyBubbleRight: { alignSelf: 'flex-end', backgroundColor: C.primary },
    replyBubbleText: { fontSize: 13, color: C.text },
    replyBubbleTime: { fontSize: 10, color: C.textLight, marginTop: 4, textAlign: 'right' },
  });
};
