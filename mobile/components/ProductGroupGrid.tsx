import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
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
  /** Which tab is open first */
  initialKind?: TileKind;
  /** When the page's own buttons already choose between the two tabs */
  hideTabs?: boolean;
}

const SHORT_UNITS: Record<string, string> = { credit_card: 'Card', loans: 'Loan', insurance: 'Plan' };

/** First view of a product page: every company (or product type) with its number of products. */
export const ProductGroupGrid: React.FC<ProductGroupGridProps> = ({ group, products, search, onOpen, initialKind = 'company', hideTabs = false }) => {
  const page = GROUP_PAGES[group];
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  // On a phone: three small tiles in a row
  const compact = width < 768;
  const tileWidth = compact ? '31%' : width >= 1024 ? '23.8%' : width >= 768 ? '31.8%' : '48.5%';
  const [kind, setKind] = useState<TileKind>(initialKind);
  const [banks, setBanks] = useState<any[]>([]);

  // Only for the order and logos; the tiles themselves come from the products
  useEffect(() => {
    apiClient.get('/banks', { params: { limit: 100 } })
      .then((res) => { if (Array.isArray(res.data?.data)) setBanks(res.data.data); })
      .catch(() => {});
  }, []);

  const tiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (kind === 'company' ? groupByCompany(group, products, banks) : groupByType(group, products)).filter((t) =>
      !q || t.name.toLowerCase().includes(q));
  }, [group, products, banks, search, kind]);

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
        style={[styles.tile, compact && styles.compactTile, { width: tileWidth, borderColor: `${tile.accent}${isDark ? '88' : '40'}`, backgroundColor: isDark ? colors.card : `${tile.accent}0F`, borderBottomColor: tile.accent, opacity: tile.count ? 1 : 0.6 }]}
      >
        <View style={[styles.tileTop, compact && styles.compactTop]}>
          <View style={[styles.logoBox, compact && styles.compactLogo, { borderColor: `${tile.accent}55` }]}>
            {logo ? (
              <Image source={{ uri: logo }} style={styles.logo} resizeMode="contain" />
            ) : tile.icon ? (
              <Icon name={tile.icon as IconName} size={18} color={tile.accent} />
            ) : (
              <Text style={{ fontSize: 12, fontWeight: '900', color: tile.accent }}>{tile.name.slice(0, 2).toUpperCase()}</Text>
            )}
          </View>
          <Text style={[styles.name, compact && styles.compactName, { color: accent }]} numberOfLines={2}>{tile.name}</Text>
        </View>
        {compact ? (
          <Text style={[styles.compactCount, { color: tile.count ? accent : colors.textMid }]}>{tile.count ? `${tile.count} ${SHORT_UNITS[group]}${tile.count === 1 ? '' : 's'}` : 'Coming Soon'}</Text>
        ) : (
          <>
            <View>
              <Text style={[styles.count, { color: accent }]}>{tile.count}</Text>
              <Text style={[styles.countLabel, { color: colors.textMid }]}>{unit}</Text>
            </View>
            <View style={[styles.explore, { borderTopColor: `${tile.accent}30` }]}>
              <Text style={[styles.exploreText, { color: accent }]}>{tile.count ? page.explore : 'Coming Soon'}</Text>
              {tile.count > 0 && <Icon name="arrow-forward" size={13} color={accent} />}
            </View>
          </>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View>
      {!hideTabs && <View style={[styles.tabs, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}>
        {([['company', page.companies], ['type', page.types]] as [TileKind, string][]).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            onPress={() => setKind(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: kind === key }}
            style={[styles.tab, kind === key && { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.tabText, { color: kind === key ? '#FFFFFF' : colors.textMid }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>}
      <View style={{ height: 12 }} />
      {tiles.length > 0 ? (
        <View style={[styles.grid, compact && { gap: 8 }]}>{tiles.map(renderTile)}</View>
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
  compactTile: { paddingHorizontal: 6, gap: 6, alignItems: 'center' },
  compactTop: { flexDirection: 'column', gap: 6, alignSelf: 'stretch' },
  compactLogo: { width: '94%', height: 44, paddingHorizontal: 6 },
  compactName: { flex: 0, fontSize: 12, lineHeight: 15, minHeight: 30, textAlign: 'center' },
  compactCount: { fontSize: 12, fontWeight: '800', textAlign: 'center' },
  empty: { textAlign: 'center', paddingVertical: 32, fontSize: 13 },
});
