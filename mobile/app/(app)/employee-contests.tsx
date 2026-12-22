import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  Image,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { spacing } from '../../theme/spacing';
import apiClient from '../../services/api';
import { resolveMediaUrl } from '../../services/messenger.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

const ACCENT = '#0F766E';
const DEFAULT_CONTEST_BANNER = 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?auto=format&fit=crop&w=1200&q=80';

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
  const isCompact = screenWidth < 400;
  const isTablet = screenWidth >= 768;
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const router = useRouter();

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
  const posterUri = (raw?: string) => {
    const uri = resolveMediaUrl(raw) || DEFAULT_CONTEST_BANNER;
    return failedImages[uri] ? DEFAULT_CONTEST_BANNER : uri;
  };
  const markFailed = (uri: string) => {
    if (uri !== DEFAULT_CONTEST_BANNER) setFailedImages((prev) => (prev[uri] ? prev : { ...prev, [uri]: true }));
  };

  // Banner carousel — /banners?page=employee like PartnerBannerCarousel
  const [banners, setBanners] = useState<any[]>([]);
  const [bannerIndex, setBannerIndex] = useState(0);
  const bannerRef = useRef<any>(null);
  const bannerTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadContests = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true); else setLoading(true);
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

  const loadBanners = useCallback(async () => {
    try {
      const res = await apiClient.get('/banners', { params: { page: 'employee' } });
      if (res.data?.success && Array.isArray(res.data.data) && res.data.data.length > 0) {
        setBanners(res.data.data.map((b: any) => ({
          id: `dynamic-${b.id}`,
          image: resolveMediaUrl(b.image_url),
          title: b.title,
          subtitle: b.subtitle,
          btn_text: b.btn_text,
          link: b.click_url || '/credit-cards',
        })));
      }
    } catch (err) {
      console.warn('Contest banners fetch failed:', err);
    }
  }, []);

  useEffect(() => {
    loadContests();
    loadBanners();
  }, [loadContests, loadBanners]);

  // Auto-rotate banners
  useEffect(() => {
    if (banners.length <= 1) return;
    bannerTimer.current = setInterval(() => {
      setBannerIndex((prev) => {
        const next = (prev + 1) % banners.length;
        bannerRef.current?.scrollTo({ x: next * screenWidth, animated: true });
        return next;
      });
    }, 4000);
    return () => { if (bannerTimer.current) clearInterval(bannerTimer.current); };
  }, [banners.length, screenWidth]);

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

  const handleBannerPress = (link?: string) => {
    if (!link) return;
    if (link.startsWith('http')) Linking.openURL(link).catch(() => {});
    else router.push(link as any);
  };

  const tabConfigs: { id: TabId; label: string; icon: string; color: string }[] = [
    { id: 'ACTIVE', label: 'Active Contests', icon: 'flame', color: '#EF4444' },
    { id: 'UPCOMING', label: 'Upcoming Contests', icon: 'time', color: '#F59E0B' },
    { id: 'COMPLETED', label: 'Completed Contests', icon: 'checkmark-circle', color: '#10B981' },
  ];

  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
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
    const badgeBg = activeTab === 'ACTIVE' ? ['#EF4444', '#DC2626'] : activeTab === 'UPCOMING' ? ['#F59E0B', '#D97706'] : ['#10B981', colors.primary];

    return (
      <View key={contest.id} style={[styles.contestCard, { backgroundColor: cardBg, borderColor: borderCol }]}>
        {/* Contest poster — layered showcase: blurred backdrop + full uncropped poster (website parity) */}
        <View style={styles.imgBanner}>
          <Image source={{ uri: imgUri }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} resizeMode="cover" blurRadius={18} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8, 15, 28, 0.56)' }]} />
          <Image source={{ uri: imgUri }} style={styles.posterImg} resizeMode="contain" onError={() => markFailed(imgUri)} />
          <View style={[styles.statusBadge, { backgroundColor: badgeBg[0] }]}>
            <Icon name={activeTab === 'ACTIVE' ? 'flame' : activeTab === 'UPCOMING' ? 'time' : 'checkmark-circle'} size={11} color="#fff" />
            <Text style={styles.statusBadgeText}>
              {activeTab === 'ACTIVE' ? getDaysRemaining(contest.end_date) : activeTab}
            </Text>
          </View>
        </View>

        <View style={styles.cardBody}>
          <Text style={[styles.contestTitle, { color: colors.text }]}>{contest.title}</Text>
          <Text style={[styles.contestDesc, { color: isDark ? '#94A3B8' : '#64748B' }]} numberOfLines={3}>
            {contest.short_description || contest.description}
          </Text>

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
            <View style={{ marginBottom: 14 }}>
              <View style={styles.progressHeader}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{i18n.t('employee_contests.your_target_progress','Your Target Progress:')} </Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: ACCENT }}>
                  {progress.current_value} / {progress.target_value} {contest.target_unit || 'Apps'}
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]}>
                <View style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(100, progress.percentage)}%`,
                    backgroundColor: progress.qualified ? '#10B981' : ACCENT,
                  },
                ]} />
              </View>
              <Text style={{
                fontSize: 11.5, fontWeight: '600', marginTop: 6,
                color: progress.qualified ? '#10B981' : (isDark ? '#94A3B8' : '#64748B'),
              }}>
                {progress.qualified
                  ? '🎉 Target Achieved! Reward Qualified.'
                  : `${progress.remaining} more needed to reach target! (${progress.percentage}% completed)`}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.detailsBtn, { backgroundColor: isDark ? '#334155' : '#F1F5F9' }]}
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
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadContests(true)} tintColor="#fff" />}
      >
        {/* Hero header — website teal gradient */}
        <View style={[styles.hero, { flexWrap: 'wrap' }]}>
          <View style={[styles.heroLeft, { minWidth: isCompact ? '100%' : 200 }]}>
            <View style={styles.heroIconBox}>
              <Icon name="trophy" size={22} color="#F59E0B" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.heroTitle}>{i18n.t('employee_contests.employee_contests','Employee Contests')} </Text>
              <Text style={[styles.heroSub, { maxWidth: isTablet ? 420 : '100%' }]}>{i18n.t('employee_contests.participate_achieve_targets_earn_rewards_recogni','Participate • Achieve Targets • Earn Rewards & Recognition')} </Text>
            </View>
          </View>
          <View style={[styles.heroSearch, { width: isCompact ? '100%' : Math.min(240, Math.max(150, screenWidth * 0.36)) }]}>
            <Icon name="search" size={16} color="#94A3B8" />
            <TextInput
              style={styles.heroSearchInput}
              placeholder={i18n.t('employee_contests.search_contests','Search contests...')}
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
        </View>

        {/* Banner carousel — /banners?page=employee */}
        {banners.length > 0 && (
          <View style={{ marginBottom: 20 }}>
            <ScrollView
              ref={bannerRef as any}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, screenWidth));
                setBannerIndex(idx);
              }}
            >
              {banners.map((b) => (
                <TouchableOpacity key={b.id} style={{ width: screenWidth }} onPress={() => handleBannerPress(b.link)} activeOpacity={0.9}>
                  <Image source={{ uri: b.image }} style={[styles.bannerImg, { width: Math.max(240, screenWidth - 32), height: Math.min(200, Math.max(140, screenHeight * 0.2)) }]} resizeMode="cover" />
                  {(b.title || b.subtitle) ? (
                    <View style={styles.bannerCaption}>
                      {!!b.title && <Text style={styles.bannerTitle} numberOfLines={1}>{b.title}</Text>}
                      {!!b.subtitle && <Text style={styles.bannerSub} numberOfLines={1}>{b.subtitle}</Text>}
                    </View>
                  ) : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={styles.dotsRow}>
              {banners.map((_, i) => (
                <View key={i} style={[styles.dot, i === bannerIndex && styles.dotActive]} />
              ))}
            </View>
          </View>
        )}

        {/* Status tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
          {tabConfigs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabBtn, isActive && { backgroundColor: ACCENT }]}
                onPress={() => setActiveTab(tab.id)}
              >
                <Icon name={tab.icon} size={15} color={isActive ? '#fff' : tab.color} />
                <Text style={[styles.tabBtnText, { color: isActive ? '#fff' : (isDark ? '#94A3B8' : '#64748B') }]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Contests grid (single column on mobile like website isMobile) */}
        {loading ? (
          <View style={styles.stateWrap}>
            <ActivityIndicator size="large" color={ACCENT} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: isDark ? '#94A3B8' : '#64748B', marginTop: 10 }}>
              Loading active contests...
            </Text>
          </View>
        ) : filteredContests.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: cardBg, borderColor: borderCol }]}>
            <Icon name="trophy" size={44} color={isDark ? '#94A3B8' : '#64748B'} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>{loadError ? 'Unable to load contests' : `No ${activeTab.toLowerCase()} contests found`}</Text>
            <Text style={[styles.emptySub, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              {loadError || 'Check back soon for new contests and reward opportunities.'}
            </Text>
            {loadError && (
              <TouchableOpacity style={{ marginTop: 10, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 8, backgroundColor: ACCENT }} onPress={() => loadContests(true)}>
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
                    <TouchableOpacity style={[styles.modalCloseBtn, { position: 'relative', top: 0, right: 0, backgroundColor: isDark ? '#334155' : '#F1F5F9' }]} onPress={() => setSelectedContest(null)}>
                      <Icon name="close" size={16} color={colors.text} />
                    </TouchableOpacity>
                  </View>
                  <View style={styles.modalImgWrap}>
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
                  </View>
                </View>

                <View>
                  <Text style={[styles.modalSectionLabel, { color: isDark ? '#94A3B8' : '#64748B' }]}>{i18n.t('employee_contests.contest_description_rules','Contest Description & Rules')} </Text>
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
                <View style={[styles.detailsGrid, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: borderCol }]}>
                  <View>
                    <Text style={[styles.detailLabel, { color: isDark ? '#94A3B8' : '#64748B' }]}>{i18n.t('employee_contests.target_goal','Target Goal:')} </Text>
                    <Text style={[styles.detailValue, { color: colors.text }]}>{sel.target_value} {sel.target_unit || 'Approved Apps'}</Text>
                  </View>
                  <View>
                    <Text style={[styles.detailLabel, { color: isDark ? '#94A3B8' : '#64748B' }]}>{i18n.t('employee_contests.reward_prize','Reward Prize:')} </Text>
                    <Text style={[styles.detailValue, { color: '#10B981' }]}>{rewardLabel(sel)}</Text>
                  </View>
                  <View>
                    <Text style={[styles.detailLabel, { color: isDark ? '#94A3B8' : '#64748B' }]}>{i18n.t('employee_contests.department_category','Department / Category:')} </Text>
                    <Text style={[styles.detailValue, { color: colors.text, fontSize: 13.5 }]}>{sel.department_id || 'All'}</Text>
                  </View>
                  <View>
                    <Text style={[styles.detailLabel, { color: isDark ? '#94A3B8' : '#64748B' }]}>{i18n.t('employee_contests.eligible_employees','Eligible Employees:')} </Text>
                    <Text style={[styles.detailValue, { color: colors.text, fontSize: 13.5 }]}>{sel.eligible_employees || 'All'}</Text>
                  </View>
                </View>

                {/* Duration */}
                <View style={[styles.durationBox, { backgroundColor: `${ACCENT}15`, borderColor: `${ACCENT}30` }]}>
                  <Icon name="calendar" size={16} color={ACCENT} />
                  <Text style={[styles.durationText, { color: ACCENT }]}>
                    Valid From: {new Date(sel.start_date).toLocaleDateString('en-IN')} to {new Date(sel.end_date).toLocaleDateString('en-IN')}
                  </Text>
                </View>

                {/* Progress in modal if present */}
                {selProgress && getContestCategory(sel) !== 'COMPLETED' && (
                  <View style={{ gap: 6 }}>
                    <View style={styles.progressHeader}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{i18n.t('employee_contests.your_target_progress','Your Target Progress:')} </Text>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: ACCENT }}>
                        {selProgress.current_value} / {selProgress.target_value} {sel.target_unit || 'Apps'}
                      </Text>
                    </View>
                    <View style={[styles.progressTrack, { backgroundColor: isDark ? '#334155' : '#E2E8F0' }]}>
                      <View style={[styles.progressFill, { width: `${Math.min(100, selProgress.percentage)}%`, backgroundColor: selProgress.qualified ? '#10B981' : ACCENT }]} />
                    </View>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: selProgress.qualified ? '#10B981' : (isDark ? '#94A3B8' : '#64748B') }}>
                      {selProgress.qualified
                        ? '🎉 Target Achieved! Reward Qualified.'
                        : `${selProgress.remaining} more needed to reach target! (${selProgress.percentage}% completed)`}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.backBtn, { borderColor: borderCol, backgroundColor: isDark ? '#334155' : '#F1F5F9' }]}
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
  // Hero
  hero: {
    margin: spacing.md,
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 22,
    backgroundColor: '#0F766E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    shadowColor: '#0F766E',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  heroLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  heroIconBox: {
    width: 44, height: 44, borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  heroTitle: { fontSize: 20, fontWeight: '900', color: '#fff', letterSpacing: -0.4 },
  heroSub: { fontSize: 11.5, color: 'rgba(255,255,255,0.9)', fontWeight: '500', marginTop: 3, maxWidth: 210 },
  heroSearch: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9,
    width: 150,
  },
  heroSearchInput: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#0F172A' },
  // Banners
  bannerImg: { height: 150, borderRadius: 16, marginHorizontal: 16 },
  bannerCaption: {
    position: 'absolute', left: 28, right: 28, bottom: 12,
    backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6,
  },
  bannerTitle: { color: '#fff', fontSize: 13, fontWeight: '800' },
  bannerSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11, marginTop: 1 },
  dotsRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 8, gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#CBD5E1' },
  dotActive: { width: 18, backgroundColor: ACCENT },
  // Tabs
  tabsRow: { paddingHorizontal: spacing.md, gap: 8, paddingBottom: 14 },
  tabBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12,
  },
  tabBtnText: { fontSize: 13, fontWeight: '700' },
  // States
  stateWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyCard: {
    marginHorizontal: spacing.md, borderRadius: 16, borderWidth: 1,
    paddingVertical: 56, alignItems: 'center', gap: 6,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', paddingHorizontal: 30 },
  // Contest card
  contestCard: {
    marginHorizontal: spacing.md, marginBottom: 16,
    borderRadius: 18, borderWidth: 1, overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06, shadowRadius: 12, elevation: 3,
  },
  imgBanner: { width: '100%', height: 210, backgroundColor: '#0B1220', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', padding: 12 },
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
    position: 'absolute', top: 12, right: 12,
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
  },
  statusBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  cardBody: { padding: 18, gap: 0 },
  contestTitle: { fontSize: 16.5, fontWeight: '800', lineHeight: 22, marginBottom: 8 },
  contestDesc: { fontSize: 13, lineHeight: 19, marginBottom: 14 },
  rewardBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10,
    marginBottom: 14,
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
