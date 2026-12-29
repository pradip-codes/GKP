import React, { useEffect, useState } from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Avatar, KpiPanel } from './attendance/attendanceKit';
import { Icon } from './Icon';
import { PagedFlatList, SearchBar, useDebounced, usePagedList } from './PagedList';
import { KitButton, Pills, Sheet } from './ScreenKit';

const pills = (all: string, values: readonly (readonly [string, string])[]) => [{ value: '', label: all }, ...values.map(([value, label]) => ({ value, label }))];
const DESIGNATIONS = pills('All', [
  ['Branch Head', 'Branch Head'], ['Senior Manager', 'Senior Manager'], ['Manager', 'Manager'], ['TL', 'Team Leader'], ['TC', 'Telecaller'],
  ...['KYC Operator', 'QD Operator', 'Remark Operator', 'Final Status Operator', 'Card Activation Operator', 'Querable Operator', 'Physical Curable Operator', 'Digital Curable Operator',
    'Email Curable Operator', 'PAN Checker', 'Administrative Operator', 'Administrative Sales Executive'].map((d) => [d, d] as const),
]);
const STATUSES = pills('All', [['ACTIVE', 'Active'], ['ONBOARDING', 'Onboarding'], ['INACTIVE', 'Inactive']]);
const FACES = pills('All', [['VERIFIED', 'Verified'], ['MISSING', 'Missing'], ['PENDING', 'Pending'], ['REVOKED', 'Revoked']]);

/** Same rule as the website: a stopped account counts as deactivated whatever else it says. */
const accountStatus = (e: any): 'Active' | 'Pending' | 'Deactivated' => {
  const states = [e.employee_status, e.activation_status, e.status].map((v) => String(v || '').toUpperCase());
  if (e.is_active === false || states.some((v) => v === 'INACTIVE' || v === 'SUSPENDED')) return 'Deactivated';
  return states[0] === 'ACTIVE' || states[1] === 'APPROVED' ? 'Active' : 'Pending';
};

export interface EmployeeActions {
  open: (emp: any) => void;
  hierarchy: (emp: any) => void;
  banks: (emp: any) => void;
  bonus: (emp: any) => void;
  activate: (id: string, name: string) => void;
  remove: (id: string, name: string) => void;
  /** Missing when this account may not download files */
  letter?: (id: string) => void;
}

/** Counts that filter the list, search, and one short card per employee. `version` changes when something was saved. */
export function EmployeeListTab({ stats, version, actions, onRefresh }: { stats: any; version: number; actions: EmployeeActions; onRefresh: () => void }) {
  const { colors, isDark } = useTheme();
  const [kpi, setKpi] = useState('');
  const [designation, setDesignation] = useState('');
  const [status, setStatus] = useState('');
  const [face, setFace] = useState('');
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<any>(null);
  const typed = useDebounced(search.trim());
  const base = usePagedList<any>('/employees', { search: typed || undefined, kpi: kpi || undefined, designation: designation || undefined, status: status || undefined, face_status: face || undefined });
  const list = { ...base, reload: () => { onRefresh(); return base.reload(); } };

  const { reload } = base;
  useEffect(() => {
    if (version) reload();
    // Only a save reloads here; filters reload inside usePagedList
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const amber = isDark ? '#FBBF24' : '#B45309';
  const red = isDark ? '#F87171' : '#DC2626';
  const green = isDark ? '#4ADE80' : '#15803D';
  const kpis = [
    { key: 'active', label: 'Active employees', count: stats?.kpi_active ?? '--' },
    { key: 'attendance_active', label: 'Attendance active', count: stats?.kpi_attendance_active ?? '--' },
    { key: 'kyc_pending', label: 'KYC pending', count: stats?.kpi_kyc_pending ?? '--' },
    { key: 'face_missing', label: 'Face missing', count: stats?.kpi_face_missing ?? '--' },
  ];
  const filterCount = [designation, status, face].filter(Boolean).length;
  const filtered = !!typed || !!kpi || filterCount > 0;
  const clear = () => { setSearch(''); setKpi(''); setDesignation(''); setStatus(''); setFace(''); };

  const pick = (run: () => void) => () => { setMenuFor(null); run(); };
  const menu: [string, string, () => void, string?][] = menuFor ? [
    ['eye', 'View full profile', () => actions.open(menuFor)],
    ...(accountStatus(menuFor) === 'Active' ? [] : [['check', 'Activate employee', () => actions.activate(menuFor.id, menuFor.full_name), green] as [string, string, () => void, string]]),
    ['people', 'Set manager and team', () => actions.hierarchy(menuFor)],
    ['business', 'Departments and banks', () => actions.banks(menuFor)],
    ['trophy', 'Bonus target', () => actions.bonus(menuFor)],
    ...(actions.letter ? [['document', 'Appointment letter', () => actions.letter?.(menuFor.id)] as [string, string, () => void]] : []),
    ['trash', 'Delete employee', () => actions.remove(menuFor.id, menuFor.full_name), red],
  ] : [];

  return (
    <View style={{ flex: 1 }}>
      <PagedFlatList
        list={list}
        keyOf={(e) => String(e.id)}
        emptyText={filtered ? 'Nobody matches these filters.' : 'No employees yet.'}
        header={(
          <View>
            <KpiPanel title="Total employees" main={stats ? String(stats.total_employees ?? 0) : '--'} items={kpis} selected={kpi} onSelect={(key) => setKpi(key === 'ALL' ? '' : key)} perRow={2} />
            <View style={{ height: 12 }} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, ID or mobile" onFilter={() => setFilterOpen(true)} filterCount={filterCount} />
            {filtered && list.state !== 'loading' && !list.error && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
                <Text style={{ fontSize: 13, color: colors.textMid }}>{list.total} found</Text>
                <TouchableOpacity onPress={clear} hitSlop={10} accessibilityRole="button">
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>Clear filters</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
        renderItem={(e) => {
          const account = accountStatus(e);
          const kycDone = ['VERIFIED', 'APPROVED'].includes(String(e.overall_verification_status || e.kyc_status || '').toUpperCase());
          const todo = [!kycDone && 'KYC pending', e.face_enrolled === false && 'Face not set up'].filter(Boolean).join(' • ');
          const color = account === 'Active' ? green : account === 'Pending' ? amber : red;
          return (
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 10 }}>
              <TouchableOpacity onPress={() => actions.open(e)} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={`Open ${e.full_name}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, paddingRight: 0 }}>
                {/^https?:/.test(e.profile_photo_url || '') ? <Image source={{ uri: e.profile_photo_url }} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.border }} /> : <Avatar name={e.full_name} color={colors.primary} />}
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{e.full_name}</Text>
                  <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{[e.employee_id, e.designation].filter(Boolean).join(' • ')}</Text>
                  {!!e.mobile_number && <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{e.mobile_number}</Text>}
                  {!!todo && <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '600', color: amber, marginTop: 2 }}>{todo}</Text>}
                </View>
                <Text style={{ fontSize: 12, fontWeight: '800', color }}>{account}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setMenuFor(e)} accessibilityRole="button" accessibilityLabel={`More actions for ${e.full_name}`} style={{ width: 44, height: 56, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="ellipsis-v" size={18} color={colors.textMid} />
              </TouchableOpacity>
            </View>
          );
        }}
      />

      {filterOpen && (
        <Sheet visible title="Filter" onClose={() => setFilterOpen(false)} footer={<><KitButton title="Reset" onPress={() => { setDesignation(''); setStatus(''); setFace(''); }} outline large /><KitButton title="Show employees" onPress={() => setFilterOpen(false)} large flex /></>}>
          <Pills label="Status" options={STATUSES} selected={status} onPress={setStatus} />
          <Pills label="Face verification" options={FACES} selected={face} onPress={setFace} />
          <Pills label="Designation" options={DESIGNATIONS} selected={designation} onPress={setDesignation} />
        </Sheet>
      )}
      {menuFor && (
        <Sheet visible title={menuFor.full_name} onClose={() => setMenuFor(null)} footer={<KitButton title="Close" onPress={() => setMenuFor(null)} outline large flex />}>
          {menu.map(([icon, label, run, color]) => (
            <TouchableOpacity key={label} onPress={pick(run)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Icon name={icon} size={19} color={color || colors.primary} />
              <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: color || colors.text }}>{label}</Text>
            </TouchableOpacity>
          ))}
        </Sheet>
      )}
    </View>
  );
}
