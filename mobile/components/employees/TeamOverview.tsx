import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { Avatar, KpiPanel, MonthCalendar, showDay, showTime, StatusPill, today } from '../attendance/attendanceKit';
import { Icon } from '../Icon';
import { SearchBar } from '../PagedList';
import { apiError, KitButton, ListState, Sheet } from '../ScreenKit';
import { Branch, buildOrg, CHILD, levelOf } from './orgTeam';

const BRANCH_NAME: Record<Branch, string> = { PUNE: 'Pune Branch', PATNA: 'Patna Branch', OTHER: 'Other / No Branch' };
const CHECKPOINTS = [['12PM', '12 PM'], ['4PM', '4 PM'], ['6PM', '6 PM'], ['CHECKOUT', 'Checkout']] as const;
const COUNT_LABEL: Record<string, string> = { kyc_count: 'KYC', activation_count: 'Activation', transaction_count: 'Transaction', physical_count: 'Physical', digital_count: 'Digital', interview_count: 'Interviews', joining_count: 'Joinings' };
const count = (v: any) => (Number.isFinite(Number(v)) ? String(Number(Number(v).toFixed(2))) : '0');
const counts = (d: any) => Object.entries(d || {}).filter(([k, v]) => COUNT_LABEL[k] && v !== null && v !== '').map(([k, v]) => `${COUNT_LABEL[k]} ${count(v)}`).join(', ');
/** The day's commitments when there are any, otherwise the assigned tasks */
const tasksOf = (e: any) => ({
  total: e.updated_total_tasks > 0 ? e.updated_total_tasks : e.assigned_tasks ?? 0,
  done: e.updated_total_tasks > 0 || e.updated_completed_tasks > 0 ? e.updated_completed_tasks ?? 0 : e.completed_tasks ?? 0,
  extra: Number(e.updated_extra_tasks ?? e.extra_tasks) || 0,
});

function WorkDetails({ member }: { member: any }) {
  const { colors } = useTheme();
  const tasks: any[] = Array.isArray(member.updated_task_details) ? member.updated_task_details : [];
  const small = { fontSize: 12.5, lineHeight: 18, color: colors.textMid } as const;
  if (!tasks.length) return <Text style={small}>No commitments sent for this date.</Text>;
  return (
    <View style={{ gap: 12 }}>
      {tasks.map((t, i) => (
        <View key={t.commitment_id || i}>
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{[t.process_type || t.department || 'Commitment', t.bank_name].filter(Boolean).join(', ')}: {count(t.completed_tasks)} of {count(t.total_tasks)}</Text>
          {!!counts(t.commitment_data) && <Text style={small}>Morning plan: {counts(t.commitment_data)}</Text>}
          {!!t.task_description && <Text style={small}>{t.task_description}</Text>}
          {CHECKPOINTS.map(([key, label]) => {
            const sent = t.checkpoints?.[key];
            const more = sent ? [counts(sent.progress_data), sent.progress_data?.completed_description].filter(Boolean).join('. ') : '';
            return <Text key={key} style={small}>{label}: {sent ? `${count(sent.completed_count)}${more ? ` (${more})` : ''}` : 'not sent'}</Text>;
          })}
        </View>
      ))}
    </View>
  );
}

function MemberCard({ member, teamSize, teamLabel, onTeam }: { member: any; teamSize: number; teamLabel?: string; onTeam: () => void }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const { total, done, extra } = tasksOf(member);
  const fact = (label: string, value: string) => (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 11.5, color: colors.textMid }}>{label}</Text>
      <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '700', color: colors.text, marginTop: 1 }}>{value}</Text>
    </View>
  );
  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 10 }}>
      <TouchableOpacity onPress={() => setOpen((v) => !v)} activeOpacity={0.75} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${member.full_name}, day's work`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar name={member.full_name} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{member.full_name}</Text>
            <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{[member.employee_code, member.designation, member.department].filter(Boolean).join(' • ')}</Text>
          </View>
          <StatusPill status={member.attendance_status} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
          {fact('In', showTime(member.check_in_time))}
          {fact('Out', showTime(member.check_out_time))}
          {fact('Tasks done', `${count(done)} of ${count(total)}${extra > 0 ? ` +${count(extra)}` : ''}`)}
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={17} color={colors.textMid} />
        </View>
      </TouchableOpacity>
      {open && <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }}><WorkDetails member={member} /></View>}
      {teamSize > 0 && <View style={{ marginTop: 10 }}><KitButton title={`View ${teamLabel} (${teamSize})`} onPress={onTeam} outline /></View>}
    </View>
  );
}

/** Each branch's people for one day: attendance and tasks, going down from Senior Managers to TCs. */
export function TeamOverview() {
  const { colors } = useTheme();
  const [team, setTeam] = useState<any[]>([]);
  const [state, setState] = useState<'loading' | 'refreshing' | 'idle'>('loading');
  const [error, setError] = useState('');
  const [date, setDate] = useState(today());
  const [dateOpen, setDateOpen] = useState(false);
  const [branch, setBranch] = useState<Branch>('PUNE');
  const [path, setPath] = useState<any[]>([]); // the people opened so far, top first
  const [search, setSearch] = useState('');
  const latest = useRef(0);

  const load = useCallback(async (how: 'loading' | 'refreshing') => {
    const request = ++latest.current;
    setState(how);
    setError('');
    try {
      const res = await apiClient.get('/employee/team', { params: { date } });
      if (request !== latest.current) return;
      if (!res.data?.is_super_admin_view) throw new Error('This account cannot see the whole team.');
      setTeam(res.data.organization_team || []);
    } catch (e) {
      if (request !== latest.current) return;
      setTeam([]);
      setError(apiError(e, 'The team could not be loaded.'));
    }
    setState('idle');
  }, [date]);
  useEffect(() => { load('loading'); return () => { latest.current++; }; }, [load]);

  const org = useMemo(() => buildOrg(team), [team]);
  const parent = path[path.length - 1];
  const words = search.trim().toLowerCase();
  const head = org.headOf(branch);
  const seniors = useMemo(() => org.seniorsOf(branch), [org, branch]);
  const unlinked = useMemo(() => org.unlinkedOf(branch), [org, branch]);
  const rows = words
    ? org.inBranch[branch].filter((e) => [e.full_name, e.employee_code, e.designation, e.department].some((v) => String(v || '').toLowerCase().includes(words)))
    : parent ? org.reportsOf(parent) : [...seniors, ...unlinked];
  const title = words ? `Results in ${BRANCH_NAME[branch]} (${rows.length})` : parent ? `${CHILD[levelOf(parent)]?.label} under ${parent.full_name} (${rows.length})` : `Senior Managers (${seniors.length})`;
  const heading = { fontSize: 15, fontWeight: '800', color: colors.text } as const;
  const note = { fontSize: 12.5, color: colors.textMid, marginTop: 2, marginBottom: 10 } as const;

  return (
    <>
      <FlatList
        data={state === 'loading' ? [] : rows}
        keyExtractor={(e) => String(e.id)}
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={state === 'refreshing'} onRefresh={() => load('refreshing')} colors={[colors.primary]} tintColor={colors.primary} />}
        ListHeaderComponent={(
          <View>
            <KpiPanel
              title={showDay(date)}
              main={`${team.filter((e) => e.check_in_time).length} of ${team.length}`}
              note="checked in"
              items={(['PUNE', 'PATNA', 'OTHER'] as Branch[]).map((key) => ({ key, label: key === 'OTHER' ? 'No branch' : key === 'PUNE' ? 'Pune' : 'Patna', count: org.inBranch[key].length }))}
              selected={branch}
              onSelect={(key) => { setPath([]); if (key !== 'ALL') setBranch(key as Branch); }}
              action={(
                <TouchableOpacity onPress={() => setDateOpen(true)} accessibilityRole="button" accessibilityLabel="Choose a date" style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}>
                  <Icon name="calendar" size={20} color="#fff" />
                </TouchableOpacity>
              )}
            />
            <View style={{ height: 12 }} />
            <SearchBar value={search} onChange={setSearch} placeholder={`Search in ${BRANCH_NAME[branch]}`} />
            {state !== 'loading' && !error && (
              <>
                {!!parent && !words && (
                  <TouchableOpacity onPress={() => setPath((p) => p.slice(0, -1))} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 }}>
                    <Icon name="chevron-left" size={17} color={colors.primary} />
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.primary }}>{path.length > 1 ? `Back to ${path[path.length - 2].full_name}` : `Back to ${BRANCH_NAME[branch]}`}</Text>
                  </TouchableOpacity>
                )}
                {!parent && !words && !!head && <Text style={{ fontSize: 13.5, color: colors.textMid, marginBottom: 10 }}>Branch Head: <Text style={{ fontWeight: '800', color: colors.text }}>{head.full_name}</Text> {head.employee_code}</Text>}
                {(!!words || !!parent || seniors.length > 0) && <Text style={{ ...heading, marginBottom: 10 }}>{title}</Text>}
              </>
            )}
          </View>
        )}
        ListEmptyComponent={<ListState loading={state === 'loading'} error={error} empty emptyText={words ? 'Nobody matches your search.' : 'Nobody here yet.'} onRetry={() => load('loading')} />}
        renderItem={({ item, index }) => (
          <>
            {!words && !parent && index === seniors.length && (
              <View style={{ marginTop: seniors.length ? 8 : 0 }}>
                <Text style={heading}>Other Employees ({unlinked.length})</Text>
                <Text style={note}>Not linked to a Senior Manager yet. Set their manager in Reporting lines.</Text>
              </View>
            )}
            <MemberCard member={item} teamSize={org.reportsOf(item).length} teamLabel={CHILD[levelOf(item)]?.label} onTeam={() => { setSearch(''); setPath((p) => (words ? [item] : [...p, item])); }} />
          </>
        )}
      />
      {dateOpen && (
        <Sheet visible title="Choose a date" onClose={() => setDateOpen(false)}>
          <MonthCalendar value={date} max={today()} onPick={(d) => { setDate(d); setDateOpen(false); }} />
        </Sheet>
      )}
    </>
  );
}
