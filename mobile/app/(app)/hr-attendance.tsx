import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, ActivityIndicator, RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import i18n from '../../i18n';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const now = new Date();

const formatTime = (v?: string) => {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v).slice(0, 5);
  try {
    return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  } catch {
    return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }
};
const formatDate = (v?: string) => {
  if (!v) return '—';
  const d = new Date(`${String(v).slice(0, 10)}T12:00:00`);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const statusColor = (s?: string) => {
  const u = String(s || '').toUpperCase();
  if (u === 'PRESENT') return '#10B981';
  if (u === 'LATE') return '#F59E0B';
  if (u === 'HALF_DAY') return '#F97316';
  if (u === 'ABSENT' || u === 'LEAVE') return '#EF4444';
  if (u === 'PART_TIME') return '#8B5CF6';
  return '#64748B';
};

export default function HRAttendanceScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const router = useRouter();
  const cardBg = isDark ? colors.card : '#FFFFFF';
  const borderCol = colors.border;

  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [records, setRecords] = useState<any[]>([]);
  const [pagination, setPagination] = useState<any>({ total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true); else setLoading(true);
      setError('');
      const res = await apiClient.get('/hr/attendance-history', {
        params: { month, year, search, page, limit: 50 },
      });
      if (res.data?.success) {
        setRecords(res.data.data?.data || []);
        setPagination(res.data.data?.pagination || { total: 0, total_pages: 1 });
      } else {
        setError(res.data?.message || t('hr.loadAttendanceError','Unable to load attendance history.'));
      }
    } catch (e: any) {
      setError(e?.response?.data?.message || t('hr.loadAttendanceError','Unable to load attendance history.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [month, year, search, page]);

  useEffect(() => { setPage(1); }, [month, year, search]);
  useEffect(() => { fetchData(); }, [fetchData]);

  const years = Array.from({ length: 7 }, (_, i) => now.getFullYear() - i);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, paddingTop: spacing.lg }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 10 }}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11, fontWeight: '800', color: colors.teal, letterSpacing: 1, textTransform: 'uppercase' }}>{t('hr.attendanceDept', 'HR Department')}</Text>
          <Text style={{ fontSize: 20, fontWeight: '900', color: colors.text }}>{t('hr.attendanceHistory', 'Attendance History')}</Text>
          <Text style={{ fontSize: 11.5, color: colors.textMid }}>{t('hr.attendanceSubtitle', 'Employee check-ins, check-outs, hours & status')}</Text>
        </View>
      </View>

      {/* Filters */}
      <View style={{ paddingHorizontal: spacing.md, gap: 8, marginBottom: 8 }}>
        <View style={[styles.searchBox, { borderColor: borderCol, backgroundColor: cardBg }]}>
          <Icon name="search" size={15} color={colors.textLight} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder={t('hr.searchEmployees', 'Search employee name, ID, or email')}
            placeholderTextColor={colors.textLight}
            value={search}
            onChangeText={setSearch}
          />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {MONTHS.map((m, i) => (
            <TouchableOpacity key={m} onPress={() => setMonth(String(i + 1))} style={[styles.pill, month === String(i + 1) && { backgroundColor: colors.teal }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: month === String(i + 1) ? '#fff' : colors.textMid }}>{m.slice(0, 3)}</Text>
            </TouchableOpacity>
          ))}
          {years.map((y) => (
            <TouchableOpacity key={y} onPress={() => setYear(String(y))} style={[styles.pill, year === String(y) && { backgroundColor: colors.teal }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: year === String(y) ? '#fff' : colors.textMid }}>{y}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={{ fontSize: 11.5, color: colors.textMid, fontWeight: '700' }}>{pagination.total || 0} records</Text>
      </View>

      {/* Records */}
      {loading && page === 1 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.teal} />
          <Text style={{ color: colors.textMid, marginTop: 8, fontSize: 12.5 }}>{t('hr.loadingAttendance', 'Loading attendance records...')}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: spacing.md, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchData(true)} tintColor={colors.teal} />}
        >
          {error ? (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
              <Text style={{ color: colors.danger || '#EF4444', fontSize: 13 }}>{error}</Text>
            </View>
          ) : records.length === 0 ? (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol, alignItems: 'center', paddingVertical: 36 }]}>
              <Icon name="calendar" size={36} color={colors.textLight} />
              <Text style={{ color: colors.textMid, fontSize: 13, marginTop: 10 }}>{t('hr.noAttendance', 'No attendance records found for this month.')}</Text>
            </View>
          ) : (
            records.map((r: any) => (
              <View key={r.attendance_id || r.id} style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{r.employee_name || '—'}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMid, marginTop: 2 }}>
                      {r.employee_code || '—'}{r.department ? ` · ${r.department}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: statusColor(r.status) + '22' }]}>
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: statusColor(r.status) }}>{r.status || '—'}</Text>
                  </View>
                </View>
                <View style={styles.metaGrid}>
                  <View><Text style={styles.metaLabel}>{t('hr.colDate', 'Date')}</Text><Text style={styles.metaValue}>{formatDate(r.date)}</Text></View>
                  <View><Text style={styles.metaLabel}>{t('hr.colCheckIn', 'Check-in')}</Text><Text style={styles.metaValue}>{formatTime(r.check_in_time)}</Text></View>
                  <View><Text style={styles.metaLabel}>{t('hr.colCheckOut', 'Check-out')}</Text><Text style={styles.metaValue}>{formatTime(r.check_out_time)}</Text></View>
                  <View><Text style={styles.metaLabel}>{t('hr.colHours', 'Hours')}</Text><Text style={styles.metaValue}>{r.duration_display || '—'}</Text></View>
                </View>
              </View>
            ))
          )}

          {/* Pagination */}
          {!loading && !error && (pagination.total_pages || 0) > 1 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <Text style={{ color: colors.textMid, fontSize: 12 }}>{t('hr.pageOf', 'Page')} {pagination.page || 1} {t('hr.of', 'of')} {pagination.total_pages || 1}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity disabled={(pagination.page || 1) <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))} style={[styles.pageBtn, { borderColor: borderCol, opacity: (pagination.page || 1) <= 1 ? 0.4 : 1 }]}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{t('common.previous', 'Previous')}</Text>
                </TouchableOpacity>
                <TouchableOpacity disabled={(pagination.page || 1) >= (pagination.total_pages || 1)} onPress={() => setPage((p) => p + 1)} style={[styles.pageBtn, { borderColor: borderCol, opacity: (pagination.page || 1) >= (pagination.total_pages || 1) ? 0.4 : 1 }]}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{t('common.next', 'Next')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  searchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, gap: 8 },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 13 },
  pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: isDark ? colors.bgTertiary : '#F1F5F9' },
  card: { borderWidth: 1, borderRadius: 8, padding: 12, marginBottom: 8 },
  statusPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 },
  metaLabel: { fontSize: 9.5, fontWeight: '800', color: colors.textLight, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 },
  metaValue: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  pageBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
});
