import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Icon } from './Icon';
import { Sheet } from './ScreenKit';

export interface CompareItem {
  id: string;
  name: string;
  bank: string;
  image?: string | null;
  /** Same labels in the same order for every item; an empty value shows as a dash */
  rows: { label: string; value: string; strong?: boolean }[];
  features: string[];
}

const Picture = ({ item, size }: { item: CompareItem; size: number }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.picture, { width: size, height: size, borderColor: colors.border }]}>
      {item.image
        ? <Image source={{ uri: item.image }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
        : <Icon name="card" size={size * 0.5} color={colors.primary} />}
    </View>
  );
};

/** Stays above the bottom bar while choosing: the first item, the second (or what to do next), and Compare. */
export function CompareBar({ items, noun, onRemove, onClear, onCompare }: {
  items: CompareItem[]; noun: string; onRemove: (id: string) => void; onClear: () => void; onCompare: () => void;
}) {
  const { colors } = useTheme();
  if (!items.length) return null;
  const ready = items.length === 2;
  return (
    <View style={[styles.bar, { backgroundColor: colors.card, borderColor: colors.primary }]}>
      <View style={styles.barTop}>
        <Text style={[styles.barTitle, { color: colors.text }]} accessibilityLiveRegion="polite">
          {ready ? `2 ${noun}s selected. Ready to compare.` : `1 ${noun} selected. Choose 1 more.`}
        </Text>
        <TouchableOpacity onPress={onClear} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear selection">
          <Text style={[styles.clear, { color: colors.textMid }]}>Clear</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.slots}>
        {items.map((item) => (
          <View key={item.id} style={[styles.slot, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]}>
            <Picture item={item} size={30} />
            <Text style={[styles.slotName, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
            <TouchableOpacity onPress={() => onRemove(item.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}>
              <Icon name="x" size={15} color={colors.textMid} />
            </TouchableOpacity>
          </View>
        ))}
        {!ready && (
          <View style={[styles.slot, styles.emptySlot, { borderColor: colors.textLight }]}>
            <Icon name="plus" size={15} color={colors.textMid} />
            <Text style={[styles.slotName, { color: colors.textMid }]} numberOfLines={2}>Tap Compare on another {noun}</Text>
          </View>
        )}
      </View>
      {ready && (
        <TouchableOpacity onPress={onCompare} activeOpacity={0.9} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.primary }]}>
          <Text style={styles.buttonText}>Compare Now</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/** The two items side by side. */
export function CompareSheet({ visible, items, noun, onClose, onClear, onApply }: {
  visible: boolean; items: CompareItem[]; noun: string; onClose: () => void; onClear: () => void; onApply: (id: string) => void;
}) {
  const { colors } = useTheme();
  const both = items.length === 2;
  // A line that is empty for both says nothing
  const rows = both ? items[0].rows.map((r, i) => ({ ...r, values: items.map((it) => it.rows[i]?.value) })).filter((r) => r.values.some(Boolean)) : [];
  return (
    <Sheet
      visible={visible && both}
      title={`Compare ${noun[0].toUpperCase()}${noun.slice(1)}s`}
      onClose={onClose}
      footer={
        <TouchableOpacity onPress={onClear} accessibilityRole="button" style={[styles.reset, { borderColor: colors.border }]}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMid }}>Choose Different {noun[0].toUpperCase()}{noun.slice(1)}s</Text>
        </TouchableOpacity>
      }
    >
      <View style={styles.columns}>
        {items.map((it) => (
          <View key={it.id} style={[styles.head, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Picture item={it} size={48} />
            <Text style={[styles.headName, { color: colors.text }]} numberOfLines={3}>{it.name}</Text>
            <Text style={{ fontSize: 12, color: colors.textMid, textAlign: 'center' }} numberOfLines={2}>{it.bank}</Text>
            <TouchableOpacity onPress={() => onApply(it.id)} accessibilityRole="button" accessibilityLabel={`Apply for ${it.name}`} style={[styles.apply, { backgroundColor: colors.primary }]}>
              <Text style={styles.buttonText}>Apply</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r.label} style={[styles.row, { borderBottomColor: colors.border }]}>
          <Text style={[styles.rowLabel, { color: colors.textMid }]}>{r.label}</Text>
          <View style={styles.columns}>
            {r.values.map((v, i) => (
              <Text key={items[i].id} style={[styles.value, { color: colors.text }, r.strong && { color: '#059669', fontSize: 15, fontWeight: '800' }]}>{v || '—'}</Text>
            ))}
          </View>
        </View>
      ))}
      {items.some((it) => it.features.length > 0) && (
        <View style={styles.row}>
          <Text style={[styles.rowLabel, { color: colors.textMid }]}>Key features</Text>
          <View style={styles.columns}>
            {items.map((it) => (
              <View key={it.id} style={{ flex: 1, gap: 6 }}>
                {it.features.length ? it.features.map((f, i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: 6 }}>
                    <Icon name="check" size={13} color="#059669" />
                    <Text style={[styles.feature, { color: colors.text }]}>{f}</Text>
                  </View>
                )) : <Text style={[styles.value, { color: colors.text }]}>—</Text>}
              </View>
            ))}
          </View>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  picture: { borderRadius: 8, borderWidth: 1, padding: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  bar: { marginHorizontal: 12, marginVertical: 8, borderWidth: 1.5, borderRadius: 14, padding: 10, gap: 8 },
  barTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  barTitle: { flex: 1, fontSize: 13, fontWeight: '800' },
  clear: { fontSize: 12.5, fontWeight: '700' },
  slots: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 10, padding: 6, minHeight: 44 },
  emptySlot: { borderStyle: 'dashed', paddingHorizontal: 10 },
  slotName: { flex: 1, fontSize: 11.5, lineHeight: 15, fontWeight: '700' },
  button: { borderRadius: 10, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  columns: { flexDirection: 'row', gap: 10 },
  head: { flex: 1, alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 14, padding: 10 },
  headName: { fontSize: 13.5, fontWeight: '800', textAlign: 'center', lineHeight: 18 },
  apply: { alignSelf: 'stretch', marginTop: 'auto', borderRadius: 9, minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  row: { paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  rowLabel: { fontSize: 11.5, fontWeight: '700', marginBottom: 5 },
  value: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  feature: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  reset: { flex: 1, borderWidth: 1, borderRadius: 10, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
});
