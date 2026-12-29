import React, { useEffect, useState } from 'react';
import { Alert, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { Icon } from '../Icon';
import { apiError, Field, KitButton, Pills, Sheet } from '../ScreenKit';
import { addDays, AttendanceRow, clock24, istDay, MonthCalendar, showDay, showTime, SOURCE_LABEL, StatusPill, today, worked } from './attendanceKit';

const MARK_STATUS = [
  { value: 'PRESENT', label: 'Present' }, { value: 'LATE', label: 'Late' }, { value: 'HALF_DAY', label: 'Half day' }, { value: 'LEAVE', label: 'Leave' }, { value: 'ABSENT', label: 'Absent' },
] as const;
const SHIFTS = [{ value: 'FULL_TIME', label: 'Full time' }, { value: 'PART_TIME', label: 'Part time (evening)' }] as const;
const DURATIONS = [{ value: 0, label: '1 day' }, { value: 6, label: '7 days' }, { value: 29, label: '30 days' }, { value: 730, label: '2 years' }];
const isTime = (v: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(v);

function ToggleRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{label}</Text>
        {!!hint && <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 1 }}>{hint}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.border }} accessibilityLabel={label} />
    </View>
  );
}

function ErrorLine({ text }: { text: string }) {
  const { colors } = useTheme();
  return text ? <Text style={{ fontSize: 13, fontWeight: '600', color: colors.error, marginBottom: 10 }}>{text}</Text> : null;
}

/** Everything a Super Admin can do for one person on one day. */
export function PersonSheet({ row, date, onClose, onChanged }: { row: AttendanceRow; date: string; onClose: () => void; onChanged: () => void }) {
  const { colors } = useTheme();
  const [view, setView] = useState<'details' | 'mark' | 'exempt'>('details');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const recorded = MARK_STATUS.some((s) => s.value === row.attendance_status) ? (row.attendance_status as (typeof MARK_STATUS)[number]['value']) : 'PRESENT';
  const [status, setStatus] = useState(recorded);
  const [shift, setShift] = useState<'FULL_TIME' | 'PART_TIME'>(row.attendance_type === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME');
  const [checkIn, setCheckIn] = useState(clock24(row.check_in_time) || '09:30');
  const [checkOut, setCheckOut] = useState(clock24(row.check_out_time));
  const [remarks, setRemarks] = useState('');

  const [active, setActive] = useState<any>(null);
  const [skipLocation, setSkipLocation] = useState(true);
  const [skipFace, setSkipFace] = useState(false);
  const [start, setStart] = useState(date > today() ? date : today());
  const [days, setDays] = useState(0);
  const [pickStart, setPickStart] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    let open = true;
    apiClient.get(`/attendance/admin/employee/${row.employee_id}/exemption`)
      .then((res) => { if (open && res.data?.data?.hasBypass) setActive(res.data.data); })
      .catch(() => {}); // only extra information; the form works without it
    return () => { open = false; };
  }, [row.employee_id]);

  const go = (next: typeof view) => { setError(''); setView(next); };
  const save = async (url: string, body: object, done: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiClient.post(url, body);
      onClose();
      onChanged();
      Alert.alert('Done', res.data?.message || done);
    } catch (e) {
      setError(apiError(e, 'Could not save. Please try again.'));
      setBusy(false);
    }
  };

  const mark = () => {
    if (!isTime(checkIn) || (checkOut && !isTime(checkOut))) return setError('Enter times like 09:30 or 18:45.');
    if (checkOut && checkOut.padStart(5, '0') <= checkIn.padStart(5, '0')) return setError('Check-out must be later than check-in.');
    save('/attendance/admin/manual-mark', {
      employeeId: row.employee_id, date, status, attendanceType: shift,
      checkInTime: checkIn.padStart(5, '0'), checkOutTime: checkOut ? checkOut.padStart(5, '0') : null,
      remarks: remarks.trim() || 'Manual attendance marked by Super Admin',
    }, 'Attendance marked.');
  };
  const exempt = () => {
    if (!skipLocation && !skipFace) return setError('Switch on at least one check to skip.');
    save(`/attendance/admin/employee/${row.employee_id}/exemption`, {
      bypassLocation: skipLocation, bypassFace: skipFace, startDate: start, endDate: addDays(start, days),
      bypassReason: reason.trim() || 'Super Admin verification exemption',
    }, 'Exemption saved.');
  };
  const reopen = () => Alert.alert('Reopen the day?', `This removes ${row.full_name}'s check-out on ${showDay(date)} so they can check out again.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Reopen', onPress: () => save('/attendance/admin/re-attendance', { employeeId: row.employee_id, date, mode: 'RESET_CHECKOUT' }, 'The day is open again.') },
  ]);

  const line = (label: string, value?: string | null) => !!value && (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text style={{ fontSize: 13, color: colors.textMid }}>{label}</Text>
      <Text style={{ flexShrink: 1, textAlign: 'right', fontSize: 13, fontWeight: '700', color: colors.text }}>{value}</Text>
    </View>
  );
  const action = (icon: string, title: string, hint: string, onPress: () => void) => (
    <TouchableOpacity onPress={onPress} disabled={busy} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, marginTop: 10 }}>
      <View style={{ width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}><Icon name={icon} size={18} color={colors.primary} /></View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{title}</Text>
        <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 1 }}>{hint}</Text>
      </View>
      <Icon name="chevron-right" size={16} color={colors.textLight} />
    </TouchableOpacity>
  );

  const away = status === 'LEAVE' || status === 'ABSENT';
  const footer = view === 'details' ? undefined : (
    <>
      <KitButton title="Back" onPress={() => go('details')} outline large disabled={busy} />
      <KitButton title={view === 'mark' ? 'Save attendance' : 'Allow'} onPress={view === 'mark' ? mark : exempt} busy={busy} large flex />
    </>
  );
  return (
    <Sheet visible title={view === 'details' ? row.full_name : view === 'mark' ? 'Mark attendance' : 'Skip location or face check'} onClose={onClose} footer={footer}>
      {view === 'details' ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: colors.text }}>{showDay(date)}</Text>
            <StatusPill status={row.attendance_status} />
          </View>
          {line('Employee ID', row.employee_code)}
          {line('Role', [row.designation, row.department].filter(Boolean).join(', '))}
          {!!row.check_in_time && line('Check-in', showTime(row.check_in_time))}
          {!!row.check_out_time && line('Check-out', showTime(row.check_out_time))}
          {line('Worked', worked(row))}
          {!!row.attendance_id && line('Recorded from', SOURCE_LABEL[row.source || ''] || row.source)}
          {!!row.total_tasks && line('Tasks done', `${row.completed_tasks || 0} of ${row.total_tasks}`)}
          {active && line('Exemption', `${[active.bypassLocation && 'Location', active.bypassFace && 'Face'].filter(Boolean).join(' and ')} check skipped until ${showDay(istDay(active.endDate))}`)}
          {action('edit-2', row.attendance_id ? 'Change attendance' : 'Mark attendance', 'Set the status and the times yourself', () => go('mark'))}
          {!!row.check_out_time && action('redo', 'Reopen the day', 'Use this when they checked out by mistake', reopen)}
          {action('shield', 'Skip location or face check', 'For field work or a phone problem', () => go('exempt'))}
          <View style={{ height: 10 }} />
        </>
      ) : view === 'mark' ? (
        <>
          <Text style={{ fontSize: 13, color: colors.textMid, marginBottom: 12 }}>{row.full_name}, {showDay(date)}</Text>
          <Pills label="Status" options={MARK_STATUS} selected={status} onPress={setStatus} />
          {!away && (
            <>
              <Pills label="Shift" options={SHIFTS} selected={shift} onPress={setShift} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><Field label="Check-in (24-hour)" value={checkIn} onChange={(v) => { setCheckIn(v); setError(''); }} placeholder="09:30" keyboard="numbers-and-punctuation" maxLength={5} /></View>
                <View style={{ flex: 1 }}><Field label="Check-out (optional)" value={checkOut} onChange={(v) => { setCheckOut(v); setError(''); }} placeholder="18:30" keyboard="numbers-and-punctuation" maxLength={5} /></View>
              </View>
            </>
          )}
          <Field label="Reason (optional)" value={remarks} onChange={setRemarks} placeholder="For example: phone was not working" multiline maxLength={300} caps="sentences" />
        </>
      ) : (
        <>
          <Text style={{ fontSize: 13, color: colors.textMid, marginBottom: 6 }}>{row.full_name} can check in without the checks you switch on here.{active ? ' This replaces the exemption they have now.' : ''}</Text>
          <ToggleRow label="Skip location check" hint="Can check in away from the office" value={skipLocation} onChange={(v) => { setSkipLocation(v); setError(''); }} />
          <ToggleRow label="Skip face check" hint="Can check in without a face photo" value={skipFace} onChange={(v) => { setSkipFace(v); setError(''); }} />
          <TouchableOpacity onPress={() => setPickStart((v) => !v)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, marginBottom: 4 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Starts</Text>
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary }}>{showDay(start)}</Text>
          </TouchableOpacity>
          {pickStart && <MonthCalendar value={start} min={today()} onPick={(d) => { setStart(d); setPickStart(false); }} />}
          <Pills label="For how long" options={DURATIONS.map((d) => ({ value: String(d.value), label: d.label }))} selected={String(days)} onPress={(v) => setDays(Number(v))} />
          <Text style={{ fontSize: 12.5, color: colors.textMid, marginBottom: 12 }}>Last day: {showDay(addDays(start, days))}</Text>
          <Field label="Reason (optional)" value={reason} onChange={setReason} placeholder="For example: client visit" multiline maxLength={300} caps="sentences" />
        </>
      )}
      <ErrorLine text={error} />
    </Sheet>
  );
}

/** An office and the boundary employees must be inside to check in. */
export function OfficeSheet({ office, onClose, onSaved }: { office: any; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(office?.name || '');
  const [code, setCode] = useState(office?.code || '');
  const [address, setAddress] = useState(office?.address || '');
  const [tolerance, setTolerance] = useState(String(office?.tolerance_meters ?? 35));
  const [points, setPoints] = useState(Array.isArray(office?.polygon_coordinates) ? office.polygon_coordinates.map((c: number[]) => `${c[0]}, ${c[1]}`).join('\n') : '');
  const [open, setOpen] = useState(office?.is_active !== false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const lines = points.split('\n').map((l: string) => l.trim()).filter(Boolean);
    const coords: number[][] = lines.map((l: string) => l.split(',').map((s) => Number(s.trim())));
    const wrong = coords.findIndex((c) => c.length !== 2 || c.some((n) => !Number.isFinite(n)) || Math.abs(c[0]) > 90 || Math.abs(c[1]) > 180);
    const metres = Number(tolerance);
    if (!name.trim()) return setError('Enter the office name.');
    if (wrong >= 0) return setError(`Corner ${wrong + 1} is not right. Write it like 18.619827, 73.874738`);
    if (coords.length < 3) return setError('Add at least 3 corners.');
    if (!tolerance.trim() || !Number.isFinite(metres) || metres < 0) return setError('Enter the extra distance in metres.');
    setBusy(true);
    setError('');
    const body = { name: name.trim(), code: (code || name).trim().toUpperCase().replace(/[^A-Z0-9]/g, '_'), address: address.trim(), tolerance_meters: metres, polygon_coordinates: coords, is_active: open };
    try {
      if (office?.id) await apiClient.put(`/attendance/admin/buildings/${office.id}`, body);
      else await apiClient.post('/attendance/admin/buildings', body);
      onSaved();
    } catch (e) {
      setError(apiError(e, 'Could not save the office. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <Sheet visible title={office?.id ? 'Edit office' : 'Add office'} onClose={onClose} footer={<KitButton title="Save office" onPress={submit} busy={busy} large flex />}>
      <Field label="Office name" value={name} onChange={setName} placeholder="Main Office, Pune" caps="words" />
      <Field label="Address" value={address} onChange={setAddress} placeholder="Pune, Maharashtra" caps="words" />
      <Field label="Short code (optional)" value={code} onChange={setCode} placeholder="MAIN_OFFICE" caps="characters" hint="Made from the name when left empty" />
      <Field label="Extra distance allowed (metres)" value={tolerance} onChange={setTolerance} keyboard="numeric" />
      <Field label="Office corners" value={points} onChange={setPoints} multiline placeholder={'18.619827, 73.874738\n18.619801, 73.874805\n18.619737, 73.874833'} hint="One corner per line as latitude, longitude. At least 3." />
      <ToggleRow label="In use" hint="Employees can check in at this office" value={open} onChange={setOpen} />
      <ErrorLine text={error} />
    </Sheet>
  );
}
