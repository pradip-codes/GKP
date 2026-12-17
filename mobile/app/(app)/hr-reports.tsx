import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { canExportData } from '../../utils/subAdminUtils';
import apiClient from '../../services/api';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const now = new Date();

const fmtCurrency = (n: any) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const escapeCSV = (value: any) => {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
};

const toCSV = (rows: Record<string, any>[]) => {
  if (!rows || rows.length === 0) return '';
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [
    headers.map(escapeCSV).join(','),
    ...rows.map((row) => headers.map((h) => escapeCSV(row[h])).join(',')),
  ].join('\r\n');
};

export default function HRReportsScreen() {
  const { user } = useAuth();
  const canExport = canExportData(user);
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const router = useRouter();
  const cardBg = isDark ? colors.card : '#FFFFFF';

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [refreshKey, setRefreshKey] = useState(0);

  const [employees, setEmployees] = useState<any[]>([]);
  const [empLoading, setEmpLoading] = useState(true);
  const [empError, setEmpError] = useState('');

  const [candidateStats, setCandidateStats] = useState<any>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [candLoading, setCandLoading] = useState(true);

  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [attendanceTotal, setAttendanceTotal] = useState(0);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [attendanceError, setAttendanceError] = useState('');

  const [payslipSummary, setPayslipSummary] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [payrollRecords, setPayrollRecords] = useState<any[]>([]);
  const [payrollLoading, setPayrollLoading] = useState(true);

  const [refreshing, setRefreshing] = useState(false);

  // 1. Employees — /hr/employees supports HR, ADMIN, and SUPER_ADMIN roles
  useEffect(() => {
    let active = true;
    setEmpLoading(true);
    setEmpError('');
    (async () => {
      try {
        const res = await apiClient.get('/hr/employees');
        if (res.data?.success && Array.isArray(res.data.data)) {
          if (active) setEmployees(res.data.data);
          return;
        }
        throw new Error(res.data?.message || 'Unable to load employee records.');
      } catch (err: any) {
        if (active) setEmpError(err.response?.data?.message || err.message || 'Unable to load employee records.');
      } finally {
        if (active) setEmpLoading(false);
      }
    })();
    return () => { active = false; };
  }, [refreshKey]);

  // 2. Candidate stats + records
  useEffect(() => {
    let active = true;
    setCandLoading(true);
    Promise.allSettled([
      apiClient.get('/hr/candidates/stats'),
      apiClient.get('/hr/candidates', { params: { limit: 1000 } }),
    ]).then(([statsRes, listRes]) => {
      if (!active) return;
      if (statsRes.status === 'fulfilled' && statsRes.value.data?.success) setCandidateStats(statsRes.value.data.data || null);
      if (listRes.status === 'fulfilled' && listRes.value.data?.success) setCandidates(listRes.value.data.data || []);
    }).finally(() => { if (active) setCandLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  // 3. Attendance history for month/year
  useEffect(() => {
    let active = true;
    setAttendanceLoading(true);
    setAttendanceError('');
    (async () => {
      try {
        let page = 1;
        let totalPages = 1;
        let total = 0;
        const all: any[] = [];
        do {
          const res = await apiClient.get('/hr/attendance-history', { params: { month, year, page, limit: 100 } });
          if (!res.data?.success) throw new Error(res.data?.message || 'Unable to load attendance.');
          const payload = res.data.data || {};
          all.push(...(payload.data || []));
          total = payload.pagination?.total ?? all.length;
          totalPages = Number(payload.pagination?.total_pages) || 1;
          page += 1;
        } while (page <= totalPages && page <= 50);
        if (active) { setAttendanceRecords(all); setAttendanceTotal(total); }
      } catch (err: any) {
        if (active) setAttendanceError(err.response?.data?.message || err.message || 'Unable to load attendance.');
      } finally {
        if (active) setAttendanceLoading(false);
      }
    })();
    return () => { active = false; };
  }, [month, year, refreshKey]);

  // 4. Payslip counts + payroll records
  useEffect(() => {
    let active = true;
    setPayrollLoading(true);
    const monthParam = `${year}-${String(month).padStart(2, '0')}`;
    Promise.allSettled([
      apiClient.get('/hr/payslip-requests', { params: { status: 'PENDING', month: monthParam, page: 1, limit: 1 } }),
      apiClient.get('/hr/payslip-requests', { params: { status: 'APPROVED', month: monthParam, page: 1, limit: 1 } }),
      apiClient.get('/hr/payslip-requests', { params: { status: 'REJECTED', month: monthParam, page: 1, limit: 1 } }),
      apiClient.get('/hr/payroll/records', { params: { month, year } }),
    ]).then(([pendRes, appRes, rejRes, payRes]) => {
      if (!active) return;
      const totalOf = (r: any) => r.status === 'fulfilled' ? Number(r.value.data?.data?.pagination?.total || 0) : 0;
      setPayslipSummary({ pending: totalOf(pendRes), approved: totalOf(appRes), rejected: totalOf(rejRes) });
      const pay = payRes as any;
      if (pay.status === 'fulfilled' && pay.value.data?.success) setPayrollRecords(pay.value.data.data || []);
    }).finally(() => { if (active) setPayrollLoading(false); });
    return () => { active = false; };
  }, [month, year, refreshKey]);

  const empMetrics = useMemo(() => {
    const activeCount = employees.filter((e) => String(e.employee_status || '').toUpperCase() === 'ACTIVE').length;
    const inactiveCount = employees.filter((e) => String(e.employee_status || '').toUpperCase() === 'INACTIVE').length;
    const newJoinersCount = employees.filter((e) => {
      if (!e.joining_date) return false;
      const d = new Date(e.joining_date);
      return !Number.isNaN(d.getTime()) && d.getFullYear() === year && d.getMonth() + 1 === month;
    }).length;
    const deptMap: Record<string, number> = {};
    employees.forEach((e) => {
      const dept = String(e.department || '').trim() || 'Unassigned';
      deptMap[dept] = (deptMap[dept] || 0) + 1;
    });
    const departments = Object.entries(deptMap).map(([department, count]) => ({ department, count })).sort((a, b) => b.count - a.count);
    return { total: employees.length, activeCount, inactiveCount, newJoinersCount, departments };
  }, [employees, month, year]);

  const payrollTotals = useMemo(() => payrollRecords.reduce(
    (acc, r) => ({
      gross: acc.gross + Number(r.gross_earnings || 0),
      deductions: acc.deductions + Number(r.total_deductions || 0),
      net: acc.net + Number(r.net_pay || 0),
    }),
    { gross: 0, deductions: 0, net: 0 }
  ), [payrollRecords]);

  const exportCSV = useCallback(async (filename: string, rows: Record<string, any>[]) => {
    if (!rows || rows.length === 0) { Alert.alert('No data', 'No report data available to export.'); return; }
    try {
      const csv = toCSV(rows);
      const uri = `${(FileSystem as any).cacheDirectory || ''}${filename}`;
      await FileSystem.writeAsStringAsync(uri, '\uFEFF' + csv, { encoding: (FileSystem as any).EncodingType?.UTF8 });
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) { Alert.alert('Report Ready', `Saved to:\n${uri}`); return; }
      await Sharing.shareAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: filename });
    } catch (e: any) {
      Alert.alert('Export failed', e?.message || 'Could not export CSV');
    }
  }, []);

  const onRefresh = () => { setRefreshing(true); setRefreshKey((k) => k + 1); setTimeout(() => setRefreshing(false), 600); };

  const years = Array.from({ length: 7 }, (_, i) => now.getFullYear() - i);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, paddingTop: spacing.lg }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 10 }}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.overline}>{t('hr.attendanceDept', 'HR Department')}</Text>
          <Text style={styles.title}>{t('hr.seniorReports', 'Senior HR Reports')}</Text>
          <Text style={styles.subtitle}>{t('hr.seniorReportsSub', 'Employee, recruitment, attendance & payroll analytics')}</Text>
        </View>
        <TouchableOpacity onPress={() => setRefreshKey((k) => k + 1)} style={[styles.iconBtn, { borderColor: colors.border, backgroundColor: cardBg }]}>
          <Icon name="refresh" size={18} color={colors.teal} />
        </TouchableOpacity>
      </View>

      {/* Period selector */}
      <View style={{ paddingHorizontal: spacing.md, marginBottom: 8, gap: 8 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {MONTHS.map((m, i) => (
            <TouchableOpacity key={m} onPress={() => setMonth(i + 1)} style={[styles.pill, month === i + 1 && { backgroundColor: colors.teal }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: month === i + 1 ? '#fff' : colors.textMid }}>{m.slice(0, 3)}</Text>
            </TouchableOpacity>
          ))}
          {years.map((y) => (
            <TouchableOpacity key={y} onPress={() => setYear(y)} style={[styles.pill, year === y && { backgroundColor: colors.teal }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: year === y ? '#fff' : colors.textMid }}>{y}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 80, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.teal} />}
      >
        {/* KPI cards */}
        <View style={styles.kpiGrid}>
          <KpiCard label={t('hr.totalEmployees', 'Total Employees')} value={empLoading ? '—' : String(empMetrics.total)} sub={`${t('hr.active', 'Active')}: ${empMetrics.activeCount} · ${t('hr.inactive', 'Inactive')}: ${empMetrics.inactiveCount}`} colors={colors} cardBg={cardBg} />
          <KpiCard label={`${t('hr.newJoiners', 'New Joiners')} (${MONTHS[month - 1].slice(0, 3)})`} value={empLoading ? '—' : String(empMetrics.newJoinersCount)} colors={colors} cardBg={cardBg} />
          <KpiCard label={`${t('hr.attendanceRecords', 'Attendance Records')} (${MONTHS[month - 1].slice(0, 3)})`} value={attendanceLoading ? '—' : String(attendanceTotal)} colors={colors} cardBg={cardBg} />
          <KpiCard label={`${t('hr.payslipRequests', 'Payslip Requests')} (${MONTHS[month - 1].slice(0, 3)})`} value={payrollLoading ? '—' : String(payslipSummary.pending)} sub={`${t('hr.approved', 'Approved')}: ${payslipSummary.approved} · ${t('hr.rejected', 'Rejected')}: ${payslipSummary.rejected}`} colors={colors} cardBg={cardBg} />
        </View>

        {/* Employee & department */}
        <Section
          title={t('hr.employeeOverview', 'Employee Overview by Department')}
          action={canExport ? <ExportBtn label={t('hr.exportEmployees', 'Export CSV')} colors={colors} onPress={() => exportCSV(`hr-employees-${year}-${String(month).padStart(2, '0')}.csv`, employees.map((e) => ({
            'Employee Code': e.employee_id || '', 'Full Name': e.full_name || '', Email: e.email_id || '', Mobile: e.mobile || e.mobile_number || '',
            Department: e.department || 'Unassigned', Designation: e.designation || '',
            'Joining Date': e.joining_date ? String(e.joining_date).slice(0, 10) : '', Status: e.employee_status || '',
          })))} /> : undefined}
          colors={colors}
          cardBg={cardBg}
        >
          {empError ? (
            <Text style={{ color: colors.danger, fontSize: 13 }}>{empError}</Text>
          ) : empLoading ? (
            <Text style={styles.muted}>{t('hr.loading', 'Loading...')}</Text>
          ) : empMetrics.departments.length === 0 ? (
            <Text style={styles.muted}>{t('hr.noEmployeeRecords', 'No employee records found.')}</Text>
          ) : (
            empMetrics.departments.map((d) => (
              <View key={d.department} style={[styles.deptRow, { backgroundColor: colors.bg }]}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{d.department}</Text>
                <Text style={{ fontSize: 15, fontWeight: '900', color: colors.text }}>{d.count}</Text>
              </View>
            ))
          )}
        </Section>

        {/* Recruitment */}
        <Section
          title={t('hr.recruitmentReport', 'Recruitment Report')}
          action={canExport ? <ExportBtn label={t('hr.exportCandidates', 'Export CSV')} colors={colors} onPress={() => exportCSV(`hr-candidates-${year}-${String(month).padStart(2, '0')}.csv`, candidates.map((c) => ({
            'Candidate ID': c.reference_code || c.id || '', 'Full Name': c.full_name || '', Mobile: c.mobile_number || c.mobile || '',
            Email: c.email_id || c.email || '', 'Applied Role': c.target_role || c.applied_designation || '',
            Status: c.interview_status || c.status || '', 'Assigned HR': c.assigned_hr_name || '',
            'Created At': c.created_at ? String(c.created_at).slice(0, 10) : '',
          })))} /> : undefined}
          colors={colors}
          cardBg={cardBg}
        >
          {candLoading ? (
            <Text style={styles.muted}>{t('hr.loading', 'Loading...')}</Text>
          ) : (
            <View style={styles.statGrid}>
              {[
                ['Total', candidateStats?.total_candidates ?? candidateStats?.total ?? candidates.length],
                ['Registered', candidateStats?.registered ?? 0],
                ['Interviewing', candidateStats?.interview_pending ?? candidateStats?.pending ?? 0],
                ['Selected', candidateStats?.selected ?? 0],
                ['Rejected', candidateStats?.rejected ?? 0],
                ['Onboarded', candidateStats?.converted ?? 0],
              ].map(([label, val]) => (
                <View key={String(label)} style={[styles.statBox, { backgroundColor: colors.bg }]}>
                  <Text style={styles.statLabel}>{label}</Text>
                  <Text style={styles.statValue}>{String(val)}</Text>
                </View>
              ))}
            </View>
          )}
        </Section>

        {/* Attendance */}
        <Section
          title={`${t('hr.attendanceReport', 'Attendance Report')} (${MONTHS[month - 1]} ${year})`}
          action={canExport ? <ExportBtn label={t('hr.exportAttendance', 'Export CSV')} colors={colors} onPress={() => exportCSV(`hr-attendance-${year}-${String(month).padStart(2, '0')}.csv`, attendanceRecords.map((r) => ({
            'Attendance ID': r.attendance_id || '', 'Employee Code': r.employee_code || '', 'Employee Name': r.employee_name || '',
            Department: r.department || '', Date: r.date ? String(r.date).slice(0, 10) : '', 'Check-in': r.check_in_time || '',
            'Check-out': r.check_out_time || '', 'Working Hours': r.duration_display || '', Status: r.status || '',
          })))} /> : undefined}
          colors={colors}
          cardBg={cardBg}
        >
          {attendanceError ? (
            <Text style={{ color: colors.danger, fontSize: 13 }}>{attendanceError}</Text>
          ) : attendanceLoading ? (
            <Text style={styles.muted}>{t('hr.loading', 'Loading...')}</Text>
          ) : (
            <Text style={styles.muted}>
              {t('hr.totalAttendanceEntries', 'Total attendance entries')}: <Text style={{ color: colors.text, fontWeight: '800' }}>{attendanceTotal}</Text>
            </Text>
          )}
        </Section>

        {/* Payroll */}
        <Section
          title={`${t('hr.payrollReport', 'Payroll Report')} (${MONTHS[month - 1]} ${year})`}
          action={canExport ? <ExportBtn label={t('hr.exportPayroll', 'Export CSV')} colors={colors} onPress={() => exportCSV(`hr-payroll-${year}-${String(month).padStart(2, '0')}.csv`, payrollRecords.map((r) => ({
            'Employee Code': r.emp_code || '', 'Employee Name': r.full_name || '', Designation: r.designation || '',
            Department: r.department || '', 'Working Days': r.working_days ?? '', 'Present Days': r.present_days ?? '',
            'LOP Days': r.lop_days ?? '', 'Gross Earnings': r.gross_earnings ?? 0, 'Total Deductions': r.total_deductions ?? 0,
            'Net Pay': r.net_pay ?? 0, Status: r.status || '',
          })))} /> : undefined}
          colors={colors}
          cardBg={cardBg}
        >
          {payrollLoading ? (
            <Text style={styles.muted}>{t('hr.loading', 'Loading...')}</Text>
          ) : (
            <View style={{ gap: 6 }}>
              <Text style={styles.muted}>{t('hr.payrollRecords', 'Payroll Records')}: <Text style={{ color: colors.text, fontWeight: '800' }}>{payrollRecords.length}</Text></Text>
              <Text style={styles.muted}>{t('hr.grossEarnings', 'Gross Earnings')}: <Text style={{ color: colors.text, fontWeight: '800' }}>{fmtCurrency(payrollTotals.gross)}</Text></Text>
              <Text style={styles.muted}>{t('hr.totalDeductions', 'Total Deductions')}: <Text style={{ color: isDark ? '#F87171' : '#991B1B', fontWeight: '800' }}>{fmtCurrency(payrollTotals.deductions)}</Text></Text>
              <Text style={styles.muted}>{t('hr.netPayable', 'Net Payable')}: <Text style={{ color: colors.teal, fontWeight: '800' }}>{fmtCurrency(payrollTotals.net)}</Text></Text>
            </View>
          )}
        </Section>
      </ScrollView>
    </View>
  );
}

const KpiCard = ({ label, value, sub, colors, cardBg }: { label: string; value: string; sub?: string; colors: any; cardBg: string }) => (
  <View style={[reportsStyles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
    <Text style={[reportsStyles.kpiLabel, { color: colors.textMid }]}>{label}</Text>
    <Text style={[reportsStyles.kpiValue, { color: colors.text }]}>{value}</Text>
    {sub ? <Text style={[reportsStyles.kpiSub, { color: colors.textMid }]}>{sub}</Text> : null}
  </View>
);

const Section = ({ title, action, children, colors, cardBg }: { title: string; action?: React.ReactNode; children: React.ReactNode; colors: any; cardBg: string }) => (
  <View style={[reportsStyles.section, { backgroundColor: cardBg, borderColor: colors.border }]}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10 }}>
      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, flex: 1 }}>{title}</Text>
      {action}
    </View>
    {children}
  </View>
);

const ExportBtn = ({ label, colors, onPress }: { label: string; colors: any; onPress: () => void }) => (
  <TouchableOpacity onPress={onPress} style={[reportsStyles.exportBtn, { borderColor: colors.teal }]}>
    <Icon name="download" size={13} color={colors.teal} />
    <Text style={{ color: colors.teal, fontSize: 11.5, fontWeight: '800' }}>{label}</Text>
  </TouchableOpacity>
);

const reportsStyles = StyleSheet.create({
  kpiCard: { width: '48%', borderWidth: 1, borderRadius: 12, padding: 14 },
  kpiLabel: { fontSize: 11.5, fontWeight: '700' },
  kpiValue: { fontSize: 26, fontWeight: '900', marginTop: 6 },
  kpiSub: { fontSize: 11, marginTop: 4 },
  section: { borderWidth: 1, borderRadius: 14, padding: 16 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
});

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  overline: { fontSize: 11, fontWeight: '800', color: colors.teal, letterSpacing: 1, textTransform: 'uppercase' },
  title: { fontSize: 20, fontWeight: '900', color: colors.text },
  subtitle: { fontSize: 11.5, color: colors.textMid, marginTop: 1 },
  iconBtn: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: isDark ? colors.bgTertiary : '#F1F5F9' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  muted: { fontSize: 13, color: colors.textMid },
  deptRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statBox: { flexGrow: 1, minWidth: '30%', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  statLabel: { fontSize: 11.5, fontWeight: '700', color: colors.textMid },
  statValue: { fontSize: 20, fontWeight: '900', color: colors.text, marginTop: 4 },
});
