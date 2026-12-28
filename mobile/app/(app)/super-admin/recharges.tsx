import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KitButton, ListState, Pills, ScreenHeader, apiError } from '../../../components/ScreenKit';
import { useTheme } from '../../../contexts/ThemeContext';
import apiClient from '../../../services/api';

type Status = 'SUCCESS' | 'PENDING' | 'FAILED';
interface Recharge {
  id: string; service: string; operator_name: string; customer_number: string; amount: string; status: Status;
  request_id: string; operator_ref: string | null; message: string | null; created_at: string;
}

const FILTERS = [{ value: 'ALL', label: 'All' }, { value: 'PENDING', label: 'Pending' }, { value: 'SUCCESS', label: 'Successful' }, { value: 'FAILED', label: 'Refunded' }] as const;
const STATUS_COLOR: Record<Status, string> = { SUCCESS: '#059669', PENDING: '#D97706', FAILED: '#DC2626' };
const LIMIT = 20;
const inr = (value: number | string) => `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Every partner recharge and bill payment, and the RechargKit balance they are paid from. */
export default function RechargesScreen() {
  const { colors } = useTheme();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('ALL');
  const [rows, setRows] = useState<Recharge[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [balance, setBalance] = useState('');
  const [resolving, setResolving] = useState('');
  const latest = useRef(0); // a slow reply for an earlier filter must not replace the current list

  const load = useCallback(async (next: number) => {
    const call = ++latest.current;
    setLoading(true);
    setError('');
    try {
      const { data } = (await apiClient.get('/recharge/admin/transactions', { params: { page: next, limit: LIMIT, ...(filter === 'ALL' ? {} : { status: filter }) } })).data;
      if (call !== latest.current) return;
      setRows((old) => (next === 1 ? data.transactions : [...old, ...data.transactions.filter((t: Recharge) => !old.some((o) => o.id === t.id))]));
      if (data.transactions.length || next === 1) setTotal(data.total);
      setPage(next);
    } catch (e) {
      if (call === latest.current) setError(apiError(e, 'Could not load recharges.'));
    } finally {
      if (call === latest.current) setLoading(false);
    }
  }, [filter]);

  const loadBalance = useCallback(async () => {
    try {
      setBalance(inr((await apiClient.get('/recharge/admin/balance', { timeout: 60000 })).data.data.wallet_amount));
    } catch (e) {
      setBalance(apiError(e, 'Not available'));
    }
  }, []);

  useEffect(() => { setRows([]); load(1); }, [load]);
  useEffect(() => { loadBalance(); }, [loadBalance]);

  const resolve = async (txn: Recharge, status: 'SUCCESS' | 'FAILED') => {
    setResolving(txn.id);
    try {
      await apiClient.post(`/recharge/admin/transactions/${txn.id}/resolve`, { status });
    } catch (e) {
      Alert.alert('Not Updated', apiError(e, 'Please try again.'));
    } finally { setResolving(''); }
    load(1);
  };

  const confirm = (txn: Recharge, status: 'SUCCESS' | 'FAILED') => Alert.alert(
    status === 'FAILED' ? 'Refund this payment?' : 'Mark as successful?',
    `${status === 'FAILED' ? `${inr(txn.amount)} goes back to the partner's wallet.` : 'The partner will not get a refund.'} Check order ${txn.request_id} in the RechargKit panel first. This cannot be undone.`,
    [{ text: 'Cancel', style: 'cancel' }, { text: status === 'FAILED' ? 'Refund' : 'Mark successful', style: status === 'FAILED' ? 'destructive' : 'default', onPress: () => resolve(txn, status) }],
  );

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Recharges" subtitle={`RechargKit balance: ${balance || 'loading...'}`} />
      <FlatList
        data={rows}
        keyExtractor={(txn) => txn.id}
        contentContainerStyle={{ padding: 16 }}
        refreshing={false}
        onRefresh={() => { load(1); loadBalance(); }}
        ListHeaderComponent={<Pills options={FILTERS} selected={filter} onPress={setFilter} />}
        ListEmptyComponent={<ListState loading={loading} error={error} empty emptyText="No recharges found." onRetry={() => load(1)} />}
        renderItem={({ item: txn }) => (
          <View style={{ paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13.5 }}>{txn.operator_name} · {txn.customer_number}</Text>
                <Text style={{ color: colors.textMid, fontSize: 11.5, marginTop: 2 }}>{txn.service} · {new Date(txn.created_at).toLocaleString('en-IN')}</Text>
                <Text selectable style={{ color: colors.textMid, fontSize: 11.5 }}>{txn.request_id}{txn.operator_ref ? ` · ${txn.operator_ref}` : ''}</Text>
                {txn.status === 'FAILED' && !!txn.message && <Text style={{ color: colors.textMid, fontSize: 11.5 }}>{txn.message}</Text>}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13.5 }}>{inr(txn.amount)}</Text>
                <Text style={{ color: STATUS_COLOR[txn.status], fontWeight: '700', fontSize: 11 }}>{txn.status === 'FAILED' ? 'REFUNDED' : txn.status}</Text>
              </View>
            </View>
            {txn.status === 'PENDING' && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <KitButton flex outline title="Successful" disabled={!!resolving} onPress={() => confirm(txn, 'SUCCESS')} />
                <KitButton flex outline title="Refund" color={colors.error} busy={resolving === txn.id} disabled={!!resolving} onPress={() => confirm(txn, 'FAILED')} />
              </View>
            )}
          </View>
        )}
        ListFooterComponent={rows.length === 0 ? undefined : loading ? <ActivityIndicator color={colors.primary} style={{ margin: 16 }} />
          : error ? <ListState error={error} onRetry={() => load(page + 1)} />
            : rows.length < total ? <View style={{ marginTop: 12 }}><KitButton outline title="Load more" onPress={() => load(page + 1)} /></View> : undefined}
      />
    </SafeAreaView>
  );
}
