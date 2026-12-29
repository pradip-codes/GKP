import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Alert, KeyboardAvoidingView, Linking, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../contexts/ThemeContext';
import { getTickets, createTicket, SupportTicket } from '../../services/support.service';
import { FaqAccordion } from '../../components/FaqAccordion';
import { Field, KitButton, ListState, Pills, ScreenHeader, apiError } from '../../components/ScreenKit';

const FAQ_CATEGORIES = ['general', 'partner', 'credit-cards', 'loans', 'insurance'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
type Priority = (typeof PRIORITIES)[number];

// The same details as the public contact page
const CONTACTS: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; url: string }[] = [
  { icon: 'call', label: 'Call us', value: '9270319438', url: 'tel:9270319438' },
  { icon: 'mail', label: 'Email us', value: 'support@gharkapaisa.in', url: 'mailto:support@gharkapaisa.in' },
];

export default function SupportScreen() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useTranslation();

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [sending, setSending] = useState(false);

  const load = async () => {
    setTickets(await getTickets());
    setLoading(false);
    setRefreshing(false);
  };
  useEffect(() => { load(); }, []);

  const submit = async () => {
    setSending(true);
    try {
      const ticket = await createTicket({ subject: subject.trim(), description: description.trim(), priority, category: 'Other' });
      if (ticket) setTickets((prev) => [ticket, ...prev]);
      setSubject('');
      setDescription('');
      setPriority('medium');
      Alert.alert('Ticket submitted', 'Our support team has received your request.');
      load();
    } catch (err) {
      Alert.alert('Could not submit', apiError(err, 'Please check your connection and try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t('support.title')} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={[colors.primary]} tintColor={colors.primary} />}
        >
          <View style={styles.contacts}>
            {CONTACTS.map((c) => (
              <TouchableOpacity
                key={c.label}
                style={styles.contact}
                onPress={() => { Linking.openURL(c.url).catch(() => Alert.alert(c.label, c.value)); }}
                accessibilityRole="button"
                accessibilityLabel={`${c.label}: ${c.value}`}
              >
                <View style={styles.contactIcon}><Ionicons name={c.icon} size={17} color={colors.primary} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.contactLabel}>{c.label}</Text>
                  <Text style={styles.contactValue}>{c.value}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textLight} />
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Raise a Ticket</Text>
            <Field label={`${t('support.subject')} *`} value={subject} onChange={setSubject} maxLength={255} />
            <Field label={`${t('support.description')} *`} value={description} onChange={setDescription} multiline />
            <Pills<Priority>
              label={t('support.priority')}
              options={PRIORITIES.map((p) => ({ value: p, label: t(`support.${p}`) }))}
              selected={priority}
              onPress={setPriority}
            />
            <KitButton title={t('support.submitTicket')} onPress={submit} busy={sending} disabled={!subject.trim() || !description.trim()} large />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>My Tickets</Text>
            <ListState loading={loading} empty={!tickets.length} emptyText={t('support.noTickets')} />
            {tickets.map((ticket, i) => {
              const status = String(ticket.status || 'open').toLowerCase();
              const done = ['resolved', 'closed'].includes(status);
              return (
                <View key={ticket.id} style={[styles.ticket, i === 0 && { borderTopWidth: 0, paddingTop: 0 }]}>
                  <View style={styles.ticketHead}>
                    <Text style={styles.ticketSubject}>{ticket.subject}</Text>
                    <View style={[styles.badge, { backgroundColor: done ? colors.successSoft : colors.primarySoft }]}>
                      <Text style={[styles.badgeText, { color: done ? (isDark ? colors.success : '#15803D') : colors.primary }]}>{status.replace('_', ' ')}</Text>
                    </View>
                  </View>
                  <Text style={styles.ticketText} numberOfLines={2}>{ticket.description}</Text>
                  <Text style={styles.ticketDate}>
                    {[ticket.ticket_number, new Date(ticket.created_at).toLocaleDateString('en-IN')].filter(Boolean).join('  ·  ')}
                  </Text>
                </View>
              );
            })}
          </View>

          <FaqAccordion categories={FAQ_CATEGORIES} title="Help & FAQ" />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const createStyles = (colors: any) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 24, gap: 12 },
  contacts: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 4 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  contactIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  contactLabel: { fontSize: 11.5, color: colors.textMid },
  contactValue: { fontSize: 13.5, fontWeight: '700', color: colors.text, marginTop: 1 },
  card: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14 },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: colors.text, marginBottom: 12 },
  ticket: { paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.border },
  ticketHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  ticketSubject: { flex: 1, fontSize: 13.5, fontWeight: '700', color: colors.text },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99 },
  badgeText: { fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  ticketText: { fontSize: 12.5, lineHeight: 17, color: colors.textMid, marginTop: 3 },
  ticketDate: { fontSize: 11.5, color: colors.textLight, marginTop: 5 },
});
