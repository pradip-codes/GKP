import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { isSuperAdminPanelRole } from '../../utils/subAdminUtils';
import { Icon } from '../Icon';

/** Dates, colours and small blocks shared by the Super Admin attendance tabs. */

export interface AttendanceRow {
  attendance_id: string | null;
  employee_id: string;
  employee_code?: string;
  full_name: string;
  department?: string;
  designation?: string;
  attendance_date?: string | null;
  attendance_status: string;
  attendance_type?: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  source?: string | null;
  is_re_attendance?: boolean;
  total_tasks?: number;
  completed_tasks?: number;
}

// Attendance days are Indian days, whatever the phone's own clock is set to
const IST = 5.5 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const istDay = (v: string | number | Date) => new Date(new Date(v).getTime() + IST).toISOString().slice(0, 10);
export const today = () => istDay(Date.now());
export const addDays = (iso: string, n: number) => new Date(utc(iso).getTime() + n * 86400000).toISOString().slice(0, 10);
export const showDay = (iso: string) => { const d = utc(iso); return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** 24-hour "HH:MM", the form the server accepts */
export const clock24 = (v?: string | null) => (v ? new Date(new Date(v).getTime() + IST).toISOString().slice(11, 16) : '');
export const showTime = (v?: string | null) => {
  if (!v) return '--:--';
  const [h, m] = clock24(v).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const worked = (row: AttendanceRow) => {
  if (!row.check_in_time || !row.check_out_time) return '';
  const mins = Math.round((new Date(row.check_out_time).getTime() - new Date(row.check_in_time).getTime()) / 60000);
  return mins < 0 ? '' : `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
};

const STATUS_LABEL: Record<string, string> = {
  PRESENT: 'Present', FULL_TIME: 'Present', PART_TIME: 'Part time', LATE: 'Late', HALF_DAY: 'Half day', LEAVE: 'Leave', ABSENT: 'Absent', NOT_MARKED: 'Not marked',
};
export const statusLabel = (s?: string) => STATUS_LABEL[s || ''] || String(s || 'Not marked').replace(/_/g, ' ');
export const SOURCE_LABEL: Record<string, string> = {
  MOBILE: 'Mobile app', WEB: 'Website', SUPER_ADMIN_MANUAL: 'Marked by admin', ADMIN_MANUAL: 'Marked by admin', SYSTEM: 'No check-in',
};

export function useStatusColor() {
  const { colors, isDark } = useTheme();
  return (s?: string) => {
    switch (s) {
      case 'PRESENT': case 'FULL_TIME': case 'PART_TIME': return isDark ? '#4ADE80' : '#15803D';
      case 'LATE': return isDark ? '#FBBF24' : '#B45309';
      case 'HALF_DAY': return isDark ? '#C4B5FD' : '#7C3AED';
      case 'LEAVE': return colors.primary;
      case 'ABSENT': return isDark ? '#F87171' : '#DC2626';
      default: return isDark ? '#94A3B8' : '#64748B';
    }
  };
}

export function StatusPill({ status }: { status?: string }) {
  const color = useStatusColor()(status);
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: `${color}1F` }}>
      <Text style={{ fontSize: 11.5, fontWeight: '800', color }}>{statusLabel(status)}</Text>
    </View>
  );
}

export function Avatar({ name, color }: { name?: string; color: string }) {
  const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}1F` }}>
      <Text style={{ fontSize: 14, fontWeight: '800', color }}>{initials}</Text>
    </View>
  );
}

/** One person's day. The whole card opens the actions. */
export function PersonCard({ row, onPress }: { row: AttendanceRow; onPress: () => void }) {
  const { colors } = useTheme();
  const color = useStatusColor()(row.attendance_status);
  const time = (label: string, value: string) => (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 11, color: colors.textMid }}>{label}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text, marginTop: 1 }}>{value}</Text>
    </View>
  );
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`${row.full_name}, ${statusLabel(row.attendance_status)}. Open actions`}
      style={{ backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 10 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Avatar name={row.full_name} color={color} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{row.full_name}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{[row.employee_code, row.designation || row.department].filter(Boolean).join(' • ')}</Text>
        </View>
        <StatusPill status={row.attendance_status} />
        <Icon name="chevron-right" size={16} color={colors.textLight} />
      </View>
      {!!row.check_in_time && !['LEAVE', 'ABSENT'].includes(row.attendance_status) && (
        <View style={{ flexDirection: 'row', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
          {time('Check-in', showTime(row.check_in_time))}
          {time('Check-out', showTime(row.check_out_time))}
          {time('Worked', worked(row) || (row.check_out_time ? '--' : 'Not out yet'))}
        </View>
      )}
    </TouchableOpacity>
  );
}

export interface KpiItem { key: string; label: string; count: number | string; hint?: string; fixed?: boolean }

/**
 * A page's numbers at a glance, in the wallet card's look. With onSelect, tapping a number shows only
 * those records; an item marked fixed is only for reading.
 */
export function KpiPanel({ title, main, note, items, selected, onSelect, action, perRow = 3 }: {
  title: string; main: number | string; note?: string; items: KpiItem[]; selected?: string; onSelect?: (key: string) => void; action?: React.ReactNode; perRow?: number;
}) {
  const { userRole } = useAuth();
  // Sky blue for the Super Admin panel, orange for the Admin and HR panels
  const base = isSuperAdminPanelRole(userRole) ? '#0369A1' : '#C2410C';
  const soft = 'rgba(255,255,255,0.88)';
  const rows = Array.from({ length: Math.ceil(items.length / perRow) }, (_, i) => items.slice(i * perRow, (i + 1) * perRow));
  return (
    <View style={{ backgroundColor: base, borderRadius: 24, padding: 18, paddingBottom: rows.length ? 12 : 18, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -70, top: -90, backgroundColor: 'rgba(255,255,255,0.09)' }} />
      <View style={{ position: 'absolute', width: 120, height: 120, borderRadius: 60, right: 60, top: 60, backgroundColor: 'rgba(255,255,255,0.06)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: soft }}>{title}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 30, lineHeight: 38, fontWeight: '800', color: '#FFFFFF', marginTop: 2 }}>{main}</Text>
          {!!note && <Text style={{ fontSize: 12.5, fontWeight: '600', color: soft }}>{note}</Text>}
        </View>
        {action}
      </View>
      {rows.map((row, r) => (
        <View key={row[0].key} style={{ flexDirection: 'row', gap: 6, marginTop: r ? 6 : 12, paddingTop: r ? 6 : 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.22)' }}>
          {row.map((i) => {
            const on = !!onSelect && selected === i.key;
            const box = { flex: 1, minHeight: 50, borderRadius: 12, paddingVertical: 6, paddingHorizontal: 8, backgroundColor: on ? '#FFFFFF' : 'transparent' };
            const body = (
              <>
                <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 18, fontWeight: '800', color: on ? base : '#FFFFFF' }}>{i.count}</Text>
                <Text numberOfLines={2} style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: on ? base : soft }}>{i.label}</Text>
                {!!i.hint && <Text numberOfLines={2} style={{ fontSize: 11, color: on ? base : soft, marginTop: 1 }}>{i.hint}</Text>}
              </>
            );
            const label = `${i.label}: ${i.count}`;
            if (!onSelect || i.fixed) return <View key={i.key} accessible accessibilityLabel={label} style={box}>{body}</View>;
            return (
              <TouchableOpacity key={i.key} onPress={() => onSelect(on ? 'ALL' : i.key)} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} style={box}>
                {body}
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** A month to pick one day from. Days outside min / max cannot be picked. */
export function MonthCalendar({ value, min, max, onPick }: { value: string; min?: string; max?: string; onPick: (iso: string) => void }) {
  const { colors } = useTheme();
  const [month, setMonth] = useState(value.slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const move = (n: number) => setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  const blanks = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const nav = (icon: string, n: number, off: boolean) => (
    <TouchableOpacity onPress={() => move(n)} disabled={off} hitSlop={8} accessibilityRole="button" accessibilityLabel={n < 0 ? 'Previous month' : 'Next month'} style={{ padding: 8, opacity: off ? 0.3 : 1 }}>
      <Icon name={icon} size={20} color={colors.text} />
    </TouchableOpacity>
  );
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        {nav('chevron-left', -1, !!min && month <= min.slice(0, 7))}
        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{MONTHS[m - 1]} {y}</Text>
        {nav('chevron-right', 1, !!max && month >= max.slice(0, 7))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {DAYS.map((d) => <Text key={d} style={{ width: '14.28%', textAlign: 'center', fontSize: 11, fontWeight: '700', color: colors.textMid, marginBottom: 4 }}>{d}</Text>)}
        {Array.from({ length: blanks }, (_, i) => <View key={`b${i}`} style={{ width: '14.28%' }} />)}
        {Array.from({ length: count }, (_, i) => {
          const iso = `${month}-${String(i + 1).padStart(2, '0')}`;
          const off = (!!min && iso < min) || (!!max && iso > max);
          const on = iso === value;
          return (
            <TouchableOpacity key={iso} disabled={off} onPress={() => onPick(iso)} accessibilityRole="button" accessibilityLabel={showDay(iso)} accessibilityState={{ selected: on, disabled: off }} style={{ width: '14.28%', height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.primary : 'transparent' }}>
                <Text style={{ fontSize: 14, fontWeight: on ? '800' : '600', color: on ? '#fff' : colors.text, opacity: off ? 0.3 : 1 }}>{i + 1}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}
