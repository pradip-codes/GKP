import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Image, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Icon, IconName } from './Icon';
import apiClient from '../services/api';
import { resolveMediaUrl } from '../services/messenger.service';
import { GROUP_PAGES, ProductTile, groupByCompany, groupByType } from '../utils/productGroups';

type TileKind = 'company' | 'type';

interface ProductGroupGridProps {
  /** credit_card, loans or insurance */
  group: string;
  products: any[];
  search: string;
  onOpen: (kind: TileKind, key: string) => void;
}

const FILTERS = [['all', 'All Banks'], ['private', 'Private Banks'], ['psu', 'PSU Banks']] as const;
const SORTS = [['default', 'Default'], ['most', 'Most Products'], ['name', 'Name A-Z']] as const;

/** First view of a product page: every company (or product type) with its number of products. */
export const ProductGroupGrid: React.FC<ProductGroupGridProps> = ({ group, products, search, onOpen }) => {
  const page = GROUP_PAGES[group];
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const tileWidth = width >= 1024 ? '23.8%' : width >= 768 ? '31.8%' : '48.5%';
  const [kind, setKind] = useState<TileKind>('company');
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>('default');
  const [banks, setBanks] = useState<any[]>([]);

  // Only for the order and logos; the tiles themselves come from the products
  useEffect(() => {
    apiClient.get('/banks', { params: { limit: 100 } })
      .then((res) => { if (Array.isArray(res.data?.data)) setBanks(res.data.data); })
      .catch(() => {});
  }, []);

  const canFilter = kind === 'company' && !!page.bankFilter;
  const tiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (kind === 'company' ? groupByCompany(group, products, banks) : groupByType(group, products)).filter((t) =>
      (!q || t.name.toLowerCase().includes(q)) && (!canFilter || filter === 'all' || (filter === 'psu') === !!t.isPsu));
    if (sort === 'most') list.sort((a, b) => b.count - a.count);
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [group, products, banks, search, kind, canFilter, filter, sort]);

  const chip = (key: string, label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.chip, { backgroundColor: active ? colors.primarySoft : colors.card, borderColor: active ? colors.primary : colors.border }]}
    >
      <Text style={[styles.chipText, { color: active ? colors.primary : colors.textMid }]}>{label}</Text>
    </TouchableOpacity>
  );

  const renderTile = (tile: ProductTile) => {
    const accent = isDark ? colors.text : tile.accent;
    const logo = resolveMediaUrl(tile.logo);
    const unit = tile.count === 1 ? page.unit : `${page.unit}s`;
    return (
      <TouchableOpacity
        key={tile.key}
        onPress={() => onOpen(kind, tile.key)}
        disabled={!tile.count}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={tile.count ? `${tile.name}, ${tile.count} ${unit}` : `${tile.name}, coming soon`}
        style={[styles.tile, { width: tileWidth, borderColor: `${tile.accent}${isDark ? '88' : '40'}`, backgroundColor: isDark ? colors.card : `${tile.accent}0F`, borderBottomColor: tile.accent, opacity: tile.count ? 1 : 0.6 }]}
      >
        <View style={styles.tileTop}>
          <View style={[styles.logoBox, { borderColor: `${tile.accent}55` }]}>
            {logo ? (
              <Image source={{ uri: logo }} style={styles.logo} resizeMode="contain" />
            ) : tile.icon ? (
              <Icon name={tile.icon as IconName} size={18} color={tile.accent} />
            ) : (
              <Text style={{ fontSize: 12, fontWeight: '900', color: tile.accent }}>{tile.name.slice(0, 2).toUpperCase()}</Text>
            )}
          </View>
          <Text style={[styles.name, { color: accent }]} numberOfLines={2}>{tile.name}</Text>
        </View>
        <View>
          <Text style={[styles.count, { color: accent }]}>{tile.count}</Text>
          <Text style={[styles.countLabel, { color: colors.textMid }]}>{unit}</Text>
        </View>
        <View style={[styles.explore, { borderTopColor: `${tile.accent}30` }]}>
          <Text style={[styles.exploreText, { color: accent }]}>{tile.count ? page.explore : 'Coming Soon'}</Text>
          {tile.count > 0 && <Icon name="arrow-forward" size={13} color={accent} />}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View>
      <View style={[styles.tabs, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}>
        {([['company', page.companies], ['type', page.types]] as [TileKind, string][]).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            onPress={() => setKind(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: kind === key }}
            style={[styles.tab, kind === key && { backgroundColor: '#0D5CAB' }]}
          >
            <Text style={[styles.tabText, { color: kind === key ? '#FFFFFF' : colors.textMid }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {canFilter && FILTERS.map(([key, label]) => chip(key, label, filter === key, () => setFilter(key)))}
        {canFilter && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
        {SORTS.map(([key, label]) => chip(key, label, sort === key, () => setSort(key)))}
      </ScrollView>
      {tiles.length > 0 ? (
        <View style={styles.grid}>{tiles.map(renderTile)}</View>
      ) : (
        <Text style={[styles.empty, { color: colors.textLight }]}>Nothing found</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, padding: 4, gap: 4 },
  tab: { flex: 1, minHeight: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 13, fontWeight: '800' },
  chips: { gap: 8, paddingVertical: 12, alignItems: 'center' },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 12, fontWeight: '700' },
  divider: { width: 1, height: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  tile: { borderWidth: 1, borderBottomWidth: 4, borderRadius: 14, padding: 10, gap: 10, justifyContent: 'space-between' },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  logoBox: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, padding: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  logo: { width: '100%', height: '100%' },
  name: { flex: 1, fontSize: 13, fontWeight: '800', lineHeight: 17 },
  count: { fontSize: 22, fontWeight: '900', lineHeight: 26 },
  countLabel: { fontSize: 11, fontWeight: '700' },
  explore: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 8 },
  exploreText: { fontSize: 12, fontWeight: '800' },
  empty: { textAlign: 'center', paddingVertical: 32, fontSize: 13 },
});
