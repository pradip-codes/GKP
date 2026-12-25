import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { POLICIES, POLICY_CONTACT, POLICY_UPDATED } from '../../data/policies';

const pointLetter = (i: number) => `(${String.fromCharCode(97 + i)})`;

export default function LegalScreen() {
  const { colors } = useTheme();
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  const [activeKey, setActiveKey] = useState(String(doc || 'privacy'));
  const policy = POLICIES.find((p) => p.key === activeKey) || POLICIES[0];

  const pageRef = useRef<any>(null);
  const tabsRef = useRef<any>(null);

  const select = (key: string) => {
    setActiveKey(key);
    pageRef.current?.scrollTo({ y: 0, animated: false });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.card }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/' as any))}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Icon name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{policy.label}</Text>
      </View>

      <View style={[styles.tabsRow, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.tabsLabel, { color: colors.textMid }]}>Policies:</Text>
        <ScrollView ref={tabsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {POLICIES.map((p) => {
            const active = p.key === policy.key;
            return (
              <TouchableOpacity
                key={p.key}
                onPress={() => select(p.key)}
                // Brings the opened policy into view when it is far to the right
                onLayout={active ? (e) => tabsRef.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 12), animated: false }) : undefined}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[styles.tab, { backgroundColor: active ? colors.primary : colors.bgSecondary, borderColor: active ? colors.primary : colors.border }]}
              >
                <Text style={[styles.tabText, { color: active ? '#FFFFFF' : colors.textMid }]}>{p.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView ref={pageRef} style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.page}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.issuer, { color: colors.textMid }]}>GHARKAPAISA TECHNOLOGIES</Text>
          <Text style={[styles.title, { color: colors.text }]}>{policy.title}</Text>
          <Text style={[styles.updated, { color: colors.textLight }]}>Last updated: {POLICY_UPDATED}</Text>
          <View style={[styles.rule, { backgroundColor: colors.border }]} />

          <Text style={[styles.body, { color: colors.textMid }]}>{policy.preamble}</Text>

          {policy.sections.map((section, s) => (
            <View key={section.title} style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>{s + 1}. {section.title}</Text>
              {section.clauses.map((clause, c) => {
                const { text, points } = typeof clause === 'string' ? { text: clause, points: undefined } : clause;
                return (
                  <View key={text} style={styles.clause}>
                    <Text style={[styles.clauseNo, { color: colors.textLight }]}>{s + 1}.{c + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.body, { color: colors.textMid }]}>{text}</Text>
                      {points?.map((point, i) => (
                        <View key={point} style={styles.point}>
                          <Text style={[styles.pointNo, { color: colors.textLight }]}>{pointLetter(i)}</Text>
                          <Text style={[styles.body, { color: colors.textMid, flex: 1 }]}>{point}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          ))}

          <View style={[styles.rule, { backgroundColor: colors.border, marginTop: 18 }]} />
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Contact and Grievance Officer</Text>
          {POLICY_CONTACT.map(({ label, value, url }) => (
            <Text key={label} style={[styles.body, { color: colors.textMid }]}>
              {label}:{' '}
              <Text style={url ? { color: colors.primary, fontWeight: '600' } : undefined} onPress={url ? () => Linking.openURL(url) : undefined}>
                {value}
              </Text>
            </Text>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1 },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 14, fontWeight: '700', marginLeft: 4 },
  tabsRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, borderBottomWidth: 1 },
  tabsLabel: { fontSize: 12, fontWeight: '700', marginRight: 8 },
  tabs: { gap: 8, paddingVertical: 9, paddingRight: 14 },
  tab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1 },
  tabText: { fontSize: 12, fontWeight: '600' },
  page: { padding: 12, paddingBottom: 32 },
  sheet: { borderWidth: 1, borderRadius: 10, padding: 16, width: '100%', maxWidth: 680, alignSelf: 'center' },
  issuer: { fontSize: 10, fontWeight: '700', letterSpacing: 1, textAlign: 'center' },
  title: { fontSize: 15, fontWeight: '800', textAlign: 'center', marginTop: 4 },
  updated: { fontSize: 11, textAlign: 'center', marginTop: 4 },
  rule: { height: 1, marginVertical: 12 },
  section: { marginTop: 16 },
  sectionTitle: { fontSize: 13, fontWeight: '700', marginBottom: 6 },
  clause: { flexDirection: 'row', marginBottom: 8 },
  clauseNo: { width: 32, fontSize: 12, lineHeight: 19, fontWeight: '600' },
  point: { flexDirection: 'row', marginTop: 4 },
  pointNo: { width: 24, fontSize: 12, lineHeight: 19 },
  body: { fontSize: 12.5, lineHeight: 19 },
});
