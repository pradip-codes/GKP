import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../Icon';
import { Sheet } from '../ScreenKit';
import { SubTabs } from '../SubTabs';
import { DailyTab, FaceTab, OfficesTab, RecordsTab } from './AttendanceTabs';

const TABS = [
  { key: 'daily', label: 'Daily', Tab: DailyTab },
  { key: 'records', label: 'Records', Tab: RecordsTab },
  { key: 'face', label: 'Face setup', Tab: FaceTab },
  { key: 'offices', label: 'Offices', Tab: OfficesTab },
] as const;

const RULES = [
  { icon: 'clock', title: 'Working hours', hint: 'Shift times, extra time and holidays', route: '/(app)/super-admin/working-hours' },
  { icon: 'alert-triangle', title: 'Penalty rules', hint: 'Deductions for late check-ins', route: '/(app)/super-admin/penalty-settings' },
];

/** Everybody's attendance. Shown on the Attendance page and in the Employees page. */
export function AttendancePanel() {
  const { colors } = useTheme();
  const router = useRouter();
  const [active, setActive] = useState<(typeof TABS)[number]['key']>('daily');
  const [rulesOpen, setRulesOpen] = useState(false);
  const Tab = TABS.find((t) => t.key === active)!.Tab;

  return (
    <View style={{ flex: 1 }}>
      <SubTabs
        tabs={TABS}
        active={active}
        onChange={setActive}
        right={(
          <TouchableOpacity onPress={() => setRulesOpen(true)} accessibilityRole="button" accessibilityLabel="Attendance rules" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="settings" size={19} color={colors.primary} />
          </TouchableOpacity>
        )}
      />
      <Tab />
      <Sheet visible={rulesOpen} title="Attendance rules" onClose={() => setRulesOpen(false)}>
        {RULES.map((r) => (
          <TouchableOpacity key={r.title} onPress={() => { setRulesOpen(false); router.push(r.route as any); }} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, marginBottom: 10 }}>
            <Icon name={r.icon} size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }}>{r.title}</Text>
              <Text style={{ fontSize: 12.5, color: colors.textMid, marginTop: 1 }}>{r.hint}</Text>
            </View>
            <Icon name="chevron-right" size={16} color={colors.textLight} />
          </TouchableOpacity>
        ))}
      </Sheet>
    </View>
  );
}
