import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, ActivityIndicator, KeyboardAvoidingView, Modal, RefreshControl, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { getTickets, createTicket, getTicketDetail, addReply, SupportTicket } from '../../services/support.service';
import { FaqAccordion } from '../../components/FaqAccordion';
import { apiError, Field, KitButton, Sheet } from '../../components/ScreenKit';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n';

// Role-specific FAQ categories shown on the Support screen
const ROLE_FAQ_CATEGORIES: Record<string, string[]> = {
  EMPLOYEE: ['general', 'employee'],
  PARTNER: ['general', 'partner', 'credit-cards', 'loans', 'insurance'],
  TEAM_MEMBER: ['general', 'partner', 'credit-cards', 'loans', 'insurance'],
  ADMIN: ['general', 'admin', 'employee', 'partner'],
  HR: ['general', 'hr', 'employee'],
  SUPER_ADMIN: ['general', 'super-admin', 'admin'],
};

// Operator designations that get the Operator Panel FAQ instead of full Admin FAQ
const OPERATOR_DESIGNATIONS = [
  'KYC', 'PAN', 'QD', 'QUER', 'REMARK', 'FINAL', 'CURABLE', 'CUREABLE',
  'SALES EXECUTIVE', 'TELECALLER', 'ADMINISTRATIVE',
];

const statusLabel = (status: string) => {
  const s = String(status || 'open').toLowerCase().replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const dateTime = (v: string) => new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** One ticket: the full request, the answers and, until it is closed, a reply box. */
function TicketSheet({ ticket: listed, isAdmin, onClose, onChanged }: {
  ticket: SupportTicket; isAdmin: boolean; onClose: () => void; onChanged: () => void;
}) {
  const { colors } = useTheme();
  const [ticket, setTicket] = useState(listed);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const refresh = React.useCallback(async () => {
    const latest = await getTicketDetail(listed.id).catch(() => null); // the list already holds a copy to show
    if (latest) setTicket(latest);
  }, [listed.id]);
  useEffect(() => { refresh(); }, [refresh]);

  const send = async () => {
    if (sending) return;
    if (!message.trim()) return setError('Please write a message.');
    setSending(true);
    setError('');
    try {
      await addReply(ticket.id, message.trim());
      setMessage('');
      await refresh();
      onChanged();
    } catch (e) {
      setError(apiError(e, 'Could not send the reply. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  const replies = Array.isArray(ticket.replies) ? ticket.replies : [];
  const closed = String(ticket.status).toLowerCase() === 'closed';
  const showReply = !closed;
  return (
    <Sheet visible title="Support ticket" onClose={onClose} footer={showReply ? <KitButton title="Send reply" onPress={send} busy={sending} large flex /> : undefined}>
      <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{ticket.subject}</Text>
      <Text style={{ fontSize: 12.5, color: colors.textMid, marginTop: 4 }}>
        {[ticket.ticket_number, statusLabel(ticket.status), `${statusLabel(ticket.priority)} priority`, dateTime(ticket.created_at)].filter(Boolean).join(' • ')}
      </Text>
      <Text selectable style={{ fontSize: 14, lineHeight: 21, color: colors.text, marginTop: 14, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>{ticket.description}</Text>

      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 18, marginBottom: 8 }}>Replies</Text>
      {replies.length === 0 && <Text style={{ fontSize: 13, color: colors.textMid, marginBottom: 12 }}>No replies yet.</Text>}
      {replies.map((r, i) => {
        const fromSupport = r.sender === 'admin';
        return (
          <View key={`${r.sent_at}-${i}`} style={{ padding: 12, borderRadius: 12, marginBottom: 10, backgroundColor: fromSupport ? colors.primarySoft : colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: fromSupport ? colors.primary : colors.textMid }}>{fromSupport ? 'Support team' : isAdmin ? ticket.first_name || 'Sender' : 'You'}</Text>
            <Text selectable style={{ fontSize: 13.5, lineHeight: 20, color: colors.text, marginTop: 3 }}>{r.message}</Text>
            {!!r.sent_at && <Text style={{ fontSize: 11, color: colors.textMid, marginTop: 5 }}>{dateTime(r.sent_at)}</Text>}
          </View>
        );
      })}
      {showReply && <Field label="Your reply" value={message} onChange={(v) => { setMessage(v); setError(''); }} placeholder="Write a message" multiline maxLength={2000} caps="sentences" error={error} />}
    </Sheet>
  );
}

export default function SupportScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { userRole, userDesignation } = useAuth() as any;
  const { t } = useTranslation();
  const role = (userRole || '').toUpperCase();
  const desig = (userDesignation || '').toUpperCase();
  const isOperator = role === 'ADMIN' && OPERATOR_DESIGNATIONS.some((d) => desig.includes(d));
  const faqCategories = isOperator
    ? ['general', 'operator']
    : ROLE_FAQ_CATEGORIES[role] || ['general', 'credit-cards', 'loans', 'insurance'];
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openTicket, setOpenTicket] = useState<SupportTicket | null>(null);
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';

  // New Ticket Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [creating, setCreating] = useState(false);

  const fetchSupportTickets = async () => {
    try {
      const data = await getTickets();
      setTickets(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchSupportTickets();
  }, []);

  const handleCreateTicket = async () => {
    if (!subject.trim() || !description.trim() || creating) return;
    setCreating(true);
    try {
      const newTicket = await createTicket({
        subject: subject.trim(),
        description: description.trim(),
        priority: priority.toLowerCase(),
        category: 'Other',
      });
      if (newTicket) {
        setTickets(prev => [newTicket, ...prev]);
      }
      setSubject('');
      setDescription('');
      setModalVisible(false);
      fetchSupportTickets();
      Alert.alert('Ticket submitted', 'Our support team has received your request.');
    } catch (e: any) {
      Alert.alert('Could not submit', e?.response?.data?.message || 'Please check your connection and try again.');
    } finally {
      setCreating(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchSupportTickets();
  };

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>{t('support.title')}</Text>
            <Text style={styles.subtitle}>{t('support.subtitle')}</Text>
          </View>
          <TouchableOpacity style={styles.createBtn} onPress={() => setModalVisible(true)}>
            <Text style={styles.createBtnText}>+ {t('support.newTicket')}</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.loaderContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <FlatList
            data={tickets}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            ListFooterComponent={
              <View style={{ marginTop: spacing.md }}>
                <FaqAccordion categories={faqCategories} title={i18n.t('support.help_faq','Help & FAQ')} />
              </View>
            }
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyTitle}>{t('support.noTickets')}</Text>
                <Text style={styles.emptyText}>{t('support.subtitle')}</Text>
              </View>
            }
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.ticketCard} activeOpacity={0.8} onPress={() => setOpenTicket(item)} accessibilityRole="button" accessibilityLabel={`Open ticket ${item.subject}`}>
                <View style={styles.ticketHeader}>
                  <Text style={styles.ticketSubject}>{item.subject}</Text>
                  <View style={[
                    styles.statusPill,
                    ['RESOLVED', 'CLOSED'].includes(String(item.status).toUpperCase()) ? styles.statusResolved : styles.statusOpen
                  ]}>
                    <Text style={styles.statusText}>{statusLabel(item.status)}</Text>
                  </View>
                </View>
                <Text style={styles.ticketDesc} numberOfLines={2}>{item.description}</Text>
                <View style={styles.ticketFooter}>
                  <Text style={styles.ticketMeta}>
                    Priority: <Text style={{ fontWeight: 'bold' }}>{item.priority}</Text>
                  </Text>
                  <Text style={styles.ticketMeta}>
                    {new Date(item.created_at).toLocaleDateString('en-IN')}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          />
        )}

        {openTicket && (
          <TicketSheet key={openTicket.id} ticket={openTicket} isAdmin={isAdmin} onClose={() => setOpenTicket(null)} onChanged={fetchSupportTickets} />
        )}

        {/* Create Ticket Modal */}
        <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
          <KeyboardAvoidingView behavior="padding" style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('support.newTicket')}</Text>
                <TouchableOpacity onPress={() => setModalVisible(false)}>
                  <Text style={styles.modalClose}>✕</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>{t('support.subject')}</Text>
              <TextInput
                style={styles.textInput}
                placeholder={i18n.t('support.brief_summary_of_your_issue','Brief summary of your issue...')}
                placeholderTextColor={colors.textLight}
                value={subject}
                onChangeText={setSubject}
              />

              <Text style={styles.inputLabel}>{t('support.priority')}</Text>
              <View style={styles.priorityGroup}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[styles.priorityChip, priority === p && styles.priorityActive]}
                    onPress={() => setPriority(p)}
                  >
                    <Text style={[styles.priorityChipText, priority === p && styles.priorityActiveText]}>{t(`support.${p.toLowerCase()}`)}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>{t('support.description')}</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                placeholder={i18n.t('support.describe_your_issue_or_request','Describe your issue or request...')}
                placeholderTextColor={colors.textLight}
                value={description}
                onChangeText={setDescription}
                multiline
                numberOfLines={4}
              />

              <TouchableOpacity
                style={[styles.submitBtn, (!subject.trim() || !description.trim() || creating) && styles.submitDisabled]}
                onPress={handleCreateTicket}
                disabled={!subject.trim() || !description.trim() || creating}
              >
                {creating ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>{t('support.submitTicket')}</Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.bg
  },
  container: {
    flex: 1,
    backgroundColor: colors.bg
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  title: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  subtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 2
  },
  createBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 20
  },
  createBtnText: {
    color: '#fff',
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold
  },
  loaderContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  list: {
    padding: spacing.md
  },
  ticketCard: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border
  },
  ticketHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6
  },
  ticketSubject: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
    flex: 1,
    marginRight: 8
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10
  },
  statusOpen: {
    backgroundColor: 'rgba(59,130,246,0.15)'
  },
  statusResolved: {
    backgroundColor: 'rgba(16,185,129,0.15)'
  },
  statusText: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: colors.primary
  },
  ticketDesc: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: spacing.sm
  },
  ticketFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 6
  },
  ticketMeta: {
    fontSize: 11,
    color: colors.textLight
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl
  },
  emptyTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  emptyText: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 4
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end'
  },
  modalContent: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: spacing.lg
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md
  },
  modalTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  modalClose: {
    fontSize: 18,
    color: colors.textLight,
    fontWeight: typography.weights.bold
  },
  inputLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 4,
    marginTop: 8
  },
  textInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: spacing.sm,
    fontSize: typography.sizes.sm,
    color: colors.text
  },
  textArea: {
    height: 90,
    textAlignVertical: 'top'
  },
  priorityGroup: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8
  },
  priorityChip: {
    flex: 1,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    alignItems: 'center',
    backgroundColor: colors.bg
  },
  priorityActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  priorityChipText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: colors.text
  },
  priorityActiveText: {
    color: '#fff'
  },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    padding: spacing.md,
    alignItems: 'center',
    marginTop: spacing.lg
  },
  submitDisabled: {
    opacity: 0.5
  },
  submitBtnText: {
    color: '#fff',
    fontWeight: typography.weights.bold,
    fontSize: typography.sizes.sm
  }
});
