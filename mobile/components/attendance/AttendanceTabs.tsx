import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, Text, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { canExportData } from '../../utils/subAdminUtils';
import { BiometricManagementModal } from '../BiometricManagementModal';
import { Icon } from '../Icon';
import { PagedFlatList, SearchBar, useDebounced, usePagedList } from '../PagedList';
import { apiError, KitButton, ListState, Pills, Sheet } from '../ScreenKit';
import {
  addDays, AttendanceRow, Avatar, istDay, KpiPanel, MonthCalendar, PersonCard, showDay, statusLabel, today,
} from './attendanceKit';
import { OfficeSheet, PersonSheet } from './AttendanceSheets';

const LIST_STYLE = { padding: 14, paddingBottom: 32 };

function ListTitle({ text, count, note, onClear }: { text: string; count?: number; note?: string; onClear?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8, minHeight: 24 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{text}{count === undefined ? '' : ` (${count})`}</Text>
        {!!note && <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 1 }}>{note}</Text>}
      </View>
      {onClear && <TouchableOpacity onPress={onClear} hitSlop={10} accessibilityRole="button"><Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>Clear filters</Text></TouchableOpacity>}
    </View>
  );
}

const SOURCES = [{ value: 'ALL', label: 'All' }, { value: 'MOBILE', label: 'Mobile app' }, { value: 'WEB', label: 'Website' }, { value: 'SUPER_ADMIN_MANUAL', label: 'Marked by admin' }];
const ONE_DAY_STATUSES = ['ALL', 'PRESENT', 'LATE', 'HALF_DAY', 'NOT_MARKED', 'LEAVE', 'ABSENT'];
const PERIOD_STATUSES = ONE_DAY_STATUSES.filter((v) => v !== 'NOT_MARKED');

type RangeKey = 'week' | 'month' | 'last' | 'custom';
const RANGES: { value: RangeKey; label: string }[] = [{ value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'custom', label: 'Choose dates' }];
const rangeOf = (key: RangeKey) => {
  const end = today();
  const first = `${end.slice(0, 7)}-01`;
  if (key === 'week') return { from: addDays(end, -6), to: end };
  if (key === 'last') { const to = addDays(first, -1); return { from: `${to.slice(0, 7)}-01`, to }; }
  return { from: first, to: end };
};

/** Every filter of a list. For one day, `from` and `to` are the same. */
interface Filters { range: RangeKey; from: string; to: string; status: string; department: string; source: string }
const ANY = { status: 'ALL', department: 'ALL', source: 'ALL' };
const oneDay = (): Filters => ({ ...ANY, range: 'custom', from: today(), to: today() });
const lastWeek = (): Filters => ({ ...ANY, range: 'week', ...rangeOf('week') });
const activeCount = (f: Filters, dateChanged: boolean) => Number(dateChanged) + Number(f.status !== 'ALL') + Number(f.department !== 'ALL') + Number(f.source !== 'ALL');
const filterNote = (f: Filters) => [f.department !== 'ALL' && f.department, f.source !== 'ALL' && SOURCES.find((o) => o.value === f.source)?.label].filter(Boolean).join(' • ');

function FilterSheet({ value, reset, period, departments, onApply, onClose }: {
  value: Filters; reset: () => Filters; period?: boolean; departments: string[]; onApply: (f: Filters) => void; onClose: () => void;
}) {
  const { colors } = useTheme();
  const [f, setF] = useState(value);
  const [editing, setEditing] = useState<'from' | 'to'>('from');
  const set = (part: Partial<Filters>) => setF((old) => ({ ...old, ...part }));
  const yesterday = addDays(today(), -1);
  const [otherDay, setOtherDay] = useState(!period && value.from !== today() && value.from !== yesterday);
  const day = otherDay ? 'other' : f.from === today() ? 'today' : 'yesterday';

  const pickEnd = (d: string) => {
    if (editing === 'from') { set({ from: d, to: d > f.to ? d : f.to }); setEditing('to'); } else set({ to: d, from: d < f.from ? d : f.from });
  };
  const box = (key: 'from' | 'to', label: string) => (
    <TouchableOpacity onPress={() => setEditing(key)} accessibilityRole="button" accessibilityState={{ selected: editing === key }} style={{ flex: 1, padding: 12, borderRadius: 12, borderWidth: 1.5, borderColor: editing === key ? colors.primary : colors.border, backgroundColor: colors.card }}>
      <Text style={{ fontSize: 12, color: colors.textMid }}>{label}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, marginTop: 2 }}>{showDay(f[key])}</Text>
    </TouchableOpacity>
  );

  return (
    <Sheet visible title="Filter" onClose={onClose} footer={<><KitButton title="Reset" onPress={() => onApply(reset())} outline large /><KitButton title="Show records" onPress={() => onApply(f)} large flex /></>}>
      {period ? (
        <>
          <Pills label="Period" options={RANGES} selected={f.range} onPress={(range) => set(range === 'custom' ? { range } : { range, ...rangeOf(range) })} />
          {f.range === 'custom' && (
            <>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>{box('from', 'From')}{box('to', 'To')}</View>
              <MonthCalendar key={editing} value={f[editing]} max={today()} onPick={pickEnd} />
            </>
          )}
        </>
      ) : (
        <>
          <Pills
            label="Date"
            options={[{ value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: 'other', label: day === 'other' ? showDay(f.from) : 'Choose a date' }]}
            selected={day}
            onPress={(v) => { setOtherDay(v === 'other'); if (v !== 'other') { const d = v === 'today' ? today() : yesterday; set({ from: d, to: d }); } }}
          />
          {day === 'other' && <MonthCalendar value={f.from} max={today()} onPick={(d) => set({ from: d, to: d })} />}
        </>
      )}
      <Pills label="Status" options={(period ? PERIOD_STATUSES : ONE_DAY_STATUSES).map((v) => ({ value: v, label: v === 'ALL' ? 'All' : statusLabel(v) }))} selected={f.status} onPress={(status) => set({ status })} />
      <Pills label="Department" options={[{ value: 'ALL', label: 'All' }, ...departments.map((d) => ({ value: d, label: d }))]} selected={f.department} onPress={(department) => set({ department })} />
      {period && <Pills label="Recorded from" options={SOURCES} selected={f.source} onPress={(source) => set({ source })} />}
    </Sheet>
  );
}

/** One day: who came, who is late and who has not checked in. */
export function DailyTab() {
  const [f, setF] = useState(oneDay);
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [person, setPerson] = useState<AttendanceRow | null>(null);
  const [kpiHeight, setKpiHeight] = useState(0);
  const typed = useDebounced(search.trim());
  const date = f.from;
  const list = usePagedList<AttendanceRow>('/attendance/admin/today', {
    date, search: typed || undefined, status: f.status !== 'ALL' ? f.status : undefined, department: f.department !== 'ALL' ? f.department : undefined,
  }, 'records');

  const s = list.data?.summary;
  const came = s ? s.totalPresent + s.totalLate + s.totalHalfDay : 0;
  const isToday = date === today();
  const filtered = !!typed || activeCount(f, false) > 0;

  return (
    <View style={{ flex: 1 }}>
      <PagedFlatList
        list={list}
        jump={{ key: f.status, y: kpiHeight }}
        keyOf={(r) => r.employee_id}
        emptyText={filtered ? 'Nobody matches these filters.' : 'No employees found.'}
        renderItem={(r) => <PersonCard row={r} onPress={() => setPerson(r)} />}
        header={(
          <View>
            {s && (
              <View style={{ paddingBottom: 12 }} onLayout={(e) => setKpiHeight(e.nativeEvent.layout.height)}>
                <KpiPanel
                  title={`Came to work, ${isToday ? 'today' : showDay(date)}`}
                  main={`${came} of ${s.totalEmployees}`}
                  note={s.totalEmployees ? `${Math.round((came / s.totalEmployees) * 100)}% attendance` : undefined}
                  selected={f.status}
                  onSelect={(status) => setF({ ...f, status })}
                  items={[
                    { key: 'PRESENT', label: 'Present', count: s.totalPresent }, { key: 'LATE', label: 'Late', count: s.totalLate }, { key: 'HALF_DAY', label: 'Half day', count: s.totalHalfDay },
                    { key: 'NOT_MARKED', label: 'Not marked', count: s.totalNotMarked }, { key: 'LEAVE', label: 'Leave', count: s.totalLeave }, { key: 'ABSENT', label: 'Absent', count: s.totalAbsent || 0 },
                  ]}
                />
              </View>
            )}
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, ID or mobile" onFilter={() => setFilterOpen(true)} filterCount={activeCount(f, !isToday)} />
            {s && <ListTitle text={f.status === 'ALL' ? 'Employees' : statusLabel(f.status)} note={filterNote(f)} count={list.state === 'loading' ? undefined : list.total} onClear={filtered ? () => { setSearch(''); setF({ ...f, ...ANY }); } : undefined} />}
          </View>
        )}
      />
      {filterOpen && <FilterSheet value={f} reset={oneDay} departments={list.data?.departments || []} onClose={() => setFilterOpen(false)} onApply={(next) => { setF(next); setFilterOpen(false); }} />}
      {person && <PersonSheet key={person.employee_id} row={person} date={date} onClose={() => setPerson(null)} onChanged={list.reload} />}
    </View>
  );
}

// Pure-JS encoder: global.btoa is unreliable in Hermes
const toBase64 = (bytes: Uint8Array) => {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    parts.push(abc[a >> 2] + abc[((a & 3) << 4) | (b >> 4)] + (i + 1 < bytes.length ? abc[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < bytes.length ? abc[c & 63] : '='));
  }
  return parts.join('');
};

/** Any period, with working days nobody checked in counted as absent. */
export function RecordsTab() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const [f, setF] = useState(lastWeek);
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<'filter' | 'export' | null>(null);
  const [kpiHeight, setKpiHeight] = useState(0);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [person, setPerson] = useState<AttendanceRow | null>(null);
  const typed = useDebounced(search.trim());
  const params = useMemo(() => ({
    start_date: f.from, end_date: f.to, search: typed || undefined, status: f.status !== 'ALL' ? f.status : undefined,
    department: f.department !== 'ALL' ? f.department : undefined, source: f.source !== 'ALL' ? f.source : undefined,
  }), [f, typed]);
  const list = usePagedList<AttendanceRow>('/attendance/admin/reports', params, 'data');

  const s = list.data?.summary;
  const came = s ? s.present_count + s.late_count + s.half_day_count : 0;
  const filtered = !!typed || activeCount(f, false) > 0;

  const exportFile = async (format: 'xlsx' | 'csv') => {
    if (exporting) return;
    setExporting(format);
    try {
      const res = await apiClient.get('/attendance/admin/reports/export', { params: { ...params, format }, responseType: 'arraybuffer' });
      const uri = `${FileSystem.cacheDirectory}attendance-${f.from}-to-${f.to}.${format}`;
      await FileSystem.writeAsStringAsync(uri, toBase64(new Uint8Array(res.data as ArrayBuffer)), { encoding: FileSystem.EncodingType.Base64 });
      setSheet(null);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv', dialogTitle: 'Attendance report' });
      } else {
        Alert.alert('File saved', uri);
      }
    } catch {
      // The error arrives as raw bytes here, so its text cannot be shown
      Alert.alert('Could not export', 'Please try again. For a very long period, choose fewer days.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <PagedFlatList
        list={list}
        jump={{ key: f.status, y: kpiHeight }}
        keyOf={(r) => `${r.attendance_date}-${r.employee_id}`}
        emptyText={filtered ? 'No records match these filters.' : 'No attendance in this period.'}
        renderItem={(r, i) => (
          <View>
            {r.attendance_date !== list.rows[i - 1]?.attendance_date && <Text style={{ fontSize: 13, fontWeight: '800', color: colors.textMid, marginTop: i ? 8 : 0, marginBottom: 8 }}>{showDay(r.attendance_date || f.to)}</Text>}
            <PersonCard row={r} onPress={() => setPerson(r)} />
          </View>
        )}
        header={(
          <View>
            {s && (
              <View style={{ paddingBottom: 12 }} onLayout={(e) => setKpiHeight(e.nativeEvent.layout.height)}>
                <KpiPanel
                  title={f.from === f.to ? showDay(f.from) : `${showDay(f.from)} to ${showDay(f.to)}`}
                  main={s.total_records ? `${Math.round((came / s.total_records) * 100)}% attendance` : 'No records'}
                  note={`${s.total_working_duration} worked`}
                  selected={f.status}
                  onSelect={(status) => setF({ ...f, status })}
                  action={canExportData(user) && s.total_records > 0 ? (
                    <TouchableOpacity onPress={() => setSheet('export')} accessibilityRole="button" accessibilityLabel="Download report" style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }}>
                      <Icon name="download" size={19} color="#075985" />
                    </TouchableOpacity>
                  ) : undefined}
                  items={[
                    { key: 'ALL', label: 'All', count: s.total_records }, { key: 'PRESENT', label: 'Present', count: s.present_count }, { key: 'LATE', label: 'Late', count: s.late_count },
                    { key: 'HALF_DAY', label: 'Half day', count: s.half_day_count }, { key: 'LEAVE', label: 'Leave', count: s.leave_count }, { key: 'ABSENT', label: 'Absent', count: s.absent_count },
                  ]}
                />
              </View>
            )}
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, ID or mobile" onFilter={() => setSheet('filter')} filterCount={activeCount(f, f.range !== 'week')} />
            {s && <ListTitle text={f.status === 'ALL' ? 'Records' : statusLabel(f.status)} note={filterNote(f)} count={list.state === 'loading' ? undefined : list.total} onClear={filtered ? () => { setSearch(''); setF({ ...f, ...ANY }); } : undefined} />}
          </View>
        )}
      />
      {sheet === 'filter' && <FilterSheet value={f} reset={lastWeek} period departments={list.data?.departments || []} onClose={() => setSheet(null)} onApply={(next) => { setF(next); setSheet(null); }} />}
      {sheet === 'export' && (
        <Sheet visible title="Download report" onClose={() => setSheet(null)}>
          <Text style={{ fontSize: 13.5, lineHeight: 20, color: colors.textMid, marginBottom: 14 }}>{showDay(f.from)} to {showDay(f.to)}{filtered ? ', with the filters you have on.' : ', all employees.'}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <KitButton title="Excel" icon="download" onPress={() => exportFile('xlsx')} busy={exporting === 'xlsx'} disabled={!!exporting} large flex />
            <KitButton title="CSV" icon="download" onPress={() => exportFile('csv')} busy={exporting === 'csv'} disabled={!!exporting} outline large flex />
          </View>
        </Sheet>
      )}
      {person && <PersonSheet key={`${person.attendance_date}-${person.employee_id}`} row={person} date={person.attendance_date || f.to} onClose={() => setPerson(null)} onChanged={list.reload} />}
    </View>
  );
}

/** Employees cannot check in until their face photo is set up. */
export function FaceTab() {
  const { colors } = useTheme();
  const [status, setStatus] = useState<'MISSING' | 'VERIFIED'>('MISSING');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [sending, setSending] = useState('');
  const [counts, setCounts] = useState<{ MISSING: number; VERIFIED: number } | null>(null);
  const typed = useDebounced(search.trim());
  const list = usePagedList<any>('/attendance/enrollment/missing', { status, search: typed || undefined }, 'employees');

  // Both totals, whichever list is open; refreshed whenever the list is
  useEffect(() => {
    if (!list.data) return;
    let on = true;
    const total = (st: string) => apiClient.get('/attendance/enrollment/missing', { params: { status: st, page: 1, limit: 1 } }).then((r) => Number(r.data?.data?.pagination?.total || 0));
    Promise.all([total('MISSING'), total('VERIFIED')]).then(([MISSING, VERIFIED]) => { if (on) setCounts({ MISSING, VERIFIED }); }).catch(() => {});
    return () => { on = false; };
  }, [list.data]);

  const remind = async (emp: any) => {
    setSending(emp.id);
    try {
      await apiClient.post('/attendance/enrollment/reminder', { employee_id: emp.id, message: 'Please complete your face verification enrollment.' });
      Alert.alert('Reminder sent', `${emp.full_name} was asked to set up their face.`);
      list.reload();
    } catch (e) {
      Alert.alert('Reminder not sent', apiError(e, 'Please try again.'));
    } finally {
      setSending('');
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <PagedFlatList
        list={list}
        keyOf={(e) => e.id}
        emptyText={typed ? 'Nobody matches your search.' : status === 'MISSING' ? 'Everyone has set up their face.' : 'Nobody has set up their face yet.'}
        header={(
          <View>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textMid, marginBottom: 12 }}>Employees check in with their face. Set it up for them here, or send a reminder.</Text>
            {counts ? (
              <View style={{ paddingBottom: 12 }}>
                <KpiPanel
                  title="Face set up"
                  main={`${counts.VERIFIED} of ${counts.VERIFIED + counts.MISSING}`}
                  selected={status}
                  onSelect={(key) => { if (key !== 'ALL') setStatus(key as 'MISSING' | 'VERIFIED'); }}
                  items={[{ key: 'MISSING', label: 'Not set up', count: counts.MISSING }, { key: 'VERIFIED', label: 'Set up', count: counts.VERIFIED }]}
                />
              </View>
            ) : <Pills options={[{ value: 'MISSING', label: 'Not set up' }, { value: 'VERIFIED', label: 'Set up' }] as const} selected={status} onPress={setStatus} />}
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, ID or mobile" />
            {list.data && <ListTitle text={status === 'MISSING' ? 'Not set up' : 'Set up'} count={list.state === 'loading' ? undefined : list.total} />}
          </View>
        )}
        renderItem={(emp) => (
          <View style={{ backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <Avatar name={emp.full_name} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{emp.full_name}</Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{[emp.employee_code, emp.designation || emp.department].filter(Boolean).join(' • ')}</Text>
                {status === 'MISSING' && !!emp.latest_reminder_sent_at && <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>Last reminder: {showDay(istDay(emp.latest_reminder_sent_at))}</Text>}
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <KitButton title={status === 'MISSING' ? 'Set up face' : 'View or change'} icon={status === 'MISSING' ? 'camera' : 'user'} onPress={() => setSelected(emp)} outline={status !== 'MISSING'} flex />
              {status === 'MISSING' && <KitButton title="Remind" icon="bell" onPress={() => remind(emp)} busy={sending === emp.id} disabled={!!sending} outline flex />}
            </View>
          </View>
        )}
      />
      <BiometricManagementModal visible={!!selected} onClose={() => setSelected(null)} employee={selected} onUpdated={list.reload} />
    </View>
  );
}

/** Offices employees can check in from. */
export function OfficesTab() {
  const { colors, isDark } = useTheme();
  const [offices, setOffices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get('/attendance/admin/buildings');
      setOffices(Array.isArray(res.data?.data) ? res.data.data : []);
      setError('');
    } catch (e) {
      setError(apiError(e, 'Could not load the offices. Please try again.'));
    }
    setLoading(false);
    setRefreshing(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = (o: any) => Alert.alert('Delete this office?', `Employees will no longer be able to check in at ${o.name}.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await apiClient.delete(`/attendance/admin/buildings/${o.id}`); load(); } catch (e) { Alert.alert('Not deleted', apiError(e, 'Please try again.')); }
    } },
  ]);

  const green = isDark ? '#4ADE80' : '#15803D';
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={error ? [] : offices}
        keyExtractor={(o) => String(o.id)}
        contentContainerStyle={LIST_STYLE}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={[colors.primary]} tintColor={colors.primary} />}
        ListHeaderComponent={(
          <View style={{ marginBottom: 12, gap: 12 }}>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textMid }}>Employees must be inside one of these offices to check in, unless you skip the location check for them.</Text>
            <KitButton title="Add office" icon="plus" onPress={() => setEditing({})} />
          </View>
        )}
        ListEmptyComponent={<ListState loading={loading} error={error} empty emptyText="No offices added yet." onRetry={() => { setLoading(true); setError(''); load(); }} />}
        renderItem={({ item: o }) => {
          const inUse = o.is_active !== false;
          return (
            <View style={{ backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 10, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{o.name}</Text>
                  <Text style={{ fontSize: 12.5, color: colors.textMid, marginTop: 2 }}>{o.address || 'No address'}</Text>
                  <Text style={{ fontSize: 12.5, color: colors.textMid, marginTop: 2 }}>{o.tolerance_meters ?? 35} m extra distance allowed</Text>
                </View>
                <Text style={{ fontSize: 12, fontWeight: '800', color: inUse ? green : colors.textMid }}>{inUse ? 'In use' : 'Not in use'}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <KitButton title="Edit" icon="edit-2" onPress={() => setEditing(o)} outline flex />
                <KitButton title="Delete" icon="trash" onPress={() => remove(o)} color={colors.error} outline flex />
              </View>
            </View>
          );
        }}
      />
      {editing && <OfficeSheet office={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </View>
  );
}
