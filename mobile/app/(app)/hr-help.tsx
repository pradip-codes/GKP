import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import { FaqAccordion } from '../../components/FaqAccordion';

// Dedicated HR Help & FAQ page — mirrors the website HR panel knowledge base.
export default function HRHelpScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const router = useRouter();
  const cardBg = isDark ? colors.card : '#FFFFFF';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, paddingTop: spacing.lg }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 10 }}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.overline}>{t('hr.attendanceDept', 'HR Department')}</Text>
          <Text style={styles.title}>{t('hr.helpFaq', 'HR Help & FAQ')}</Text>
          <Text style={styles.subtitle}>{t('hr.helpFaqSub', 'Candidate pipeline, payroll, onboarding & daily HR operations')}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: 60, gap: 14 }}>
        <FaqAccordion categories={['general', 'hr', 'employee']} title={t('hr.helpFaq', 'HR Help & FAQ')} />

        <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginBottom: 6 }}>
            {t('hr.stillNeedHelp', 'Still need help?')}
          </Text>
          <Text style={{ fontSize: 12.5, color: colors.textMid, marginBottom: 12 }}>
            {t('hr.helpContactSub', 'Raise a support ticket and our team will get back to you.')}
          </Text>
          <TouchableOpacity
            style={[styles.supportBtn, { backgroundColor: colors.teal }]}
            onPress={() => router.push('/(app)/support' as any)}
          >
            <Icon name="headset" size={16} color="#FFF" />
            <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>{t('hr.contactSupport', 'Contact Support')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  overline: { fontSize: 11, fontWeight: '800', color: colors.teal, letterSpacing: 1, textTransform: 'uppercase' },
  title: { fontSize: 20, fontWeight: '900', color: colors.text },
  subtitle: { fontSize: 11.5, color: colors.textMid, marginTop: 1 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  supportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, paddingVertical: 12 },
});
