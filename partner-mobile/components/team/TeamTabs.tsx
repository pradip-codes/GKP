import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, TouchableOpacity, Image, Switch, Alert, ActivityIndicator } from 'react-native';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { shareInvite } from '../../utils/shareInvite';
import { Card } from '../Card';
import { Icon } from '../Icon';
import { apiError, BarRow, Field, KitButton, ListState, Pills } from '../ScreenKit';

/** Team tabs from the website's Partner > Team page: Tree, Analytics, Goals, Activity, Settings. */

const num = (v: any) => Number(v) || 0;
const inr = (v: any) => `₹${num(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function useTeamData<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reloadNo, setReloadNo] = useState(0);
  const loadedUrl = useRef('');

  useEffect(() => {
    let live = true;
    // A pull-to-refresh keeps the current content on screen; a new URL does not
    if (loadedUrl.current !== url) setLoading(true);
    loadedUrl.current = url;
    setError('');
    apiClient.get(url)
      .then((res) => { if (live) setData(res.data?.data ?? null); })
      .catch((e) => { if (live) setError(apiError(e, 'Could not load this section')); })
      .finally(() => { if (live) { setLoading(false); setRefreshing(false); } });
    return () => { live = false; };
  }, [url, reloadNo]);

  const reload = useCallback(() => { setRefreshing(true); setReloadNo((n) => n + 1); }, []);
  return { data, setData, loading, refreshing, error, reload };
}

function TabScroll({ refreshing, onRefresh, children }: { refreshing: boolean; onRefresh: () => void; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <ScrollView
      contentContainerStyle={{ padding: spacing.md, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
    >
      {children}
    </ScrollView>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, marginBottom: 12 }}>{children}</Text>;
}

// ── Tree ──────────────────────────────────────────────────────────────

function TreeNode({ node, depth }: { node: any; depth: number }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = node.full_name || `${node.first_name || ''} ${node.last_name || ''}`.trim() || 'Member';
  const canOpen = !!node.has_children || num(node.direct_children_count) > 0;

  const toggle = async () => {
    if (!canOpen || busy) return;
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (children) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiClient.get('/team/tree', { params: { parent_id: node.id } });
      setChildren(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (e) {
      setError(apiError(e, 'Could not load this branch'));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginLeft: depth ? 12 : 0, borderLeftWidth: depth ? 2 : 0, borderLeftColor: colors.border, paddingLeft: depth ? 8 : 0 }}>
      <TouchableOpacity
        onPress={toggle}
        activeOpacity={canOpen ? 0.7 : 1}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
      >
        <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
          <Text style={{ fontWeight: '800', color: colors.primary }}>{name.charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>{name}</Text>
          <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 1 }} numberOfLines={1}>
            {[node.partner_code, node.rank, `${num(node.direct_children_count)} direct`].filter(Boolean).join(' • ')}
          </Text>
        </View>
        <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>{inr(node.business)}</Text>
        {busy ? <ActivityIndicator size="small" color={colors.primary} /> : canOpen ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMid} /> : null}
      </TouchableOpacity>
      {!!error && <Text style={{ color: colors.error, fontSize: 12, marginBottom: 8 }}>{error}</Text>}
      {open && children?.map((c) => <TreeNode key={c.id} node={c} depth={depth + 1} />)}
      {open && children?.length === 0 && <Text style={{ color: colors.textLight, fontSize: 12, marginBottom: 8 }}>No members under {name}.</Text>}
    </View>
  );
}

export function TeamTreeTab() {
  const { data, loading, refreshing, error, reload } = useTeamData<any[]>('/team/tree');
  const nodes = Array.isArray(data) ? data : [];
  return (
    <TabScroll refreshing={refreshing} onRefresh={reload}>
      <ListState loading={loading} error={error} empty={!nodes.length} emptyText="No one has joined your team yet." onRetry={reload} />
      {!loading && !error && nodes.map((n) => <TreeNode key={n.id} node={n} depth={0} />)}
    </TabScroll>
  );
}

// ── Goals ─────────────────────────────────────────────────────────────

export function TeamGoalsTab() {
  const { colors } = useTheme();
  const { data, loading, refreshing, error, reload } = useTeamData<any>('/team/goals');
  const g = data?.goals || {};
  const board: any[] = Array.isArray(data?.leaderboard) ? data.leaderboard : [];
  const badges: any[] = Array.isArray(data?.badges) ? data.badges : [];
  const goals: [string, any, any, boolean][] = [
    ['New members', g.current_month_members, g.member_target, false],
    ['Business', g.current_month_business, g.business_target, true],
    ['Commission', g.current_month_commission, g.commission_target, true],
    ['Applications', g.current_month_apps, g.app_target, false],
  ];
  return (
    <TabScroll refreshing={refreshing} onRefresh={reload}>
      <ListState loading={loading} error={error} empty={!data} onRetry={reload} />
      {!loading && !error && !!data && (
        <>
          <Card>
            <SectionTitle>This month's goals</SectionTitle>
            {goals.map(([label, now, target, isMoney]) => (
              <BarRow
                key={label}
                label={label}
                value={num(now)}
                max={num(target)}
                display={isMoney ? `${inr(now)} / ${inr(target)}` : `${num(now)} / ${num(target)}`}
                color={num(target) > 0 && num(now) >= num(target) ? colors.success : undefined}
              />
            ))}
          </Card>
          <Card>
            <SectionTitle>Leaderboard</SectionTitle>
            {!board.length && <Text style={{ color: colors.textLight, fontSize: 13 }}>No rankings yet.</Text>}
            {board.map((m, i) => (
              <View key={m.id || i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                <Text style={{ width: 28, fontWeight: '800', color: colors.primary }}>#{m.rank_position || i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text, fontSize: 13 }} numberOfLines={1}>{m.name || 'Member'}</Text>
                  <Text style={{ color: colors.textLight, fontSize: 11 }}>{[m.code, m.badge, `${num(m.apps)} apps`].filter(Boolean).join(' • ')}</Text>
                </View>
                <Text style={{ fontWeight: '800', color: colors.text, fontSize: 13 }}>{inr(m.business)}</Text>
              </View>
            ))}
          </Card>
          {badges.length > 0 && (
            <Card>
              <SectionTitle>Badges</SectionTitle>
              {badges.map((b, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
                  <Icon name="trophy" size={18} color={colors.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: colors.text, fontSize: 13 }}>{b.title}</Text>
                    {!!b.desc && <Text style={{ color: colors.textMid, fontSize: 12 }}>{b.desc}</Text>}
                  </View>
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </TabScroll>
  );
}

// ── Analytics ─────────────────────────────────────────────────────────

const PERIODS = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '1y', label: '1 year' },
] as const;
type Period = (typeof PERIODS)[number]['value'];

export function TeamAnalyticsTab() {
  const { colors } = useTheme();
  const [period, setPeriod] = useState<Period>('30d');
  const { data, loading, refreshing, error, reload } = useTeamData<any>(`/team/analytics?period=${period}`);
  const f = data?.conversion_funnel || {};
  const funnel: [string, any][] = [
    ['Referral clicks', f.referral_clicks],
    ['Registrations', f.registrations],
    ['KYC approved', f.kyc_approved],
    ['Applications submitted', f.applications_submitted],
    ['Applications approved', f.applications_approved],
    ['Commissions earned', f.commissions_earned],
  ];
  const business: any[] = data?.business_trend || [];
  const joins: any[] = (data?.daily_joining_trend || []).filter((d: any) => num(d.joinings) > 0).slice(-14);
  const products: any[] = data?.top_products || [];
  const maxOf = (rows: any[], key: string) => Math.max(1, ...rows.map((r) => num(r[key])));
  const dayText = (d: any) => {
    const parsed = new Date(d);
    return isNaN(parsed.getTime()) ? String(d) : parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };
  const none = (text: string) => <Text style={{ color: colors.textLight, fontSize: 13 }}>{text}</Text>;
  return (
    <TabScroll refreshing={refreshing} onRefresh={reload}>
      <Pills options={PERIODS} selected={period} onPress={setPeriod} />
      <ListState loading={loading} error={error} empty={!data} onRetry={reload} />
      {!loading && !error && !!data && (
        <>
          <Card>
            <SectionTitle>Conversion funnel</SectionTitle>
            {funnel.map(([label, v]) => <BarRow key={label} label={label} value={num(v)} max={Math.max(1, ...funnel.map((x) => num(x[1])))} />)}
          </Card>
          <Card>
            <SectionTitle>Business by month</SectionTitle>
            {!business.length && none('No business recorded yet.')}
            {business.map((b, i) => <BarRow key={i} label={String(b.month)} value={num(b.business)} max={maxOf(business, 'business')} display={inr(b.business)} />)}
          </Card>
          <Card>
            <SectionTitle>New joinings by day</SectionTitle>
            {!joins.length && none('No one joined in this period.')}
            {joins.map((d, i) => <BarRow key={i} label={dayText(d.date)} value={num(d.joinings)} max={maxOf(joins, 'joinings')} />)}
          </Card>
          <Card>
            <SectionTitle>Top products</SectionTitle>
            {!products.length && none('No product sales in this period.')}
            {products.map((p, i) => (
              <BarRow key={i} label={p.product_name || p.category || 'Product'} value={num(p.sales_count)} max={maxOf(products, 'sales_count')} display={`${num(p.sales_count)} • ${inr(p.total_amount)}`} />
            ))}
          </Card>
        </>
      )}
    </TabScroll>
  );
}

// ── Activity ──────────────────────────────────────────────────────────

const activityIcon = (type: string) => {
  const t = String(type || '').toUpperCase();
  if (t.includes('COMMISSION')) return 'cash';
  if (t.includes('APPROVED')) return 'check-circle';
  if (t.includes('APPLICATION')) return 'file-text';
  if (t.includes('REMOVED')) return 'user-times';
  return 'user-plus';
};

export function TeamActivityTab() {
  const { colors } = useTheme();
  const { data, loading, refreshing, error, reload } = useTeamData<any[]>('/team/activity');
  const rows = Array.isArray(data) ? data : [];
  return (
    <TabScroll refreshing={refreshing} onRefresh={reload}>
      <ListState loading={loading} error={error} empty={!rows.length} emptyText="No team activity yet." onRetry={reload} />
      {!loading && !error && rows.map((a, i) => (
        <Card key={a.id || i} style={{ flexDirection: 'row', gap: 12, marginBottom: 10 }}>
          <Icon name={activityIcon(a.type)} size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>{a.description || String(a.type || '').replace(/_/g, ' ')}</Text>
            <Text style={{ color: colors.textLight, fontSize: 11, marginTop: 3 }}>
              {[a.actor_name, a.actor_code, a.created_at && new Date(a.created_at).toLocaleString('en-IN')].filter(Boolean).join(' • ')}
            </Text>
          </View>
        </Card>
      ))}
    </TabScroll>
  );
}

// ── Settings ──────────────────────────────────────────────────────────

export function TeamSettingsTab() {
  const { colors } = useTheme();
  const { data, setData, loading, refreshing, error, reload } = useTeamData<any>('/team/settings');
  const [saving, setSaving] = useState(false);
  const patch = (change: any) => setData({ ...data, ...change });

  const save = async () => {
    setSaving(true);
    try {
      await apiClient.patch('/team/settings', {
        team_enabled: data.team_enabled,
        referral_enabled: data.referral_enabled,
        referral_message: data.referral_message || '',
      });
      Alert.alert('Saved', 'Team settings updated.');
    } catch (e) {
      Alert.alert('Not saved', apiError(e, 'Could not save team settings'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (label: string, desc: string, key: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '700', color: colors.text, fontSize: 13.5 }}>{label}</Text>
        <Text style={{ color: colors.textLight, fontSize: 11.5 }}>{desc}</Text>
      </View>
      <Switch value={!!data[key]} onValueChange={(v) => patch({ [key]: v })} trackColor={{ false: colors.border, true: colors.primary }} accessibilityLabel={label} />
    </View>
  );

  return (
    <TabScroll refreshing={refreshing} onRefresh={reload}>
      <ListState loading={loading} error={error} empty={!data} onRetry={reload} />
      {!loading && !error && !!data && (
        <>
          <Card>
            {toggle('Team building', 'Let new members join under you', 'team_enabled')}
            {toggle('Referral link', 'Keep your referral link active', 'referral_enabled')}
            <Field label="Referral message" value={data.referral_message || ''} onChange={(v) => patch({ referral_message: v })} multiline placeholder="Message sent with your referral link" />
            <KitButton title="Save settings" onPress={save} busy={saving} />
          </Card>
          <Card>
            <SectionTitle>Your referral link</SectionTitle>
            {!!data.referral_code && <Text style={{ color: colors.textMid, fontSize: 13, marginBottom: 6 }}>Code: <Text style={{ fontWeight: '800', color: colors.text }}>{data.referral_code}</Text></Text>}
            <Text selectable style={{ color: colors.primary, fontSize: 13, marginBottom: 12 }}>{data.referral_link || 'Not available'}</Text>
            {!!data.qr_code_data_url && (
              <Image source={{ uri: data.qr_code_data_url }} style={{ width: 180, height: 180, alignSelf: 'center', marginBottom: 12, backgroundColor: '#fff' }} resizeMode="contain" accessibilityLabel="Referral QR code" />
            )}
            {!!data.referral_link && (
              <KitButton title="Share link" icon="share" outline onPress={() => { shareInvite([data.referral_message, data.referral_link].filter(Boolean).join('\n\n')).catch(() => {}); }} />
            )}
          </Card>
        </>
      )}
    </TabScroll>
  );
}
