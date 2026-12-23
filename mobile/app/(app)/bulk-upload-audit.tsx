import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { apiError, Field, KitButton, ListState, Pills, ScreenHeader, Sheet } from '../../components/ScreenKit';

const PAGE = 20;
const ROW_PAGE = 50;
const STATUS_LABEL: Record<string, string> = {
  updated: 'Updated', no_change: 'No change', not_found: 'Not found', missing_id: 'No Application ID', duplicate: 'Duplicate row',
  ambiguous: 'Bank no. on many apps', wrong_bank: 'Wrong bank', invalid_id: 'Invalid number', not_credit_card: 'Not a credit card', failed: 'Failed',
};
const FILTERS = [{ value: 'all', label: 'All rows' }, { value: 'updated', label: 'Updated' }, { value: 'problems', label: 'Problems' }] as const;
type Filter = (typeof FILTERS)[number]['value'];

const ist = (d: any) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const kindOf = (u: any) => {
  const bank = u.bank || ({ sbi_application_number: 'SBI', axis_application_no: 'AXIS' } as Record<string, string>)[u.match_mode] || '';
  return [bank, !u.match_mode || u.match_mode === 'application_id' ? 'Application ID file' : 'Bank dump'].filter(Boolean).join(' • ');
};
const show = (v: any) => (v === null || v === undefined || v === '' ? '(empty)' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const validDate = (d: string) => !d || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d).getTime()));

/** History of bulk application uploads: who uploaded which file and what changed in each row. */
export default function BulkUploadAuditScreen() {
  const { colors } = useTheme();
  const [draft, setDraft] = useState({ search: '', from: '', to: '' });
  const [query, setQuery] = useState(draft);
  const [showFilter, setShowFilter] = useState(false);
  const [filterError, setFilterError] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestNo = useRef(0);

  const load = useCallback(async (next: number) => {
    const mine = ++requestNo.current;
    setLoading(true); setError('');
    try {
      const res = await apiClient.get('/admin/applications/bulk-uploads', {
        params: { page: next, limit: PAGE, search: query.search || undefined, from_date: query.from || undefined, to_date: query.to || undefined },
      });
      if (mine !== requestNo.current) return;
      const list: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
      setRows((prev) => (next === 1 ? list : [...prev, ...list.filter((l) => !prev.some((p) => p.id === l.id))]));
      setTotal(Number(res.data?.pagination?.total) || 0);
      setPage(next);
    } catch (e) {
      if (mine === requestNo.current) setError(apiError(e, 'Could not load the upload history'));
    } finally {
      if (mine === requestNo.current) setLoading(false);
    }
  }, [query]);
  useEffect(() => { load(1); }, [load]);

  const applyFilter = () => {
    if (!validDate(draft.from) || !validDate(draft.to)) return setFilterError('Write dates as YYYY-MM-DD.');
    if (draft.from && draft.to && draft.from > draft.to) return setFilterError('The start date is after the end date.');
    setFilterError(''); setShowFilter(false);
    setQuery({ search: draft.search.trim(), from: draft.from, to: draft.to });
  };

  // ── One upload ──
  const [open, setOpen] = useState<any>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [items, setItems] = useState<any[]>([]);
  const [itemTotal, setItemTotal] = useState(0);
  const [itemPage, setItemPage] = useState(1);
  const [itemLoading, setItemLoading] = useState(false);
  const [itemError, setItemError] = useState('');
  const itemNo = useRef(0);
  const openId = open?.id;

  const loadItems = useCallback(async (next: number) => {
    if (!openId) return;
    const mine = ++itemNo.current;
    setItemLoading(true); setItemError('');
    if (next === 1) setItems([]);
    try {
      const res = await apiClient.get(`/admin/applications/bulk-uploads/${openId}`, { params: { status: filter, page: next, limit: ROW_PAGE } });
      if (mine !== itemNo.current) return;
      const d = res.data?.data || {};
      const list: any[] = Array.isArray(d.items) ? d.items : [];
      setItems((prev) => (next === 1 ? list : [...prev, ...list]));
      setItemTotal(Number(d.total) || 0);
      setItemPage(next);
    } catch (e) {
      if (mine === itemNo.current) setItemError(apiError(e, 'Could not load the rows'));
    } finally {
      if (mine === itemNo.current) setItemLoading(false);
    }
  }, [openId, filter]);
  useEffect(() => { loadItems(1); }, [loadItems]);

  const filtered = !!(query.search || query.from || query.to);
  const renderUpload = ({ item: u }: { item: any }) => {
    const c = u.counts || {};
    const problems = Object.keys(STATUS_LABEL).filter((k) => !['updated', 'no_change'].includes(k)).reduce((n, k) => n + (Number(c[k]) || 0), 0);
    return (
      <Card onPress={() => { setFilter('all'); setOpen(u); }}>
        <Text style={{ fontWeight: '800', color: colors.text, fontSize: 14 }}>{u.file_name || 'Upload'}</Text>
        <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 3 }}>{kindOf(u)}</Text>
        <Text style={{ color: colors.textLight, fontSize: 12, marginTop: 3 }}>{[u.uploaded_by_name || u.uploaded_by_email, String(u.uploaded_by_role || '').replace(/_/g, ' '), ist(u.created_at)].filter(Boolean).join(' • ')}</Text>
        <Text style={{ fontSize: 12.5, marginTop: 8, color: colors.text, fontWeight: '700' }}>
          {Number(c.total_rows) || 0} rows • <Text style={{ color: colors.success }}>{Number(c.updated) || 0} updated</Text>{problems > 0 && <Text style={{ color: colors.error }}> • {problems} problems</Text>}
        </Text>
      </Card>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Upload Audit Log" subtitle="Bulk application uploads" right={<KitButton title={filtered ? 'Filtered' : 'Filter'} icon="options" outline onPress={() => { setDraft(query); setShowFilter(true); }} />} />
      <FlatList
        data={rows}
        keyExtractor={(u) => String(u.id)}
        renderItem={renderUpload}
        contentContainerStyle={{ padding: spacing.md }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(1)} colors={[colors.primary]} />}
        ListEmptyComponent={<ListState loading={loading} error={error} empty emptyText={filtered ? 'No uploads match this filter.' : 'No uploads yet.'} onRetry={() => load(1)} />}
        ListFooterComponent={rows.length ? (
          <View style={{ paddingBottom: 20 }}>
            {!!error && <Text style={{ color: colors.error, textAlign: 'center', marginBottom: 8 }}>{error}</Text>}
            {rows.length < total && <KitButton title="Load more" outline busy={loading} onPress={() => load(page + 1)} />}
          </View>
        ) : undefined}
      />

      <Sheet visible={showFilter} title="Filter uploads" onClose={() => setShowFilter(false)}
        footer={<><KitButton title="Clear" outline flex onPress={() => { const none = { search: '', from: '', to: '' }; setDraft(none); setQuery(none); setFilterError(''); setShowFilter(false); }} /><KitButton title="Apply" flex onPress={applyFilter} /></>}>
        <Field label="Search" value={draft.search} onChange={(v) => setDraft((d) => ({ ...d, search: v }))} placeholder="File name or uploader" caps="none" />
        <Field label="From" value={draft.from} onChange={(v) => setDraft((d) => ({ ...d, from: v }))} placeholder="YYYY-MM-DD" maxLength={10} keyboard="numbers-and-punctuation" />
        <Field label="To" value={draft.to} onChange={(v) => setDraft((d) => ({ ...d, to: v }))} placeholder="YYYY-MM-DD" maxLength={10} keyboard="numbers-and-punctuation" />
        {!!filterError && <Text style={{ color: colors.error, fontSize: 13 }}>{filterError}</Text>}
      </Sheet>

      <Sheet visible={!!open} title={open?.file_name || 'Upload'} onClose={() => setOpen(null)}>
        {open && (
          <>
            <Text style={{ color: colors.textMid, fontSize: 12.5, marginBottom: 10 }}>{[kindOf(open), ist(open.created_at), open.ip_address && `IP ${open.ip_address}`].filter(Boolean).join(' • ')}</Text>
            <Text style={{ color: colors.text, fontSize: 12.5, marginBottom: 12 }}>
              {Object.entries(STATUS_LABEL).filter(([k]) => Number(open.counts?.[k]) > 0).map(([k, l]) => `${l}: ${open.counts[k]}`).join('   ')}
            </Text>
            <Pills options={FILTERS} selected={filter} onPress={setFilter} />
            {!items.length && <ListState loading={itemLoading} error={itemError} empty emptyText="No rows here." onRetry={() => loadItems(1)} />}
            {items.map((r, i) => (
              <View key={r.id || i} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Text style={{ flex: 1, fontWeight: '700', color: colors.text, fontSize: 13 }}>Row {r.row_number}: {r.application_number || r.reference_number || 'no number'}</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: r.status === 'updated' ? colors.success : r.status === 'no_change' ? colors.textLight : colors.error }}>{STATUS_LABEL[r.status] || r.status}</Text>
                </View>
                {(Array.isArray(r.changes) ? r.changes : []).map((c: any, n: number) => (
                  <Text key={n} style={{ color: colors.textMid, fontSize: 12, marginTop: 3 }}>{String(c.field).replace(/_/g, ' ')}: {show(c.old)} → <Text style={{ color: colors.text, fontWeight: '700' }}>{show(c.new)}</Text></Text>
                ))}
                {(Array.isArray(r.errors) ? r.errors : []).map((m: any, n: number) => <Text key={n} style={{ color: colors.error, fontSize: 12, marginTop: 3 }}>{typeof m === 'string' ? m : m?.message || JSON.stringify(m)}</Text>)}
              </View>
            ))}
            {items.length > 0 && !!itemError && <TouchableOpacity onPress={() => loadItems(itemPage + 1)}><Text style={{ color: colors.error, paddingVertical: 8 }}>{itemError}. Tap to retry.</Text></TouchableOpacity>}
            {items.length > 0 && itemLoading && <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} />}
            {items.length > 0 && items.length < itemTotal && !itemLoading && !itemError && <KitButton title={`Load more (${items.length} of ${itemTotal})`} outline onPress={() => loadItems(itemPage + 1)} />}
          </>
        )}
      </Sheet>
    </View>
  );
}
