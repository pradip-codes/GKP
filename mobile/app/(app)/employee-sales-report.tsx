import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Image, RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { apiError, Field, KitButton, ListState, Pills, Sheet } from '../../components/ScreenKit';
import { spacing } from '../../theme/spacing';
import apiClient from '../../services/api';
import { resolveMediaUrl } from '../../services/messenger.service';
import { buildCsvString, exportCsvFile } from '../../utils/csvExport';

type Status = 'Submitted' | 'Reviewed' | 'Rejected';
type Period = 'all' | 'today' | 'week' | 'month';
interface BankSale { bank_id: string; bank_name: string; cards: string }
interface Photo { uri: string; name: string; type: string }

const STATUSES: Status[] = ['Submitted', 'Reviewed', 'Rejected'];
const STATUS_FILTERS = [{ value: '', label: 'All' }, ...STATUSES.map((s) => ({ value: s as string, label: s as string }))];
const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All time' }, { value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'This month' },
];

/** Midnight of a day on the phone's own clock, so an early morning report does not get yesterday's date. */
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const showDate = (v?: string | Date) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const cardsText = (n: any) => `${Number(n) || 0} ${Number(n) === 1 ? 'card' : 'cards'}`;

const inPeriod = (value: string, period: Period) => {
  if (period === 'all') return true;
  const day = dayStart(new Date(value));
  const today = dayStart(new Date());
  if (period === 'today') return day.getTime() === today.getTime();
  if (period === 'week') return day >= addDays(today, -6) && day <= today;
  return day.getMonth() === today.getMonth() && day.getFullYear() === today.getFullYear();
};

const useStatusColors = () => {
  const { colors } = useTheme();
  return (status?: string) =>
    status === 'Reviewed' ? { bg: colors.primarySoft, fg: colors.success, icon: 'check-circle' }
      : status === 'Rejected' ? { bg: colors.errorSoft, fg: colors.error, icon: 'x-circle' }
        : { bg: colors.warningSoft, fg: colors.warning, icon: 'time' };
};

function ReportCard({ report, isTeam, onPhoto, onReview }: { report: any; isTeam: boolean; onPhoto: (url: string) => void; onReview: (r: any) => void }) {
  const { colors } = useTheme();
  const status = useStatusColors()(report.status);
  const photo = resolveMediaUrl(report.photo_url);
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 14, marginBottom: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{isTeam ? report.employee_name : showDate(report.report_date)}</Text>
          {isTeam && (
            <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>
              {[report.emp_code, report.employee_designation, showDate(report.report_date)].filter(Boolean).join(' • ')}
            </Text>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: status.bg }}>
            <Icon name={status.icon} size={12} color={status.fg} />
            <Text style={{ fontSize: 11, fontWeight: '800', color: status.fg }}>{report.status || 'Submitted'}</Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 22, fontWeight: '900', color: colors.primary }}>{report.total_cards ?? 0}</Text>
          <Text style={{ fontSize: 11, color: colors.textMid }}>cards sold</Text>
        </View>
      </View>

      {(report.banks || []).length > 0 && (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 6 }}>
          {report.banks.map((b: any, i: number) => (
            <View key={`${b.bank_id || b.bank_name}-${i}`} style={{ flexDirection: 'row', gap: 10 }}>
              <Text style={{ flex: 1, fontSize: 13, color: colors.textMid }} numberOfLines={1}>{b.bank_name}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>{cardsText(b.cards_sold)}</Text>
            </View>
          ))}
        </View>
      )}

      {!!report.remark && <Text style={{ fontSize: 12.5, color: colors.textMid }}><Text style={{ fontWeight: '700' }}>Remark: </Text>{report.remark}</Text>}
      {!!report.review_remark && (
        <View style={{ backgroundColor: status.bg, padding: 10, borderRadius: 10 }}>
          <Text style={{ fontSize: 12, fontWeight: '800', color: status.fg }}>{report.reviewed_by_name || 'Supervisor'}</Text>
          <Text style={{ fontSize: 12.5, color: colors.text, marginTop: 2 }}>{report.review_remark}</Text>
        </View>
      )}

      {(!!photo || isTeam) && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {!!photo && <KitButton title="View photo" icon="image" outline flex onPress={() => onPhoto(photo)} />}
          {isTeam && <KitButton title={report.status === 'Submitted' ? 'Review' : 'Edit review'} icon="user-check" flex onPress={() => onReview(report)} />}
        </View>
      )}
    </View>
  );
}

function CreateSheet({ banks, onRetryBanks, onClose, onDone }: { banks: any[]; onRetryBanks: () => void; onClose: () => void; onDone: () => void }) {
  const { colors } = useTheme();
  const today = dayStart(new Date());
  const [date, setDate] = useState(today);
  const [sales, setSales] = useState<BankSale[]>([]);
  const [bankSearch, setBankSearch] = useState('');
  const [remark, setRemark] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isToday = date.getTime() >= today.getTime();
  const total = sales.reduce((sum, s) => sum + (Number(s.cards) || 0), 0);
  const q = bankSearch.trim().toLowerCase();
  const available = banks.filter((b) => !sales.some((s) => s.bank_id === String(b.id)) && (!q || String(b.name).toLowerCase().includes(q)));
  const setCards = (id: string, cards: string) => {
    setError('');
    setSales((prev) => prev.map((s) => (s.bank_id === id ? { ...s, cards: cards.replace(/\D/g, '').slice(0, 4) } : s)));
  };

  const pickPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      const a = res.canceled ? null : res.assets?.[0];
      if (a) setPhoto({ uri: a.uri, name: a.fileName || 'proof.jpg', type: a.mimeType || 'image/jpeg' });
    } catch {
      Alert.alert('Photo', 'Could not open your photos. Please try again.');
    }
  };

  const submit = async () => {
    if (submitting) return;
    if (!sales.length) return setError('Select at least one bank.');
    const missing = sales.find((s) => !(Number(s.cards) > 0));
    if (missing) return setError(`Enter the cards sold for ${missing.bank_name}, or remove it.`);
    setSubmitting(true);
    setError('');
    try {
      const form = new FormData();
      form.append('report_date', isoDay(date));
      form.append('remark', remark.trim());
      form.append('banks', JSON.stringify(sales.map((s) => ({ bank_id: s.bank_id, bank_name: s.bank_name, cards_sold: Number(s.cards) }))));
      if (photo) form.append('photo', { uri: photo.uri, type: photo.type, name: photo.name } as any);
      await apiClient.post('/employee/sales-reports', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      onDone();
      Alert.alert('Report submitted', `${cardsText(total)} for ${showDate(date)}.`);
    } catch (e) {
      setError(apiError(e, 'Could not submit the report. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const label = { fontSize: 12, fontWeight: '700' as const, color: colors.textMid, marginBottom: 6 };
  const square = { width: 40, height: 40, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center' as const, justifyContent: 'center' as const };

  return (
    <Sheet visible title="New sales report" onClose={onClose}
      footer={(
        <View style={{ flex: 1, gap: 8 }}>
          {!!error && <Text accessibilityRole="alert" style={{ fontSize: 12.5, color: colors.error, textAlign: 'center' }}>{error}</Text>}
          <KitButton title={total > 0 ? `Submit report (${cardsText(total)})` : 'Submit report'} onPress={submit} busy={submitting} large />
        </View>
      )}>
      <Text style={label}>Report date</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <TouchableOpacity style={square} onPress={() => setDate(addDays(date, -1))} accessibilityRole="button" accessibilityLabel="Previous day">
          <Icon name="chevron-left" size={18} color={colors.text} />
        </TouchableOpacity>
        <Text style={{ flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.text }}>{isToday ? `Today, ${showDate(date)}` : showDate(date)}</Text>
        <TouchableOpacity style={[square, { opacity: isToday ? 0.4 : 1 }]} disabled={isToday} onPress={() => setDate(addDays(date, 1))} accessibilityRole="button" accessibilityLabel="Next day">
          <Icon name="chevron-right" size={18} color={colors.text} />
        </TouchableOpacity>
      </View>

      <Text style={label}>Cards sold by bank *</Text>
      {sales.map((s) => (
        <View key={s.bank_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={2}>{s.bank_name}</Text>
          <TouchableOpacity style={square} onPress={() => setCards(s.bank_id, String(Math.max(0, (Number(s.cards) || 0) - 1)))} accessibilityRole="button" accessibilityLabel={`One card less for ${s.bank_name}`}>
            <Icon name="minus" size={16} color={colors.text} />
          </TouchableOpacity>
          <TextInput value={s.cards} onChangeText={(v) => setCards(s.bank_id, v)} keyboardType="number-pad" selectTextOnFocus accessibilityLabel={`Cards sold for ${s.bank_name}`}
            style={{ width: 54, height: 40, textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.text, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.inputBg, borderRadius: 10, padding: 0 }} />
          <TouchableOpacity style={square} onPress={() => setCards(s.bank_id, String(Math.min(9999, (Number(s.cards) || 0) + 1)))} accessibilityRole="button" accessibilityLabel={`One card more for ${s.bank_name}`}>
            <Icon name="plus" size={16} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity hitSlop={8} onPress={() => { setError(''); setSales((prev) => prev.filter((x) => x.bank_id !== s.bank_id)); }} accessibilityRole="button" accessibilityLabel={`Remove ${s.bank_name}`}>
            <Icon name="trash" size={18} color={colors.error} />
          </TouchableOpacity>
        </View>
      ))}

      {banks.length === 0 ? (
        <View style={{ alignItems: 'flex-start', gap: 8, marginBottom: 14 }}>
          <Text style={{ fontSize: 13, color: colors.textMid }}>The bank list could not be loaded.</Text>
          <KitButton title="Try again" onPress={onRetryBanks} outline />
        </View>
      ) : (
        <View style={{ marginTop: sales.length ? 6 : 0 }}>
          {banks.length > 8 && <Field label={sales.length ? 'Add another bank' : 'Select a bank'} icon="search" value={bankSearch} onChange={setBankSearch} placeholder="Search bank" />}
          <Pills options={available.map((b) => ({ value: String(b.id), label: b.name }))} selected=""
            onPress={(id) => {
              const bank = banks.find((b) => String(b.id) === id);
              setSales((prev) => [...prev, { bank_id: id, bank_name: bank?.name || 'Bank', cards: '1' }]);
              setBankSearch('');
              setError('');
            }} />
        </View>
      )}

      <Text style={label}>Photo proof (optional)</Text>
      <TouchableOpacity onPress={pickPhoto} accessibilityRole="button" accessibilityLabel={photo ? 'Change photo' : 'Add photo'}
        style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.card, marginBottom: photo ? 8 : 14 }}>
        {photo ? <Image source={{ uri: photo.uri }} style={{ width: '100%', height: 160 }} resizeMode="cover" /> : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16 }}>
            <Icon name="camera" size={18} color={colors.primary} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>Add photo</Text>
          </View>
        )}
      </TouchableOpacity>
      {photo && (
        <TouchableOpacity onPress={() => setPhoto(null)} accessibilityRole="button" style={{ alignSelf: 'flex-start', marginBottom: 14 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.error }}>Remove photo</Text>
        </TouchableOpacity>
      )}

      <Field label="Remark (optional)" value={remark} onChange={setRemark} placeholder="Anything your team leader should know" multiline maxLength={500} caps="sentences" />
    </Sheet>
  );
}

function ReviewSheet({ report, onClose, onDone }: { report: any; onClose: () => void; onDone: () => void }) {
  const { colors } = useTheme();
  const [status, setStatus] = useState<Status>(report.status === 'Rejected' ? 'Rejected' : 'Reviewed');
  const [remark, setRemark] = useState(report.review_remark || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    if (status === 'Rejected' && !remark.trim()) return setError('Please write why the report is rejected.');
    setSaving(true);
    setError('');
    try {
      await apiClient.put(`/employee/sales-reports/${report.id}/review`, { status, review_remark: remark.trim() });
      onDone();
    } catch (e) {
      setError(apiError(e, 'Could not save the review. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible title="Review report" onClose={onClose} footer={<KitButton title="Save review" onPress={save} busy={saving} large flex />}>
      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{report.employee_name}</Text>
      <Text style={{ fontSize: 13, color: colors.textMid, marginTop: 2, marginBottom: 14 }}>{showDate(report.report_date)} • {cardsText(report.total_cards)}</Text>
      <Pills label="Decision" options={[{ value: 'Reviewed', label: 'Reviewed' }, { value: 'Rejected', label: 'Rejected' }]} selected={status} onPress={(v) => { setStatus(v as Status); setError(''); }} />
      <Field label={status === 'Rejected' ? 'Remark *' : 'Remark (optional)'} value={remark} onChange={(v) => { setRemark(v); setError(''); }} placeholder="The employee will see this" multiline maxLength={500} caps="sentences" error={error} />
    </Sheet>
  );
}

export default function EmployeeSalesReportScreen() {
  const { colors } = useTheme();
  const [data, setData] = useState<any>(null);
  const [banks, setBanks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<'my' | 'team'>('my');
  const [status, setStatus] = useState('');
  const [period, setPeriod] = useState<Period>('all');
  const [search, setSearch] = useState('');

  const [creating, setCreating] = useState(false);
  const [reviewing, setReviewing] = useState<any>(null);
  const [photo, setPhoto] = useState<string | null>(null);

  const loadBanks = useCallback(async () => {
    try {
      const res = await apiClient.get('/banks');
      setBanks(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch { /* the form offers a retry */ }
  }, []);

  // Everything is loaded once and filtered here: filters sent to the server would also change the totals
  const load = useCallback(async () => {
    try {
      const res = await apiClient.get('/employee/sales-reports');
      setData(res.data);
      setError('');
    } catch (e) {
      setError(apiError(e, 'Could not load the sales reports.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); loadBanks(); }, [load, loadBanks]);

  const stats = data?.stats || {};
  const isTeam = tab === 'team' && !!stats.has_downline;
  const reports: any[] = (isTeam ? data?.team_reports : data?.my_reports) || [];
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) =>
      (!status || (r.status || 'Submitted') === status) && inPeriod(r.report_date, period)
      && (!isTeam || !q || `${r.employee_name || ''} ${r.emp_code || ''}`.toLowerCase().includes(q)));
  }, [reports, status, period, search, isTeam]);
  const waiting = (data?.team_reports || []).filter((r: any) => (r.status || 'Submitted') === 'Submitted').length;

  const exportCsv = async () => {
    if (!shown.length) return Alert.alert('Export', 'There are no reports to export.');
    try {
      const headers = ['Report Date', 'Total Cards', 'Banks', 'Status', 'Remark', 'Reviewer Remark'];
      const rows = shown.map((r) => {
        const row = [showDate(r.report_date), r.total_cards ?? 0, (r.banks || []).map((b: any) => `${b.bank_name}: ${b.cards_sold}`).join(' | '), r.status || 'Submitted', r.remark || '', r.review_remark || ''];
        return isTeam ? [r.employee_name || '', r.emp_code || '', r.employee_designation || '', ...row] : row;
      });
      await exportCsvFile(`sales_reports_${isTeam ? 'team' : 'my'}_${isoDay(new Date())}.csv`,
        buildCsvString(isTeam ? ['Employee', 'Emp Code', 'Designation', ...headers] : headers, rows), 'Export sales reports');
    } catch (e: any) {
      Alert.alert('Export failed', e?.message || 'Could not export the reports.');
    }
  };

  const figures: [string, any][] = isTeam
    ? [['Reports', stats.team_total_reports], ['Cards this month', stats.team_this_month_cards], ['Total cards', stats.team_total_cards]]
    : [['Reports', stats.my_total_reports], ['Cards this month', stats.my_this_month_cards], ['Total cards', stats.my_total_cards]];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.xxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); loadBanks(); }} tintColor={colors.primary} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <Text accessibilityRole="header" style={{ flex: 1, fontSize: 20, fontWeight: '800', color: colors.text }}>Daily Sales Report</Text>
          <KitButton title="CSV" icon="download" outline onPress={exportCsv} />
          <KitButton title="New" icon="plus" onPress={() => setCreating(true)} />
        </View>

        {!!stats.has_downline && (
          <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 12, padding: 4, gap: 4, marginBottom: 12 }}>
            {([['my', 'My reports'], ['team', waiting ? `Team (${waiting} to review)` : 'Team']] as const).map(([key, title]) => (
              <TouchableOpacity key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
                style={{ flex: 1, minHeight: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === key ? colors.primary : 'transparent' }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: tab === key ? '#fff' : colors.textMid }}>{title}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={{ flexDirection: 'row', borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingVertical: 14, marginBottom: 16 }}>
          {figures.map(([title, value], i) => (
            <View key={title} style={{ flex: 1, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: colors.border }}>
              <Text style={{ fontSize: 22, fontWeight: '900', color: i ? colors.primary : colors.text }}>{data ? value ?? 0 : '–'}</Text>
              <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{title}</Text>
            </View>
          ))}
        </View>

        {reports.length > 0 && (
          <>
            {isTeam && <Field label="Find an employee" icon="search" value={search} onChange={setSearch} placeholder="Name or employee ID" />}
            <Pills label="Status" options={STATUS_FILTERS} selected={status} onPress={setStatus} />
            <Pills label="Period" options={PERIODS} selected={period} onPress={setPeriod} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMid, marginTop: 4, marginBottom: 10 }}>
              {shown.length} {shown.length === 1 ? 'report' : 'reports'} • {cardsText(shown.reduce((sum, r) => sum + (Number(r.total_cards) || 0), 0))}
            </Text>
          </>
        )}

        <ListState loading={loading} error={error} onRetry={() => { setLoading(true); setError(''); load(); }} />
        {!loading && !error && reports.length === 0 && (
          <View style={{ alignItems: 'center', gap: 12, paddingVertical: 36 }}>
            <Icon name="file-text" size={36} color={colors.textLight} />
            <Text style={{ fontSize: 14, color: colors.textMid, textAlign: 'center' }}>{isTeam ? 'Your team has not sent any reports yet.' : 'You have not sent any reports yet.'}</Text>
            {!isTeam && <KitButton title="Create first report" icon="plus" onPress={() => setCreating(true)} />}
          </View>
        )}
        {reports.length > 0 && shown.length === 0 && <ListState empty emptyText="No reports match these filters." />}
        {shown.map((r) => <ReportCard key={r.id} report={r} isTeam={isTeam} onPhoto={setPhoto} onReview={setReviewing} />)}
      </ScrollView>

      {creating && <CreateSheet banks={banks} onRetryBanks={loadBanks} onClose={() => setCreating(false)} onDone={() => { setCreating(false); setTab('my'); load(); }} />}
      {reviewing && <ReviewSheet key={reviewing.id} report={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); load(); }} />}

      <Modal visible={!!photo} transparent animationType="fade" onRequestClose={() => setPhoto(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' }}>
          {!!photo && <Image source={{ uri: photo }} style={{ width: '100%', height: '80%' }} resizeMode="contain" onError={() => { setPhoto(null); Alert.alert('Photo', 'The photo could not be loaded.'); }} />}
          <TouchableOpacity onPress={() => setPhoto(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close photo" style={{ position: 'absolute', top: 48, right: 20, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}>
            <Icon name="x" size={22} color="#fff" />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}
