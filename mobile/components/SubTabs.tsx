import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';

/** The second level of tabs, inside a page tab: one row of equal rounded buttons. */
export function SubTabs<T extends string>({ tabs, active, onChange, right }: {
  tabs: readonly { key: T; label: string }[]; active: T; onChange: (key: T) => void; right?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingTop: 10 }}>
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <TouchableOpacity key={t.key} onPress={() => onChange(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: on ? `${colors.primary}1F` : 'transparent' }}>
            <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: on ? '800' : '600', color: on ? colors.primary : colors.textMid }}>{t.label}</Text>
          </TouchableOpacity>
        );
      })}
      {right}
    </View>
  );
}
