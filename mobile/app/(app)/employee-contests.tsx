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
  Image,
  useWindowDimensions,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { spacing } from '../../theme/spacing';
import apiClient from '../../services/api';
import { resolveMediaUrl } from '../../services/messenger.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface ContestProgress {
  current_value: number;
  target_value: number;
  percentage: number;
  qualified: boolean;
  remaining: number;
}

interface Contest {
  id: string;
  title: string;
  short_description?: string;
  description?: string;
  image_url?: string;
  contest_type?: string;
  target_value: number;
  target_unit?: string;
  reward_type?: string;
  reward_value?: number | string;
  start_date: string;
  end_date: string;
  department_id?: string;
  eligible_employees?: string;
  status?: string;
  progress?: ContestProgress;
}

type TabId = 'ACTIVE' | 'UPCOMING' | 'COMPLETED';

// Website parity: category derived from dates, not just status field
const getContestCategory = (c: Contest): TabId => {
  const now = new Date();
  const start = new Date(c.start_date);
  const end = new Date(c.end_date);
  if (c.status === 'COMPLETED' || now > end) return 'COMPLETED';
  if (c.status === 'UPCOMING' || now < start) return 'UPCOMING';
  return 'ACTIVE';
};

const getDaysRemaining = (endDateStr: string) => {
  const diffMs = new Date(endDateStr).getTime() - Date.now();
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days < 0) return 'Ended';
  if (days === 0) return 'Ends Today';
  return `${days} Days Left`;
};

const rewardLabel = (c: Contest) => {
  if (c.reward_type === 'Fixed Cash Reward' || c.reward_type === 'Fixed Amount') {
    const v = parseFloat(String(c.reward_value || 0));
    return isNaN(v) ? String(c.reward_value || '') : `₹${v.toLocaleString('en-IN')}`;
  }
  return String(c.reward_value || c.reward_type || '—');
};

export default function EmployeeContestsScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [activeTab, setActiveTab] = useState<TabId>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [contests, setContests] = useState<Contest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedContest, setSelectedContest] = useState<Contest | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Collapsible description + full-size poster lightbox (website parity)
  const [descExpanded, setDescExpanded] = useState(false);
  const [zoomImage, setZoomImage] = useState<{ url: string; title?: string } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  // Empty when the contest has no poster, or it could not be loaded: the card is then shown without a picture
  const posterUri = (raw?: string) => {
    const uri = resolveMediaUrl(raw) || '';
    return failedImages[uri] ? '' : uri;
  };
  const markFailed = (uri: string) => setFailedImages((prev) => (prev[uri] ? prev : { ...prev, [uri]: true }));

  const loadContests = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true); else setLoading(true);
      setLoadError(null);
      const res = await apiClient.get('/contests');
      if (res.data?.success) {
        setContests(res.data.data || []);
      } else {
        setContests([]);
        setLoadError(res.data?.message || 'Failed to load contests.');
      }
    } catch (err: any) {
      console.warn('Contests fetch failed:', err);
      setContests([]);
      setLoadError(err?.response?.data?.message || 'Failed to load contests. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadContests();
  }, [loadContests]);

  const filteredContests = contests.filter((c) => {
    const matchesTab = getContestCategory(c) === activeTab;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      c.title?.toLowerCase().includes(q) ||
      c.short_description?.toLowerCase().includes(q) ||
      c.department_id?.toLowerCase().includes(q);
    return matchesTab && matchesSearch;
  });

  const tabConfigs: { id: TabId; label: string }[] = [
    { id: 'ACTIVE', label: 'Active' },
    { id: 'UPCOMING', label: 'Upcoming' },
    { id: 'COMPLETED', label: 'Completed' },
  ];

  const cardBg = colors.card;
  const borderCol = colors.border;

  const renderContestCard = (contest: Contest) => {
    const progress: ContestProgress = contest.progress || {
      current_value: 0,
      target_value: contest.target_value,
      percentage: 0,
      qualified: false,
      remaining: contest.target_value,
    };
    const isCompleted = activeTab === 'COMPLETED';
    const imgUri = posterUri(contest.image_url);
    const badgeBg = activeTab === 'ACTIVE' ? '#DC2626' : activeTab === 'UPCOMING' ? '#B45309' : '#047857';

    return (
      <View key={contest.id} style={[styles.contestCard, { backgroundColor: cardBg, borderColor: borderCol }]}>
        {!!imgUri && (
          <View style={styles.imgBanner}>
            <Image source={{ uri: imgUri }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} resizeMode="cover" blurRadius={18} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8, 15, 28, 0.56)' }]} />
            <Image source={{ uri: imgUri }} style={styles.posterImg} resizeMode="contain" onError={() => markFailed(imgUri)} />
          </View>
        )}

        <View style={styles.cardBody}>
          <View style={styles.titleRow}>
            <Text style={[styles.contestTitle, { color: colors.text }]}>{contest.title}</Text>
            <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
              <Text style={styles.statusBadgeText}>{activeTab === 'ACTIVE' ? getDaysRemaining(contest.end_date) : activeTab === 'UPCOMING' ? `Starts ${new Date(contest.start_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}` : 'Completed'}</Text>
            </View>
          </View>
          {!!(contest.short_description || contest.description) && (
            <Text style={[styles.contestDesc, { color: colors.textLight }]} numberOfLines={2}>
              {contest.short_description || contest.description}
            </Text>
          )}

          {/* Reward badge */}
          <View style={[styles.rewardBox, {
            backgroundColor: isDark ? 'rgba(245, 158, 11, 0.1)' : '#FEF3C7',
            borderColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A',
          }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="sparkles" size={15} color="#D97706" />
              <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#FBBF24' : '#92400E' }}>{i18n.t('employee_contests.reward_prize','Reward Prize:')} </Text>
            </View>
            <Text style={{ fontSize: 14, fontWeight: '900', color: isDark ? '#FBBF24' : '#B45309' }} numberOfLines={1}>
              {rewardLabel(contest)}
            </Text>
          </View>

          {/* Progress — hidden for completed */}
          {!isCompleted && (
            <View style={{ marginBottom: 10 }}>
              <View style={styles.progressHeader}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{i18n.t('employee_contests.your_target_progress','Your Target Progress:')} </Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primary }}>
                  {progress.current_value} / {progress.target_value} {contest.target_unit || 'Apps'}
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]}>
                <View style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(100, progress.percentage)}%`,
                    backgroundColor: progress.qualified ? '#10B981' : colors.primary,
                  },
                ]} />
              </View>
              <Text style={{
                fontSize: 11.5, fontWeight: '600', marginTop: 6,
                color: progress.qualified ? '#10B981' : colors.textLight,
              }}>
                {progress.qualified
                  ? '🎉 Target Achieved! Reward Qualified.'
                  : `${progress.remaining} more needed to reach target! (${progress.percentage}% completed)`}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.detailsBtn, { backgroundColor: colors.borderLight }]}
            onPress={() => { setDescExpanded(false); setSelectedContest(contest); }}
          >
            <Icon name="information-circle" size={15} color={colors.text} />
            <Text style={[styles.detailsBtnText, { color: colors.text }]}>{i18n.t('employee_contests.view_contest_details','View Contest Details')} </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const sel = selectedContest;
  const selProgress: ContestProgress | undefined = sel?.progress;
  const selImg = sel ? posterUri(sel.image_url) : '';
  const selDesc = sel ? String(sel.description || sel.short_description || '') : '';
  const selDescLong = selDesc.length > 220 || selDesc.split('\n').length > 4;

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadContests(true)} tintColor={colors.primary} />}
      >
        <View style={styles.titleBar}>
          <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.text }]}>{i18n.t('employee_contests.employee_contests','Employee Contests')}</Text>
          <View style={[styles.searchBox, { backgroundColor: cardBg, borderColor: borderCol }]}>
            <Icon name="search" size={15} color={colors.textLight} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder={i18n.t('employee_contests.search_contests','Search contests...')}
              placeholderTextColor={colors.textLight}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
        </View>

        {/* Status tabs */}
        <View style={[styles.tabsRow, { backgroundColor: cardBg, borderColor: borderCol }]}>
          {tabConfigs.map((tab) => {
            const isActive = activeTab === tab.id;
            const count = contests.filter((c) => getContestCategory(c) === tab.id).length;
            return (
              <TouchableOpacity
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                style={[styles.tabBtn, isActive && { backgroundColor: colors.primary }]}
                onPress={() => setActiveTab(tab.id)}
              >
                <Text style={[styles.tabBtnText, { color: isActive ? '#fff' : colors.textMid }]} numberOfLines={1}>{`${tab.label}${count ? ` (${count})` : ''}`}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Contests grid (single column on mobile like website isMobile) */}
        {loading ? (
          <View style={styles.stateWrap}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textLight, marginTop: 10 }}>
              Loading contests...
            </Text>
          </View>
        ) : filteredContests.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: cardBg, borderColor: borderCol }]}>
            <Icon name="trophy" size={32} color={colors.textLight} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>{loadError ? 'Unable to load contests' : `No ${activeTab.toLowerCase()} contests found`}</Text>
            <Text style={[styles.emptySub, { color: colors.textLight }]}>
              {loadError || 'Check back soon for new contests and reward opportunities.'}
            </Text>
            {loadError && (
              <TouchableOpacity style={{ marginTop: 10, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.primary }} onPress={() => loadContests(true)}>
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          filteredContests.map(renderContestCard)
        )}
      </ScrollView>

      {/* Contest detail modal */}
      <Modal visible={!!sel} transparent animationType="slide" onRequestClose={() => setSelectedContest(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg, borderColor: borderCol }]}>
            {sel && (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 18, gap: 16 }}>
                {/* Title + full uncropped poster (tap to view full size) */}
                <View>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
                    <Text style={{ flex: 1, fontSize: 19, fontWeight: '900', color: colors.text }}>{sel.title}</Text>
                    <TouchableOpacity style={[styles.modalCloseBtn, { position: 'relative', top: 0, right: 0, backgroundColor: colors.borderLight }]} onPress={() => setSelectedContest(null)}>
                      <Icon name="close" size={16} color={colors.text} />
                    </TouchableOpacity>
                  </View>
                  {!!selImg && <View style={styles.modalImgWrap}>
                    <Image source={{ uri: selImg }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} resizeMode="cover" blurRadius={20} />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8, 15, 28, 0.58)' }]} />
                    <TouchableOpacity
                      activeOpacity={0.85}
                      style={styles.modalPosterTouch}
                      onPress={() => setZoomImage({ url: selImg, title: sel.title })}
                    >
                      <Image source={{ uri: selImg }} style={{ width: '100%', height: '100%' }} resizeMode="contain" onError={() => markFailed(selImg)} />
                      <View style={styles.zoomHint}>
                        <Icon name="search" size={12} color="#F8FAFC" />
                        <Text style={styles.zoomHintText}>Tap to view full size</Text>
                      </View>
                    </TouchableOpacity>
                  </View>}
                </View>

                <View>
                  <Text style={[styles.modalSectionLabel, { color: colors.textLight }]}>{i18n.t('employee_contests.contest_description_rules','Contest Description & Rules')} </Text>
                  <Text
                    style={{ fontSize: 14, color: colors.text, lineHeight: 22 }}
                    numberOfLines={selDescLong && !descExpanded ? 5 : undefined}
                  >
                    {selDesc}
                  </Text>
                  {selDescLong && (
                    <TouchableOpacity onPress={() => setDescExpanded((prev) => !prev)} style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                      <Text style={{ color: '#10B981', fontSize: 12.5, fontWeight: '800' }}>
                        {descExpanded ? 'View Less ▲' : 'View More ▼'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Details grid */}
                <View style={[styles.detailsGrid, { backgroundColor: isDark ? colors.bg : '#F8FAFC', borderColor: borderCol }]}>
                  <View>
                    <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('employee_contests.target_goal','Target Goal:')} </Text>
                    <Text style={[styles.detailValue, { color: colors.text }]}>{sel.target_value} {sel.target_unit || 'Approved Apps'}</Text>
                  </View>
                  <View>
                    <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('employee_contests.reward_prize','Reward Prize:')} </Text>
                    <Text style={[styles.detailValue, { color: '#10B981' }]}>{rewardLabel(sel)}</Text>
                  </View>
                  <View>
                    <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('employee_contests.department_category','Department / Category:')} </Text>
                    <Text style={[styles.detailValue, { color: colors.text, fontSize: 13.5 }]}>{sel.department_id || 'All'}</Text>
                  </View>
                  <View>
                    <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('employee_contests.eligible_employees','Eligible Employees:')} </Text>
                    <Text style={[styles.detailValue, { color: colors.text, fontSize: 13.5 }]}>{sel.eligible_employees || 'All'}</Text>
                  </View>
                </View>

                {/* Duration */}
                <View style={[styles.durationBox, { backgroundColor: `${colors.primary}15`, borderColor: `${colors.primary}30` }]}>
                  <Icon name="calendar" size={16} color={colors.primary} />
                  <Text style={[styles.durationText, { color: colors.primary }]}>
                    Valid From: {new Date(sel.start_date).toLocaleDateString('en-IN')} to {new Date(sel.end_date).toLocaleDateString('en-IN')}
                  </Text>
                </View>

                {/* Progress in modal if present */}
                {selProgress && getContestCategory(sel) !== 'COMPLETED' && (
                  <View style={{ gap: 6 }}>
                    <View style={styles.progressHeader}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{i18n.t('employee_contests.your_target_progress','Your Target Progress:')} </Text>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primary }}>
                        {selProgress.current_value} / {selProgress.target_value} {sel.target_unit || 'Apps'}
                      </Text>
                    </View>
                    <View style={[styles.progressTrack, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]}>
                      <View style={[styles.progressFill, { width: `${Math.min(100, selProgress.percentage)}%`, backgroundColor: selProgress.qualified ? '#10B981' : colors.primary }]} />
                    </View>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: selProgress.qualified ? '#10B981' : colors.textLight }}>
                      {selProgress.qualified
                        ? '🎉 Target Achieved! Reward Qualified.'
                        : `${selProgress.remaining} more needed to reach target! (${selProgress.percentage}% completed)`}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.backBtn, { borderColor: borderCol, backgroundColor: colors.borderLight }]}
                  onPress={() => setSelectedContest(null)}
                >
                  <Icon name="arrow-left" size={16} color={colors.text} />
                  <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{i18n.t('employee_contests.back_to_contests','Back to Contests')} </Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Full-size poster lightbox */}
      <Modal visible={!!zoomImage} transparent animationType="fade" onRequestClose={() => setZoomImage(null)}>
        <TouchableOpacity activeOpacity={1} style={styles.lightboxOverlay} onPress={() => setZoomImage(null)}>
          <TouchableOpacity style={styles.lightboxClose} onPress={() => setZoomImage(null)} accessibilityLabel="Close full size poster">
            <Icon name="close" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          {!!zoomImage && (
            <Image
              source={{ uri: zoomImage.url }}
              style={{ width: screenWidth * 0.94, height: screenHeight * 0.85, borderRadius: 14 }}
              resizeMode="contain"
              accessibilityLabel={zoomImage.title || 'Contest Poster'}
            />
          )}
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: spacing.xxl },
  titleBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: spacing.md, marginTop: 12, marginBottom: 10 },
  pageTitle: { fontSize: 18, fontWeight: '800' },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, height: 40 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13, padding: 0 },
  // Tabs
  tabsRow: { flexDirection: 'row', marginHorizontal: spacing.md, marginBottom: 12, borderWidth: 1, borderRadius: 12, padding: 4, gap: 4 },
  tabBtn: { flex: 1, minHeight: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  tabBtnText: { fontSize: 12.5, fontWeight: '700' },
  // States
  stateWrap: { alignItems: 'center', paddingVertical: 36 },
  emptyCard: {
    marginHorizontal: spacing.md, borderRadius: 16, borderWidth: 1,
    paddingVertical: 28, alignItems: 'center', gap: 6,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', paddingHorizontal: 30 },
  // Contest card
  contestCard: {
    marginHorizontal: spacing.md, marginBottom: 12,
    borderRadius: 14, borderWidth: 1, overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06, shadowRadius: 12, elevation: 3,
  },
  imgBanner: { width: '100%', height: 160, backgroundColor: '#0B1220', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', padding: 8 },
  posterImg: { width: '100%', height: '100%', borderRadius: 10 },
  modalPosterTouch: {
    width: '100%', height: '100%', borderRadius: 12, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(251, 191, 36, 0.35)',
  },
  zoomHint: {
    position: 'absolute', bottom: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.78)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
  },
  zoomHintText: { color: '#F8FAFC', fontSize: 10.5, fontWeight: '700' },
  lightboxOverlay: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.94)', alignItems: 'center', justifyContent: 'center' },
  lightboxClose: {
    position: 'absolute', top: 44, right: 18, zIndex: 2, width: 40, height: 40, borderRadius: 20,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: 'rgba(15, 23, 42, 0.85)',
    alignItems: 'center', justifyContent: 'center',
  },
  statusBadge: {
    paddingHorizontal: 9, paddingVertical: 4, borderRadius: 20,
  },
  statusBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  cardBody: { padding: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 6 },
  contestTitle: { flex: 1, fontSize: 16, fontWeight: '800', lineHeight: 21 },
  contestDesc: { fontSize: 13, lineHeight: 18, marginBottom: 10 },
  rewardBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8,
    marginBottom: 10,
  },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  progressTrack: { height: 10, borderRadius: 10, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 10 },
  detailsBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 11, borderRadius: 12, marginTop: 4,
  },
  detailsBtnText: { fontSize: 13, fontWeight: '800' },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 16 },
  modalCard: { borderRadius: 22, borderWidth: 1, maxHeight: '90%' },
  modalImgWrap: { height: 280, borderRadius: 14, overflow: 'hidden', marginBottom: 4, backgroundColor: '#0B1220', padding: 12, alignItems: 'center', justifyContent: 'center' },
  modalImgGradient: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'transparent',
  },
  modalCloseBtn: {
    position: 'absolute', top: 12, right: 12,
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center', justifyContent: 'center',
  },
  modalImgTitle: {
    position: 'absolute', bottom: 14, left: 16, right: 16,
    color: '#fff', fontSize: 19, fontWeight: '900',
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4,
  },
  modalSectionLabel: { fontSize: 13, fontWeight: '800', textTransform: 'uppercase', marginBottom: 6 },
  detailsGrid: {
    borderRadius: 14, borderWidth: 1, padding: 14, gap: 12,
    flexDirection: 'row', flexWrap: 'wrap',
  },
  detailLabel: { fontSize: 11.5, fontWeight: '600' },
  detailValue: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  durationBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1,
  },
  durationText: { fontSize: 13, fontWeight: '700', flex: 1 },
  backBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 12, borderRadius: 12, borderWidth: 1, marginTop: 4,
  },
});
