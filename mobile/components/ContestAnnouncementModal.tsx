// Mandatory contest announcement for employees — mirrors the website's
// EmployeeDashboardRedesigned contest announcement modal:
//  • compact dark header (THE MONTHLY CHALLENGE + title) above the poster
//  • layered, uncropped poster with a tap-to-zoom full-size lightbox
//  • collapsible contest overview, contest period (IST)
//  • two mandatory confirmations → POST /contests/:id/acknowledgement
//  • 30 s launch alert while the announcement is open, with a mute toggle
//    (the website plays a Web Audio chime; the app vibrates in the same rhythm).
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
  useWindowDimensions,
} from 'react-native';
import apiClient from '../services/api';
import { resolveMediaUrl } from '../services/messenger.service';
import { useTheme } from '../contexts/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import { Icon } from './Icon';

interface PendingContest {
  id: string;
  title: string;
  short_description?: string;
  description?: string;
  image_url?: string;
  start_date?: string;
  end_date?: string;
}

const ALERT_INTERVAL_MS = 2500;
const ALERT_DURATION_MS = 30000;
// Three short pulses, like the website's C5 → E5 → G5 chime
const ALERT_PATTERN = [0, 120, 30, 120, 30, 160];

// "31/12/2026, 6:00 pm" in Indian time (website utils/contestTime.formatContestEnd)
const formatContestEnd = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });

const CONFIRMATIONS: { key: 'viewed' | 'terms'; text: string }[] = [
  { key: 'viewed', text: 'I confirm that I have read and reviewed the contest details and rules.' },
  { key: 'terms', text: 'I agree to the contest terms and confirm my willingness to participate.' },
];

export default function ContestAnnouncementModal() {
  const { colors, isDark } = useTheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const [pending, setPending] = useState<PendingContest[]>([]);
  const [checks, setChecks] = useState<Record<string, { viewed?: boolean; terms?: boolean }>>({});
  const [submitting, setSubmitting] = useState<Record<string, boolean>>({});
  const [muted, setMuted] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);

  // Fetch real, unacknowledged contest announcements
  useEffect(() => {
    let mounted = true;
    apiClient
      .get('/contests/announcements/pending')
      .then((res) => {
        if (mounted && res.data?.success) setPending(Array.isArray(res.data.data) ? res.data.data : []);
      })
      .catch((err) => console.warn('Failed to fetch contest announcements:', err?.message || err));
    return () => { mounted = false; };
  }, []);

  const contest = pending[0];

  // Reset per-contest view state when the shown contest changes
  useEffect(() => {
    setDescExpanded(false);
    setPosterFailed(false);
  }, [contest?.id]);

  // 30-second launch alert while the mandatory announcement is open
  useEffect(() => {
    if (!contest || muted) return;
    Vibration.vibrate(ALERT_PATTERN);
    const intervalId = setInterval(() => Vibration.vibrate(ALERT_PATTERN), ALERT_INTERVAL_MS);
    const stopId = setTimeout(() => {
      clearInterval(intervalId);
      Vibration.cancel();
      setMuted(true);
    }, ALERT_DURATION_MS);
    return () => {
      clearInterval(intervalId);
      clearTimeout(stopId);
      Vibration.cancel();
    };
  }, [contest?.id, muted]);

  const submit = useCallback(async (contestId: string) => {
    const c = checks[contestId];
    if (!c?.viewed || !c?.terms) return;
    setSubmitting((prev) => ({ ...prev, [contestId]: true }));
    try {
      const res = await apiClient.post(`/contests/${contestId}/acknowledgement`, {
        viewed_confirmed: true,
        terms_accepted: true,
      });
      if (res.data?.success) {
        setPending((prev) => prev.filter((p) => p.id !== contestId));
        setChecks((prev) => {
          const next = { ...prev };
          delete next[contestId];
          return next;
        });
      } else {
        Alert.alert('Contest', res.data?.message || 'Unable to save acknowledgement.');
      }
    } catch (err: any) {
      // The contest ended or was removed while the announcement was open: nothing left to confirm,
      // so do not keep the employee locked behind it.
      if ([400, 404].includes(err?.response?.status)) {
        setPending((prev) => prev.filter((p) => p.id !== contestId));
      }
      Alert.alert('Contest', err?.response?.data?.message || 'Unable to save acknowledgement. Please try again.');
    } finally {
      setSubmitting((prev) => ({ ...prev, [contestId]: false }));
    }
  }, [checks]);

  if (!contest) return null;

  const c = checks[contest.id] || {};
  const isSubmitting = !!submitting[contest.id];
  const canSubmit = !!c.viewed && !!c.terms && !isSubmitting;
  const poster = contest.image_url && !posterFailed ? resolveMediaUrl(contest.image_url) : null;
  const descText = String(contest.description || '');
  const descLong = descText.length > 220 || descText.split('\n').length > 4;
  const cardBg = isDark ? '#0F1A14' : '#FFFFFF';
  const muteText = isDark ? '#94A3B8' : '#64748B';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { /* mandatory — cannot be dismissed */ }}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: cardBg, maxHeight: screenHeight * 0.9 }]}>
          <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
            {/* Compact dark header above the poster */}
            <View style={styles.header}>
              <View style={styles.headerTopRow}>
                <View style={styles.mandatoryPill}>
                  <Text style={styles.mandatoryText}>MANDATORY CONTEST ANNOUNCEMENT</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setMuted((m) => !m)}
                  style={[styles.muteBtn, { backgroundColor: muted ? 'rgba(255,255,255,0.1)' : 'rgba(16,185,129,0.25)' }]}
                  accessibilityLabel={muted ? 'Alert muted' : 'Mute alert'}
                >
                  <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={13} color="#FFFFFF" />
                  <Text style={styles.muteText}>{muted ? 'Alert Muted' : 'Mute Alert'}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.kicker}>THE MONTHLY CHALLENGE</Text>
              <Text style={styles.title}>{contest.title}</Text>
              {!!contest.short_description && <Text style={styles.subtitle}>{contest.short_description}</Text>}
            </View>

            {/* Layered, uncropped poster */}
            {!!poster && (
              <View style={styles.posterWrap}>
                <Image source={{ uri: poster }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} resizeMode="cover" blurRadius={20} />
                <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8, 15, 28, 0.58)' }]} />
                <TouchableOpacity activeOpacity={0.85} style={styles.posterTouch} onPress={() => setZoomUrl(poster)}>
                  <Image
                    source={{ uri: poster }}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode="contain"
                    onError={() => setPosterFailed(true)}
                  />
                  <View style={styles.zoomHint}>
                    <Icon name="search" size={12} color="#F8FAFC" />
                    <Text style={styles.zoomHintText}>Tap to view full size</Text>
                  </View>
                </TouchableOpacity>
              </View>
            )}

            <View style={{ padding: 18, gap: 16 }}>
              {/* Collapsible overview */}
              {!!descText && (
                <View>
                  <Text style={[styles.sectionLabel, { color: '#16A34A' }]}>CONTEST OVERVIEW</Text>
                  <Text style={{ fontSize: 14, lineHeight: 22, color: colors.text }} numberOfLines={descLong && !descExpanded ? 5 : undefined}>
                    {descText}
                  </Text>
                  {descLong && (
                    <TouchableOpacity onPress={() => setDescExpanded((p) => !p)} style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                      <Text style={{ color: '#10B981', fontSize: 12.5, fontWeight: '800' }}>{descExpanded ? 'View Less ▲' : 'View More ▼'}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Contest period */}
              <View style={[styles.periodBox, { backgroundColor: isDark ? '#17221C' : '#F0FDF4', borderColor: isDark ? '#1F3B2A' : '#BBF7D0' }]}>
                <Text style={{ fontSize: 18 }}>📅</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionLabel, { color: muteText, marginBottom: 2 }]}>CONTEST PERIOD</Text>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                    {contest.start_date ? new Date(contest.start_date).toLocaleDateString('en-IN') : '—'}
                    {' – '}
                    {contest.end_date ? formatContestEnd(contest.end_date) : '—'}
                  </Text>
                </View>
              </View>

              {/* Participation confirmation */}
              <View>
                <Text style={{ fontSize: 16, fontWeight: '900', color: colors.text }}>Your Participation Confirmation</Text>
                <Text style={{ fontSize: 12.5, color: muteText, marginTop: 4, marginBottom: 12 }}>
                  Please review the announcement and confirm both statements to continue.
                </Text>
                {CONFIRMATIONS.map((opt) => {
                  const on = !!c[opt.key];
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      activeOpacity={0.8}
                      onPress={() => setChecks((prev) => ({ ...prev, [contest.id]: { ...prev[contest.id], [opt.key]: !on } }))}
                      style={[
                        styles.checkRow,
                        {
                          borderColor: on ? '#16A34A' : isDark ? '#334155' : '#E2E8F0',
                          backgroundColor: on ? (isDark ? '#173322' : '#F0FDF4') : (isDark ? '#17221C' : '#FFFFFF'),
                        },
                      ]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                    >
                      <View style={[styles.checkBox, { borderColor: on ? '#16A34A' : '#94A3B8', backgroundColor: on ? '#16A34A' : 'transparent' }]}>
                        {on && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
                      </View>
                      <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text, lineHeight: 19 }}>{opt.text}</Text>
                    </TouchableOpacity>
                  );
                })}

                <TouchableOpacity
                  disabled={!canSubmit}
                  onPress={() => submit(contest.id)}
                  style={[styles.submitBtn, { backgroundColor: canSubmit ? '#16A34A' : '#94A3B8' }]}
                >
                  {isSubmitting && <ActivityIndicator size="small" color="#FFFFFF" />}
                  <Text style={styles.submitText}>{isSubmitting ? 'Submitting Confirmation...' : '✓  CONFIRM & PARTICIPATE'}</Text>
                </TouchableOpacity>
                <Text style={{ textAlign: 'center', fontSize: 11.5, color: muteText, marginTop: 8 }}>
                  Both confirmations are mandatory to access your dashboard.
                </Text>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>

      {/* Full-size poster lightbox */}
      <Modal visible={!!zoomUrl} transparent animationType="fade" onRequestClose={() => setZoomUrl(null)}>
        <TouchableOpacity activeOpacity={1} style={styles.lightbox} onPress={() => setZoomUrl(null)}>
          <TouchableOpacity style={styles.lightboxClose} onPress={() => setZoomUrl(null)} accessibilityLabel="Close full size poster">
            <Icon name="close" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          {!!zoomUrl && (
            <Image source={{ uri: zoomUrl }} style={{ width: screenWidth * 0.94, height: screenHeight * 0.85, borderRadius: 14 }} resizeMode="contain" />
          )}
        </TouchableOpacity>
      </Modal>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.82)', justifyContent: 'center', padding: 14 },
  card: { borderRadius: 22, overflow: 'hidden' },
  header: { backgroundColor: '#0F172A', paddingHorizontal: 18, paddingVertical: 16 },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  mandatoryPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.16)' },
  mandatoryText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800', letterSpacing: 1.2 },
  muteBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
  },
  muteText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  kicker: { fontSize: 11, fontWeight: '800', letterSpacing: 2.5, color: '#BBF7D0', marginBottom: 4 },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', textTransform: 'uppercase', lineHeight: 27 },
  subtitle: { color: '#D1FAE5', fontSize: 13.5, lineHeight: 20, marginTop: 6 },
  posterWrap: { height: 300, backgroundColor: '#0B1220', padding: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  posterTouch: {
    width: '100%', height: '100%', borderRadius: 12, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(251, 191, 36, 0.35)',
  },
  zoomHint: {
    position: 'absolute', bottom: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.78)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
  },
  zoomHintText: { color: '#F8FAFC', fontSize: 10.5, fontWeight: '700' },
  sectionLabel: { fontSize: 11.5, fontWeight: '800', letterSpacing: 1, marginBottom: 6 },
  periodBox: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: 1 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1.5, marginBottom: 10 },
  checkBox: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, marginTop: 4 },
  submitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900', letterSpacing: 0.4 },
  lightbox: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.94)', alignItems: 'center', justifyContent: 'center' },
  lightboxClose: {
    position: 'absolute', top: 44, right: 18, zIndex: 2, width: 40, height: 40, borderRadius: 20,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: 'rgba(15, 23, 42, 0.85)',
    alignItems: 'center', justifyContent: 'center',
  },
});
