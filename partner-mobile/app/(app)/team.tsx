import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { Icon } from '../../components/Icon';
import { apiError, BarRow, KitButton, ListState } from '../../components/ScreenKit';
import { TeamTreeTab, TeamAnalyticsTab, TeamGoalsTab, TeamActivityTab, TeamSettingsTab } from '../../components/team/TeamTabs';
import { InviteSheet, MemberSheet } from '../../components/team/TeamSheets';
import { buildCsvString, exportCsvFile } from '../../utils/csvExport';
import { shareInvite } from '../../utils/shareInvite';
import { inr, memberState, num } from '../../utils/team';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'members', label: 'Members' },
  { value: 'tree', label: 'Tree' },
  { value: 'goals', label: 'Goals' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'activity', label: 'Activity' },
  { value: 'settings', label: 'Settings' },
] as const;
type Tab = (typeof TABS)[number]['value'];
const EXTRA_TABS: Partial<Record<Tab, React.ComponentType>> = {
  tree: TeamTreeTab, analytics: TeamAnalyticsTab, goals: TeamGoalsTab, activity: TeamActivityTab, settings: TeamSettingsTab,
};

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'inactive', label: 'Removed' },
] as const;
type Filter = (typeof FILTERS)[number]['value'];

const joined = (d: any) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export default function TeamScreen() {
  const { user } = useAuth();
  return String(user?.role || '').toUpperCase() === 'TEAM_MEMBER' ? <UpgradeView /> : <LeaderView />;
}

function Avatar({ name }: { name?: string }) {
  const { colors } = useTheme();
  const initials = String(name || 'M').trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join('').toUpperCase();
  return (
    <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.primary }}>{initials}</Text>
    </View>
  );
}

function StateTag({ status }: { status: any }) {
  const { colors, isDark } = useTheme();
  const state = memberState(status);
  const [bg, fg] = state === 'Active'
    ? [colors.successSoft, isDark ? colors.success : '#00694A']
    : state === 'Pending' ? [colors.warningSoft, isDark ? colors.warning : '#8A5200'] : [colors.errorSoft, isDark ? colors.error : '#B42318'];
  return <View style={[styles.tag, { backgroundColor: bg }]}><Text style={{ fontSize: 11, fontWeight: '800', color: fg }}>{state}</Text></View>;
}

function LeaderView() {
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>('overview');
  const [inviting, setInviting] = useState(false);
  const [member, setMember] = useState<any>(null);
  const [message, setMessage] = useState('');

  const [team, setTeam] = useState<any>(null);
  const [teamError, setTeamError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const [list, setList] = useState<any[]>([]);
  const [pages, setPages] = useState({ page: 1, last: 1, total: 0 });
  const [listError, setListError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('');
  const [exporting, setExporting] = useState(false);
  const request = useRef(0); // only the newest list request may fill the list

  const loadTeam = useCallback(async () => {
    try {
      const res = await apiClient.get('/team/dashboard');
      setTeam(res.data?.data || {}); setTeamError('');
    } catch (e) { setTeamError(apiError(e, 'Could not load your team.')); }
  }, []);

  const loadMembers = useCallback(async (page = 1) => {
    const mine = ++request.current;
    if (page > 1) setLoadingMore(true);
    try {
      const params: any = { page, limit: 20 };
      if (search) params.search = search;
      if (filter) params.status = filter; else params.hide_removed = '1';
      const res = await apiClient.get('/team/members', { params });
      if (mine !== request.current) return;
      const rows: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
      setList((old) => (page > 1 ? [...old, ...rows.filter((r) => !old.some((o) => o.id === r.id))] : rows));
      setPages({ page, last: num(res.data?.pagination?.total_pages) || 1, total: num(res.data?.pagination?.total) });
      setListError('');
    } catch (e) {
      if (mine !== request.current) return;
      if (page === 1) { setList([]); setListError(apiError(e, 'Could not load your members.')); }
      else setMessage('Could not load more members.');
    } finally {
      if (mine === request.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [search, filter]);

  useEffect(() => { loadTeam(); }, [loadTeam]);
  useEffect(() => { setLoading(true); loadMembers(); }, [loadMembers]);
  useEffect(() => { const t = setTimeout(() => setSearch(text.trim()), 350); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => setMessage(''), 3500);
    return () => clearTimeout(t);
  }, [message]);

  const refresh = async () => { setRefreshing(true); await Promise.all([loadTeam(), loadMembers()]); setRefreshing(false); };
  const reloadAll = () => { loadTeam(); loadMembers(); };

  const shareLink = async () => {
    try {
      const { data } = (await apiClient.get('/team/settings')).data;
      if (data?.referral_enabled === false) { setTab('settings'); setMessage('Turn on your referral link first.'); return; }
      await shareInvite([data.referral_message, data.referral_link].filter(Boolean).join('\n\n'));
    } catch (e) { setMessage(apiError(e, 'Could not get your link.')); }
  };

  const exportList = async () => {
    setExporting(true);
    try {
      const rows: any[] = [];
      for (let page = 1, last = 1; page <= last; page += 1) {
        const res = await apiClient.get('/team/members', { params: { page, limit: 100 } });
        rows.push(...(res.data?.data || []));
        last = num(res.data?.pagination?.total_pages) || 1;
      }
      await exportCsvFile(
        `team_members_${new Date().toISOString().slice(0, 10)}.csv`,
        buildCsvString(
          ['Name', 'Code', 'Level', 'Status', 'Applications', 'Business', 'You Earned', 'Joined'],
          rows.map((m) => [m.full_name, m.partner_code, m.level, memberState(m.status), m.applications_count, m.total_business, m.total_commission, joined(m.joined_at)]),
        ),
        'Team members',
      );
    } catch (e) { Alert.alert('Not exported', apiError(e, 'Please try again.')); } finally { setExporting(false); }
  };

  const card = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const control = <RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[colors.primary]} tintColor={colors.primary} />;
  const chip = (label: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity key={label} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.card }]}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: on ? '#FFFFFF' : colors.textMid }}>{label}</Text>
    </TouchableOpacity>
  );

  const renderOverview = () => {
    if (!team) return <View style={styles.center}><ListState loading={!teamError} error={teamError} onRetry={loadTeam} /></View>;
    const total = num(team.total_members);
    const tiles = [
      { label: 'Active', value: String(num(team.active_members)), icon: 'check-circle' },
      { label: 'Joined this month', value: String(num(team.this_month_joinings)), icon: 'user-plus' },
      { label: 'Team business', value: inr(team.team_business), icon: 'trending-up' },
      { label: 'You earned', value: inr(team.lifetime_commission), icon: 'cash' },
    ];
    const top = team.top_performer;
    const recent: any[] = team.recent_joinings || [];
    return (
      <ScrollView contentContainerStyle={styles.content} refreshControl={control}>
        <View style={styles.hero}>
          <View style={styles.circleBig} /><View style={styles.circleSmall} />
          <Text style={styles.heroLabel}>My Team</Text>
          <Text style={styles.heroAmount}>{total} {total === 1 ? 'member' : 'members'}</Text>
          {total > 0 && <Text style={styles.heroLabel}>{num(team.direct_members)} added by you, {num(team.indirect_members)} by your team</Text>}
          <View style={styles.heroButtons}>
            <TouchableOpacity accessibilityRole="button" onPress={() => setInviting(true)} style={[styles.heroButton, { backgroundColor: '#FFFFFF' }]}>
              <Icon name="user-plus" size={17} color="#0D5CAB" /><Text style={[styles.heroButtonText, { color: '#0D5CAB' }]}>Add Member</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={shareLink} style={[styles.heroButton, styles.heroButtonLine]}>
              <Icon name="share" size={17} color="#FFFFFF" /><Text style={[styles.heroButtonText, { color: '#FFFFFF' }]}>Share Link</Text>
            </TouchableOpacity>
          </View>
        </View>

        {!!teamError && <Text style={{ color: colors.error, fontSize: 13 }}>{teamError}</Text>}
        {!total && <View style={[card, { alignItems: 'center' }]}><Text style={{ fontSize: 14, lineHeight: 20, textAlign: 'center', color: colors.textMid }}>Add your first member, or share your link so they can join by themselves.</Text></View>}

        {total > 0 && (
          <>
            <View style={styles.tiles}>
              {tiles.map((t) => (
                <View key={t.label} style={[card, styles.tile]}>
                  <Icon name={t.icon} size={18} color={colors.primary} />
                  <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 20, fontWeight: '800', color: colors.text, marginTop: 8 }}>{t.value}</Text>
                  <Text numberOfLines={1} style={{ fontSize: 12.5, color: colors.textMid, marginTop: 2 }}>{t.label}</Text>
                </View>
              ))}
            </View>

            <View style={card}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Progress</Text>
              <BarRow label="KYC approved" value={num(team.verified_members)} max={total} display={`${num(team.verified_members)} of ${total}`} />
              <BarRow label="Applications approved" value={num(team.applications_approved)} max={num(team.applications_submitted)} display={`${num(team.applications_approved)} of ${num(team.applications_submitted)}`} />
            </View>

            {!!top && (
              <TouchableOpacity accessibilityRole="button" style={[card, styles.row]} onPress={() => openById(top.id)}>
                <View style={[styles.avatar, { backgroundColor: colors.warningSoft }]}><Icon name="trophy" size={19} color={colors.warning} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, color: colors.textMid }}>Top performer</Text>
                  <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{top.name || top.code}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{inr(top.business)}</Text>
                  <Text style={{ fontSize: 12, color: colors.textMid }}>{num(top.apps)} approved</Text>
                </View>
              </TouchableOpacity>
            )}

            <View style={card}>
              <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 4 }]}>
                <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 0 }]}>New Members</Text>
                <Text accessibilityRole="button" onPress={() => setTab('members')} style={{ fontSize: 13.5, fontWeight: '700', color: colors.primary, padding: 6 }}>See all</Text>
              </View>
              {recent.map((m, i) => (
                <TouchableOpacity key={m.id} accessibilityRole="button" onPress={() => openById(m.id)} style={[styles.row, { paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }]}>
                  <Avatar name={m.name} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{m.name || m.code}</Text>
                    <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 1 }}>{joined(m.joined_at)}</Text>
                  </View>
                  <StateTag status={m.status} />
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    );
  };

  // The overview has only a name and code; the sheet needs the full list row
  const openById = async (id: string) => {
    const known = list.find((m) => m.id === id);
    if (known) { setMember(known); return; }
    const code = [team?.top_performer, ...(team?.recent_joinings || [])].find((m: any) => m?.id === id)?.code;
    try {
      const res = await apiClient.get('/team/members', { params: { search: code, limit: 20 } });
      const row = (res.data?.data || []).find((m: any) => m.id === id);
      if (row) setMember(row); else setMessage('Could not open this member.');
    } catch (e) { setMessage(apiError(e, 'Could not open this member.')); }
  };

  const renderMember = ({ item: m }: { item: any }) => (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Open ${m.full_name}`} activeOpacity={0.75} onPress={() => setMember(m)} style={card}>
      <View style={styles.row}>
        <Avatar name={m.full_name} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{m.full_name || m.partner_code}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{m.partner_code}{num(m.level) > 1 ? `, added by ${m.parent_name}` : ''}</Text>
        </View>
        <StateTag status={m.status} />
      </View>
      <View style={[styles.numbers, { borderTopColor: colors.border }]}>
        {([['Applications', String(num(m.applications_count))], ['Business', inr(m.total_business)], ['You earned', inr(m.total_commission)]] as const).map(([label, value]) => (
          <View key={label} style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{value}</Text>
            <Text style={{ fontSize: 11.5, color: colors.textMid, marginTop: 1 }}>{label}</Text>
          </View>
        ))}
      </View>
    </TouchableOpacity>
  );

  const renderMembers = () => (
    <FlatList
      data={loading ? [] : list}
      keyExtractor={(m) => String(m.id)}
      renderItem={renderMember}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={control}
      ListHeaderComponent={(
        <View style={{ gap: 12 }}>
          <View style={[styles.row, { gap: 8 }]}>
            <View style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Icon name="search" size={16} color={colors.textMid} />
              <TextInput value={text} onChangeText={setText} placeholder="Name or code" placeholderTextColor={colors.textMid} accessibilityLabel="Search members" autoCorrect={false} style={{ flex: 1, minWidth: 0, fontSize: 14, color: colors.text, paddingVertical: 10 }} />
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Download list" disabled={exporting || !list.length} onPress={exportList} style={[styles.square, { backgroundColor: colors.card, borderColor: colors.border, opacity: list.length ? 1 : 0.5 }]}>
              {exporting ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="download" size={18} color={colors.primary} />}
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add member" onPress={() => setInviting(true)} style={[styles.square, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
              <Icon name="user-plus" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>{FILTERS.map((f) => chip(f.label, filter === f.value, () => setFilter(f.value)))}</View>
        </View>
      )}
      ListEmptyComponent={<ListState loading={loading} error={listError} empty={!loading} emptyText={search || filter ? 'No member matches.' : 'No members yet. Tap the add button to start.'} onRetry={() => { setLoading(true); loadMembers(); }} />}
      ListFooterComponent={!loading && pages.page < pages.last ? <KitButton title="Show More" outline busy={loadingMore} onPress={() => loadMembers(pages.page + 1)} /> : undefined}
    />
  );

  const Extra = EXTRA_TABS[tab];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {TABS.map((t) => chip(t.label, tab === t.value, () => setTab(t.value)))}
        </ScrollView>
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'overview' ? renderOverview() : tab === 'members' ? renderMembers() : Extra ? <Extra /> : null}
      </View>
      <InviteSheet visible={inviting} onClose={() => setInviting(false)} onAdded={reloadAll} />
      <MemberSheet member={member} onClose={() => setMember(null)} onChanged={(t) => { setMember(null); setMessage(t); reloadAll(); }} />
      {!!message && <View style={styles.toast} accessibilityLiveRegion="polite"><Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '600', textAlign: 'center' }}>{message}</Text></View>}
    </View>
  );
}

/** A team member has no team of their own yet and can ask to become a partner. */
function UpgradeView() {
  const { colors } = useTheme();
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiClient.get('/team/upgrade-status')
      .then((res) => setStatus(res.data?.data?.status ? String(res.data.data.status).toUpperCase() : null))
      .catch((e) => setError(apiError(e, 'Could not check your request.')))
      .finally(() => setLoading(false));
  }, []);

  const ask = async () => {
    setBusy(true); setError('');
    try { await apiClient.post('/team/upgrade-request', {}); setStatus('PENDING'); }
    catch (e) { setError(apiError(e, 'Could not send your request.')); }
    finally { setBusy(false); }
  };

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, gap: 12 }]}>
        <Text style={{ fontSize: 19, fontWeight: '800', color: colors.text }}>Build your own team</Text>
        <Text style={{ fontSize: 14, lineHeight: 21, color: colors.textMid }}>Become a partner to add your own members and earn a share of their commission.</Text>
        {status === 'REJECTED' && <Text style={{ fontSize: 13.5, color: colors.error }}>Your last request was not approved. You can ask again.</Text>}
        {!!error && <Text style={{ fontSize: 13.5, color: colors.error }}>{error}</Text>}
        {loading ? <ActivityIndicator color={colors.primary} />
          : status === 'PENDING' ? <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Your request is being reviewed.</Text>
          : status === 'APPROVED' ? <Text style={{ fontSize: 14, fontWeight: '700', color: colors.success }}>Approved. Log out and log in again to start.</Text>
          : <KitButton title="Ask to Become a Partner" onPress={ask} busy={busy} />}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  content: { padding: 16, paddingTop: 4, paddingBottom: 32, gap: 12 },
  tabs: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  chip: { minHeight: 38, paddingHorizontal: 15, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { backgroundColor: '#0D5CAB', borderRadius: 24, padding: 20, overflow: 'hidden' },
  circleBig: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -70, top: -90, backgroundColor: 'rgba(255,255,255,0.09)' },
  circleSmall: { position: 'absolute', width: 120, height: 120, borderRadius: 60, right: 60, top: 60, backgroundColor: 'rgba(255,255,255,0.06)' },
  heroLabel: { fontSize: 13.5, fontWeight: '600', color: '#E3EEF9' },
  heroAmount: { fontSize: 32, lineHeight: 40, fontWeight: '800', color: '#FFFFFF', marginVertical: 2 },
  heroButtons: { flexDirection: 'row', gap: 10, marginTop: 16 },
  heroButton: { flex: 1, minHeight: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  heroButtonLine: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },
  heroButtonText: { fontSize: 14, fontWeight: '800' },
  card: { borderRadius: 16, borderWidth: 1, padding: 14 },
  cardTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  numbers: { flexDirection: 'row', gap: 8, marginTop: 12, paddingTop: 10, borderTopWidth: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  tag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10 },
  search: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 12, borderWidth: 1 },
  square: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 16, borderRadius: 12, padding: 14, backgroundColor: '#1F2937' },
});
