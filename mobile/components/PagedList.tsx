import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import apiClient from '../services/api';
import { Icon } from './Icon';
import { apiError, KitButton, ListState } from './ScreenKit';

/** Search box, server paging and the list itself, shared by the pages that show long lists. */

export function SearchBar({ value, onChange, placeholder, onFilter, filterCount = 0 }: {
  value: string; onChange: (v: string) => void; placeholder: string; onFilter?: () => void; filterCount?: number;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.inputBg }}>
        <Icon name="search" size={16} color={colors.textLight} />
        <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.textLight} autoCorrect={false} accessibilityLabel={placeholder} style={{ flex: 1, minWidth: 0, fontSize: 14, color: colors.text, paddingVertical: 8 }} />
        {!!value && <TouchableOpacity onPress={() => onChange('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search"><Icon name="x" size={16} color={colors.textLight} /></TouchableOpacity>}
      </View>
      {onFilter && <KitButton title={filterCount ? `Filter (${filterCount})` : 'Filter'} onPress={onFilter} outline={!filterCount} />}
    </View>
  );
}

export function useDebounced(value: string, ms = 350) {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return late;
}

/** Loads a server list page by page; changing a filter starts again from page one. */
export function usePagedList<T>(url: string, params: Record<string, string | undefined>, listKey = '') {
  const [rows, setRows] = useState<T[]>([]);
  const [data, setData] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<'loading' | 'refreshing' | 'more' | 'idle'>('loading');
  const [error, setError] = useState('');
  const latest = useRef(0);
  const key = JSON.stringify(params);

  const load = useCallback(async (next: number, how: 'loading' | 'refreshing' | 'more') => {
    const request = ++latest.current;
    setState(how);
    setError('');
    try {
      const res = await apiClient.get(url, { params: { ...JSON.parse(key), page: next, limit: 30 } });
      if (request !== latest.current) return; // a newer filter is already loading
      // Some lists come as { data: { <listKey>, pagination } }, others as { data: [...], total, totalPages }
      const plain = Array.isArray(res.data?.data);
      const d = plain ? { pagination: res.data } : res.data?.data || {};
      const list = plain ? res.data.data : Array.isArray(d[listKey]) ? d[listKey] : [];
      setRows((prev) => (next === 1 ? list : [...prev, ...list]));
      setData(d);
      setPage(next);
    } catch (e) {
      if (request !== latest.current) return;
      if (next === 1) setRows([]);
      setError(apiError(e, 'Could not load the list. Please try again.'));
    }
    setState('idle');
  }, [url, key, listKey]);

  useEffect(() => {
    load(1, 'loading');
    return () => { latest.current++; };
  }, [load]);

  const total = Number(data?.pagination?.totalRecords ?? data?.pagination?.total ?? 0);
  return {
    rows, data, error, state, total,
    hasMore: page < Number(data?.pagination?.totalPages || 1),
    reload: () => load(1, 'refreshing'),
    more: () => load(page + 1, 'more'),
  };
}

/** The list: header, rows, loading / error / empty, and "show more". */
export function PagedFlatList<T>({ list, header, renderItem, keyOf, emptyText, jump }: {
  list: ReturnType<typeof usePagedList<T>>; header: React.ReactElement; renderItem: (item: T, index: number) => React.ReactElement; keyOf: (item: T, index: number) => string; emptyText: string;
  /** When `key` changes to anything but ALL, scrolls to `y` once the new rows are in. */
  jump?: { key: string; y: number };
}) {
  const { colors } = useTheme();
  const { state, rows, error, hasMore, total } = list;
  const ref = useRef<FlatList<T>>(null);
  const lastKey = useRef(jump?.key);
  useEffect(() => {
    if (state !== 'idle' || !jump || lastKey.current === jump.key) return;
    lastKey.current = jump.key;
    if (jump.key === 'ALL') return;
    const timer = setTimeout(() => ref.current?.scrollToOffset({ offset: jump.y, animated: true }), 80);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <FlatList
      ref={ref}
      data={state === 'loading' ? [] : rows}
      keyExtractor={keyOf}
      renderItem={({ item, index }) => renderItem(item, index)}
      contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={state === 'refreshing'} onRefresh={list.reload} colors={[colors.primary]} tintColor={colors.primary} />}
      ListHeaderComponent={header}
      ListEmptyComponent={<ListState loading={state === 'loading'} error={error} empty emptyText={emptyText} onRetry={list.reload} />}
      ListFooterComponent={rows.length > 0 && state !== 'loading' ? (
        <View style={{ gap: 8, paddingTop: 4 }}>
          {!!error && <Text style={{ textAlign: 'center', fontSize: 13, color: colors.error }}>{error}</Text>}
          {hasMore && <KitButton title={`Show more (${Math.max(0, total - rows.length)} left)`} onPress={list.more} busy={state === 'more'} outline />}
        </View>
      ) : undefined}
    />
  );
}
