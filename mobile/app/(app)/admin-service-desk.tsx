import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Field, KitButton, ListState, Pills, ScreenHeader, Sheet, apiError } from '../../components/ScreenKit';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { REQUEST_STATUS, RequestPage, ServiceRequest, inr } from '../../services/serviceRequests.service';

const FILTERS = [{ value: 'OPEN', label: 'To do' }, { value: 'QUOTED', label: 'Price sent' }, { value: 'COMPLETED', label: 'Completed' }, { value: 'REFUNDED', label: 'Refunded' }, { value: 'CANCELLED', label: 'Cancelled' }, { value: '', label: 'All' }] as const;
// The dashboard also opens these two alone; in the list they are both "To do"
const TODO = [{ value: 'REQUESTED', label: 'Send price' }, { value: 'PAID', label: 'To book' }] as const;
const SERVICES = [{ value: '', label: 'All services' }, { value: 'flight', label: 'Flight' }, { value: 'train', label: 'Train' }, { value: 'bus', label: 'Bus' }, { value: 'hotel', label: 'Hotel' }] as const;
type Filter = (typeof FILTERS)[number]['value'] | (typeof TODO)[number]['value'];
type Action = 'quote' | 'decline' | 'complete' | 'refund';
const TITLES: Record<Action, string> = { quote: 'Send price', decline: 'Not possible', complete: 'Mark completed', refund: 'Refund' };
const LIMIT = 20;

/** Staff side of Recharge & Bills and Travel & Transit: send prices, complete paid requests, refund the rest. */
export default function ServiceDeskScreen() {
  const { colors } = useTheme();
  const [filter, setFilter] = useState<Filter>('OPEN');
  const route = useLocalSearchParams<{ status?: string; service?: string; opened?: string }>();
  const [service, setService] = useState<(typeof SERVICES)[number]['value']>('');
  const [rows, setRows] = useState<ServiceRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ request: ServiceRequest; action: Action } | null>(null);
  const [form, setForm] = useState({ amount: '', reference: '', note: '' });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const latest = useRef(0); // a slow reply for an earlier filter must not replace the current list

  const load = useCallback(async (next: number) => {
    const call = ++latest.current;
    setLoading(true);
    setError('');
    try {
      const data: RequestPage = (await apiClient.get('/service-requests/admin', { params: { page: next, limit: LIMIT, ...(filter ? { status: filter } : {}), ...(service ? { service } : {}) } })).data.data;
      if (call !== latest.current) return;
      setRows((old) => (next === 1 ? data.requests : [...old, ...data.requests.filter((r) => !old.some((o) => o.id === r.id))]));
      if (next === 1 || data.total) setTotal(data.total);
      setPage(next);
    } catch (e) {
      if (call === latest.current) setError(apiError(e, 'Could not load the requests.'));
    } finally {
      if (call === latest.current) setLoading(false);
    }
  }, [filter, service]);
  // route.opened: the screen stays open in the background, so opening it again loads new requests
  useEffect(() => { setRows([]); load(1); }, [load, route.opened]);
  useEffect(() => {
    if (!route.opened) return;
    setFilter(route.status === 'ALL' ? '' : [...FILTERS, ...TODO].find((x) => x.value && x.value === route.status)?.value || 'OPEN');
    setService(SERVICES.find((x) => x.value === route.service)?.value || '');
  }, [route.opened, route.status, route.service]);

  const start = (request: ServiceRequest, action: Action) => {
    setForm({ amount: action === 'quote' && request.amount ? String(request.amount) : '', reference: '', note: action === 'quote' ? request.staff_note || '' : '' });
    setFormError('');
    setOpen({ request, action });
  };

  const save = async () => {
    if (!open) return;
    const { request, action } = open;
    if (action === 'quote' && !(Number(form.amount) >= 1)) return setFormError('Enter the total price.');
    if (action === 'complete' && form.reference.trim().length < 3) return setFormError('Enter the PNR, booking ID or transaction ID.');
    if ((action === 'decline' || action === 'refund') && !form.note.trim()) return setFormError('Write the reason for the customer.');
    setSaving(true);
    setFormError('');
    try {
      await apiClient.post(`/service-requests/admin/${request.id}/${action}`, form);
      setOpen(null);
      Alert.alert('Saved', `${request.request_no} is updated and the customer is told.`);
      load(1);
    } catch (e: any) {
      setFormError(e?.response ? apiError(e, 'Please try again.') : 'The reply was lost. Close this and refresh before trying again.');
    } finally { setSaving(false); }
  };
  const change = (values: Partial<typeof form>) => { setForm((f) => ({ ...f, ...values })); setFormError(''); };
  const danger = open?.action === 'decline' || open?.action === 'refund';

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Recharge & Travel Desk" subtitle="Requests from partners and employees" />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 16 }}
        refreshing={false}
        onRefresh={() => load(1)}
        ListHeaderComponent={(
          <View>
            <Pills options={SERVICES} selected={service} onPress={setService} />
            <Pills<Filter> options={filter === 'REQUESTED' || filter === 'PAID' ? [...FILTERS, ...TODO] : FILTERS} selected={filter} onPress={setFilter} />
          </View>
        )}
        ListEmptyComponent={<ListState loading={loading} error={error} empty emptyText="No requests here." onRetry={() => load(1)} />}
        renderItem={({ item: r }) => (
          <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{r.service_label}</Text>
                <Text style={{ color: colors.textMid, fontSize: 11.5, marginTop: 2 }}>{r.request_no} · {new Date(r.created_at).toLocaleString('en-IN')}</Text>
                <Text style={{ color: colors.text, fontSize: 12.5, marginTop: 3 }}>{[r.owner_name, r.owner_code, r.owner_mobile].filter(Boolean).join(' · ')}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {r.amount !== null && <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{inr(r.amount)}</Text>}
                <Text style={{ color: REQUEST_STATUS[r.status]?.color, fontWeight: '700', fontSize: 11 }}>{REQUEST_STATUS[r.status]?.label || r.status}</Text>
              </View>
            </View>
            <View style={{ marginTop: 10, gap: 4 }}>
              {r.fields.map((f) => <Text key={f.label} selectable style={{ color: colors.text, fontSize: 12.5 }}><Text style={{ color: colors.textMid }}>{f.label}: </Text>{f.value}</Text>)}
              {!!r.reference && <Text selectable style={{ color: colors.text, fontWeight: '700', fontSize: 12.5 }}>Reference: {r.reference}</Text>}
              {!!r.staff_note && <Text style={{ color: colors.textMid, fontSize: 12.5 }}>{r.staff_note}</Text>}
            </View>
            {(r.status === 'REQUESTED' || r.status === 'QUOTED') && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <KitButton flex outline color={colors.error} title="Not possible" onPress={() => start(r, 'decline')} />
                <KitButton flex title={r.status === 'QUOTED' ? 'Change price' : 'Send price'} onPress={() => start(r, 'quote')} />
              </View>
            )}
            {r.status === 'PAID' && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <KitButton flex outline color={colors.error} title="Refund" onPress={() => start(r, 'refund')} />
                <KitButton flex title="Mark completed" onPress={() => start(r, 'complete')} />
              </View>
            )}
          </View>
        )}
        ListFooterComponent={rows.length === 0 ? undefined : loading ? <ActivityIndicator color={colors.primary} style={{ margin: 16 }} />
          : error ? <ListState error={error} onRetry={() => load(page + 1)} />
            : rows.length < total ? <KitButton outline title="Load more" onPress={() => load(page + 1)} /> : undefined}
      />
      <Sheet visible={!!open} title={open ? TITLES[open.action] : ''} onClose={() => { if (!saving) setOpen(null); }}
        footer={open ? <KitButton flex title={open.action === 'refund' ? `Refund ${inr(open.request.amount || 0)}` : TITLES[open.action]} color={danger ? colors.error : undefined} busy={saving} onPress={save} /> : undefined}>
        <Text style={{ color: colors.textMid, fontSize: 13, marginBottom: 12 }}>{open?.request.service_label}: {open?.request.summary}</Text>
        {open?.action === 'quote' && <Field label="Total price (₹)" value={form.amount} keyboard="decimal-pad" onChange={(v) => change({ amount: v.replace(/[^\d.]/g, '') })} />}
        {open?.action === 'complete' && <Field label="PNR, booking ID or transaction ID" value={form.reference} caps="characters" maxLength={100} onChange={(reference) => change({ reference })} />}
        <Field label={danger ? 'Reason for the customer' : 'Note for the customer (optional)'} value={form.note} multiline maxLength={500} onChange={(note) => change({ note })} />
        {!!formError && <Text accessibilityRole="alert" style={{ color: colors.error, fontSize: 13 }}>{formError}</Text>}
      </Sheet>
    </SafeAreaView>
  );
}
