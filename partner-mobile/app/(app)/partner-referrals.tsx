import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Clipboard, Image, Linking, RefreshControl, Share } from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import apiClient from '../../services/api';
import { shareInvite } from '../../utils/shareInvite';
import { Field, KitButton, ListState, Pills, ScreenHeader, apiError } from '../../components/ScreenKit';

interface ReferralInfo {
  referral_code: string;
  referral_link: string;
  total_invites: number;
  total_registered: number;
  invites?: any[];
}

type StatusFilter = 'all' | 'registered' | 'pending';
type IconName = keyof typeof Ionicons.glyphMap;

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'share-social', title: 'Invite', text: 'Share your link' },
  { icon: 'person-add', title: 'They join', text: 'They register as a partner' },
  { icon: 'wallet', title: 'You earn', text: 'On their approved applications' },
];
const SEARCH_FROM = 6; // a short list needs no search box
const WHATSAPP = '#128C4A';

export default function PartnerReferralsScreen() {
  const { isDark, colors } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user } = useAuth();
  const isTeamMember = (user?.role || '').toUpperCase() === 'TEAM_MEMBER';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [info, setInfo] = useState<ReferralInfo | null>(null);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ ok: boolean; message: string; whatsapp?: string } | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');

  const load = async () => {
    try {
      const res = await apiClient.get('/team/refers');
      if (res.data?.success) setInfo(res.data.data);
      setLoadError('');
    } catch (err) {
      setLoadError(apiError(err, 'Could not load your referral details.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };
  useEffect(() => { load(); }, []);

  const link = info?.referral_link || '';
  const code = info?.referral_code || '';
  const message = `Hello! Join GharKaPaisa partner network and earn guaranteed commissions on every approved credit card & loan application. Register now using my link: ${link}`;

  const copy = (what: 'code' | 'link') => {
    const value = what === 'code' ? code : link;
    if (!value) return;
    Clipboard.setString(value);
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
  };

  const sendInvite = async () => {
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setSent({ ok: false, message: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    setSending(true);
    setSent(null);
    try {
      const res = await apiClient.post('/team/invite', { name: name.trim(), mobile, email: '' });
      if (!res.data?.success) throw new Error(res.data?.message);
      setSent({ ok: true, message: 'Invitation sent.', whatsapp: res.data.data?.whatsapp_link });
      setName('');
      setMobile('');
      load();
    } catch (err) {
      setSent({ ok: false, message: apiError(err, 'Could not send the invitation.') });
    } finally {
      setSending(false);
    }
  };

  const invites = Array.isArray(info?.invites) ? info.invites : [];
  const joinedInList = invites.filter((i) => i.registered_at).length;
  const invited = info?.total_invites || invites.length;
  const joined = info?.total_registered || joinedInList;
  const shown = invites.filter((inv) => {
    if (filter !== 'all' && (filter === 'registered') !== !!inv.registered_at) return false;
    const text = [inv.recipient_name || inv.invitee_name, inv.recipient_mobile || inv.invitee_mobile, inv.recipient_email || inv.invitee_email].join(' ');
    return text.toLowerCase().includes(search.trim().toLowerCase());
  });

  // Same QR provider the website uses
  const qrUrl = link ? `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(link)}` : '';

  const shareOptions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: copied === 'link' ? 'checkmark' : 'copy-outline', label: copied === 'link' ? 'Copied' : 'Copy Link', onPress: () => copy('link') },
    { icon: 'qr-code-outline', label: 'QR Code', onPress: () => setShowQr(true) },
    { icon: 'share-social-outline', label: 'More', onPress: () => { Share.share({ message }).catch(() => copy('link')); } },
  ];

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Refer & Earn" />
      {loading || (loadError && !info) ? (
        <ListState loading={loading} error={loadError} onRetry={() => { setLoading(true); load(); }} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={[colors.primary]} tintColor={colors.primary} />}
        >
          {/* Code and sharing */}
          <View style={styles.hero}>
            <View style={styles.heroCircle} />
            <View style={styles.heroTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroTitle}>Invite friends,{'\n'}earn together</Text>
              </View>
              <View style={styles.heroIcon}><Ionicons name="gift" size={30} color="#FFFFFF" /></View>
            </View>
            <TouchableOpacity style={styles.codeBox} onPress={() => copy('code')} disabled={!code} accessibilityRole="button" accessibilityLabel="Copy referral code">
              <View style={{ flex: 1 }}>
                <Text style={styles.codeLabel}>Your referral code</Text>
                <Text style={styles.code} numberOfLines={1} adjustsFontSizeToFit>{code || '—'}</Text>
              </View>
              <Ionicons name={copied === 'code' ? 'checkmark-circle' : 'copy-outline'} size={20} color="#FFFFFF" />
              <Text style={styles.copyText}>{copied === 'code' ? 'Copied' : 'Copy'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.whatsapp, !link && { opacity: 0.5 }]}
              onPress={() => { shareInvite(message).catch(() => {}); }}
              disabled={!link}
              accessibilityRole="button"
            >
              <Ionicons name="logo-whatsapp" size={20} color={WHATSAPP} />
              <Text style={styles.whatsappText}>Invite on WhatsApp</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.shareRow}>
            {shareOptions.map((o) => (
              <TouchableOpacity key={o.icon} style={[styles.shareBtn, !link && { opacity: 0.5 }]} onPress={o.onPress} disabled={!link} accessibilityRole="button">
                <Ionicons name={o.icon} size={20} color={colors.primary} />
                <Text style={styles.shareText}>{o.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* How it works */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>How it works</Text>
            <View style={styles.steps}>
              {STEPS.map((s) => (
                <View key={s.title} style={styles.step}>
                  <View style={styles.stepIcon}><Ionicons name={s.icon} size={20} color={colors.primary} /></View>
                  <Text style={styles.stepTitle}>{s.title}</Text>
                  <Text style={styles.stepText}>{s.text}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Invite one person — partners only, as on the website */}
          {!isTeamMember && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Send an invite</Text>
              <Field label="Mobile Number *" value={mobile} onChange={(v) => { setMobile(v.replace(/\D/g, '')); setSent(null); }} keyboard="phone-pad" maxLength={10} icon="phone" />
              <Field label="Name (optional)" value={name} onChange={setName} caps="words" icon="user" />
              {sent && (
                <View style={[styles.result, { backgroundColor: sent.ok ? colors.successSoft : colors.errorSoft }]}>
                  <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: sent.ok ? (isDark ? colors.success : '#15803D') : colors.error }}>{sent.message}</Text>
                  {!!sent.whatsapp && (
                    <TouchableOpacity onPress={() => { Linking.openURL(sent.whatsapp!).catch(() => Alert.alert('WhatsApp', 'Could not open WhatsApp.')); }} accessibilityRole="button">
                      <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>Send on WhatsApp</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              <KitButton title="Send Invite" onPress={sendInvite} busy={sending} disabled={!mobile} large />
            </View>
          )}

          {/* People invited */}
          <View style={styles.card}>
            <View style={styles.listHead}>
              <Text style={[styles.cardTitle, { flex: 1, marginBottom: 0 }]}>Your invites</Text>
              <Text style={styles.count}><Text style={styles.countStrong}>{invited}</Text> invited  ·  <Text style={styles.countStrong}>{joined}</Text> joined</Text>
            </View>
            {invites.length > 0 && (
              <Pills<StatusFilter>
                options={[
                  { value: 'all', label: `All (${invites.length})` },
                  { value: 'registered', label: `Joined (${joinedInList})` },
                  { value: 'pending', label: `Pending (${invites.length - joinedInList})` },
                ]}
                selected={filter}
                onPress={setFilter}
              />
            )}
            {invites.length >= SEARCH_FROM && <Field label="Search by name or mobile" value={search} onChange={setSearch} icon="search" />}
            {shown.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="people-outline" size={32} color={colors.textLight} />
                <Text style={styles.emptyText}>{invites.length ? 'No invites match.' : 'No invites yet. Share your link to start.'}</Text>
              </View>
            ) : (
              shown.map((inv, i) => {
                const contact = inv.recipient_mobile || inv.invitee_mobile || inv.recipient_email || inv.invitee_email;
                const who = inv.recipient_name || inv.invitee_name || contact || 'Invitee';
                const isJoined = !!inv.registered_at;
                const tint = isJoined ? (isDark ? colors.success : '#15803D') : (isDark ? colors.warning : '#B45309');
                const meta = [who === contact ? '' : contact, inv.sent_at && new Date(inv.sent_at).toLocaleDateString('en-IN')];
                return (
                  <View key={inv.id || i} style={[styles.invite, i === 0 && { borderTopWidth: 0 }]}>
                    <View style={styles.avatar}><Text style={styles.avatarText}>{String(who).charAt(0).toUpperCase()}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inviteName} numberOfLines={1}>{who}</Text>
                      <Text style={styles.inviteMeta} numberOfLines={1}>{meta.filter(Boolean).join('  ·  ')}</Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: isJoined ? colors.successSoft : colors.warningSoft }]}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: tint }}>{isJoined ? 'Joined' : 'Pending'}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      )}

      <Modal visible={showQr} transparent animationType="fade" onRequestClose={() => setShowQr(false)}>
        <View style={styles.overlay}>
          <View style={styles.qrCard}>
            <Text style={styles.cardTitle}>Scan to join</Text>
            {!!qrUrl && <View style={styles.qrFrame}><Image source={{ uri: qrUrl }} style={{ width: 210, height: 210 }} resizeMode="contain" /></View>}
            <KitButton title="Close" onPress={() => setShowQr(false)} outline />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => {
  const heroBg = isDark ? colors.navyMid : colors.primary;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 14, paddingBottom: 24, gap: 12 },
    hero: { backgroundColor: heroBg, borderRadius: 20, padding: 18, gap: 14, overflow: 'hidden' },
    heroCircle: { position: 'absolute', width: 190, height: 190, borderRadius: 95, right: -50, top: -70, backgroundColor: 'rgba(255,255,255,0.10)' },
    heroTop: { flexDirection: 'row', alignItems: 'center' },
    heroTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: '#FFFFFF' },
    heroIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
    codeBox: {
      flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
      borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.55)', backgroundColor: 'rgba(255,255,255,0.10)',
    },
    codeLabel: { fontSize: 11.5, color: 'rgba(255,255,255,0.88)' },
    code: { fontSize: 19, fontWeight: '800', letterSpacing: 1, color: '#FFFFFF', marginTop: 1 },
    copyText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
    whatsapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 12, backgroundColor: '#FFFFFF' },
    whatsappText: { fontSize: 15, fontWeight: '800', color: WHATSAPP },
    shareRow: { flexDirection: 'row', gap: 10 },
    shareBtn: {
      flex: 1, alignItems: 'center', gap: 5, paddingVertical: 11, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
    },
    shareText: { fontSize: 12, fontWeight: '700', color: colors.text },
    card: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14 },
    cardTitle: { fontSize: 15.5, fontWeight: '800', color: colors.text, marginBottom: 12 },
    steps: { flexDirection: 'row', gap: 8 },
    step: { flex: 1, alignItems: 'center' },
    stepIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
    stepTitle: { fontSize: 13, fontWeight: '800', color: colors.text },
    stepText: { fontSize: 11.5, lineHeight: 15, color: colors.textMid, textAlign: 'center', marginTop: 2 },
    result: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 10, padding: 11, marginBottom: 12 },
    listHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    count: { fontSize: 12, color: colors.textMid },
    countStrong: { fontWeight: '800', color: colors.primary },
    empty: { alignItems: 'center', gap: 6, paddingVertical: 18 },
    emptyText: { fontSize: 13, color: colors.textMid, textAlign: 'center' },
    invite: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
    avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontSize: 15, fontWeight: '800', color: colors.primary },
    inviteName: { fontSize: 13.5, fontWeight: '700', color: colors.text },
    inviteMeta: { fontSize: 11.5, color: colors.textMid, marginTop: 1 },
    badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center', padding: 24 },
    qrCard: { backgroundColor: colors.card, borderRadius: 20, padding: 20, alignItems: 'center' },
    // White in dark mode too, so the code can be scanned
    qrFrame: { backgroundColor: '#FFFFFF', padding: 12, borderRadius: 14, marginBottom: 14 },
  });
};
