import React from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, KeyboardTypeOptions, Modal, ScrollView, KeyboardAvoidingView, Platform, StyleProp, ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { spacing } from '../theme/spacing';
import { isSuperAdminPanelRole } from '../utils/subAdminUtils';
import { Icon } from './Icon';
import { LogoLoader } from './LogoLoader';

/** Small building blocks shared by the management and form screens. */

export const apiError = (e: any, fallback: string): string =>
  e?.response?.data?.message || e?.message || fallback;

/**
 * Back arrow, page name and the page's own buttons. The Super Admin panel shows only the buttons;
 * its arrow appears just where onBack steps back inside the page.
 */
export function ScreenHeader({ title, subtitle, right, onBack }: { title: string; subtitle?: string; right?: React.ReactNode; onBack?: () => void }) {
  const { colors } = useTheme();
  const { userRole } = useAuth();
  const plain = isSuperAdminPanelRole(userRole);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/' as any));
  if (plain && !onBack && !right) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: spacing.md, paddingVertical: plain ? 6 : spacing.md, minHeight: plain ? 48 : undefined, borderBottomWidth: plain ? 0 : 1, borderBottomColor: colors.border, backgroundColor: plain ? colors.bg : colors.card }}>
      {(!plain || !!onBack) && (
        <TouchableOpacity onPress={onBack || goBack} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Go back from ${title}`}>
          <Icon name="arrow-left" size={plain ? 24 : 20} color={colors.text} />
        </TouchableOpacity>
      )}
      <View style={{ flex: 1 }}>
        {!plain && <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{title}</Text>}
        {!plain && !!subtitle && <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

/** Shown while a page or list loads: the turning logo in the Super Admin panel, a spinner in the others. */
export function PageLoader({ color, style }: { color?: string; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const { userRole } = useAuth();
  if (!isSuperAdminPanelRole(userRole)) return <ActivityIndicator size="large" color={color || colors.primary} style={style} />;
  return <View accessible accessibilityLabel="Loading" style={style}><LogoLoader size={84} /></View>;
}

export function KitButton({ title, onPress, icon, color, outline, busy, disabled, flex, large }: {
  title: string; onPress: () => void; icon?: string; color?: string; outline?: boolean; busy?: boolean; disabled?: boolean; flex?: boolean; large?: boolean;
}) {
  const { colors } = useTheme();
  const tint = color || colors.primary;
  const fg = outline ? tint : '#fff';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
      style={{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: large ? 50 : 40, paddingHorizontal: 14, paddingVertical: 9,
        borderRadius: 10, borderWidth: 1, borderColor: tint, backgroundColor: outline ? 'transparent' : tint, opacity: busy || disabled ? 0.55 : 1, ...(flex ? { flex: 1 } : {}),
      }}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon ? <Icon name={icon} size={15} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: large ? 15 : 13 }}>{title}</Text>
    </TouchableOpacity>
  );
}

export function Field({ label, value, onChange, placeholder, keyboard, multiline, maxLength, caps, secure, hint, error, editable = true, icon, prefix }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; keyboard?: KeyboardTypeOptions; multiline?: boolean;
  maxLength?: number; caps?: 'none' | 'characters' | 'words' | 'sentences'; secure?: boolean; hint?: string; error?: string; editable?: boolean; icon?: string; prefix?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>{label}</Text>
      <View style={{
        flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: error ? colors.error : colors.inputBorder, backgroundColor: colors.inputBg,
        borderRadius: 10, opacity: editable ? 1 : 0.6,
      }}>
        {!!icon && <View style={{ paddingLeft: 12 }}><Icon name={icon} size={17} color={error ? colors.error : colors.textLight} /></View>}
        {!!prefix && <Text style={{ paddingLeft: 10, fontSize: 14, fontWeight: '700', color: colors.textMid }}>{prefix}</Text>}
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textLight}
          keyboardType={keyboard}
          multiline={multiline}
          maxLength={maxLength}
          autoCapitalize={caps}
          autoCorrect={false}
          secureTextEntry={secure}
          editable={editable}
          accessibilityLabel={label}
          style={{
            flex: 1, color: colors.text, paddingHorizontal: icon || prefix ? 10 : 12, paddingVertical: 10, fontSize: 14,
            minHeight: multiline ? 78 : 42, textAlignVertical: multiline ? 'top' : 'center',
          }}
        />
      </View>
      {!!(error || hint) && <Text style={{ fontSize: 11, color: error ? colors.error : colors.textLight, marginTop: 4 }}>{error || hint}</Text>}
    </View>
  );
}

/** Single or multiple choice shown as wrapping pills. */
export function Pills<T extends string>({ label, options, selected, onPress }: {
  label?: string; options: readonly { value: T; label: string }[]; selected: T | readonly T[]; onPress: (v: T) => void;
}) {
  const { colors } = useTheme();
  const isOn = (v: T) => (Array.isArray(selected) ? selected.includes(v) : selected === v);
  return (
    <View style={{ marginBottom: 12 }}>
      {!!label && <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>{label}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {options.map((o) => {
          const on = isOn(o.value);
          return (
            <TouchableOpacity
              key={o.value}
              onPress={() => onPress(o.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.card }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: on ? '#fff' : colors.textMid }}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

/** Loading / error / empty placeholder. Renders nothing once there is content to show. */
export function ListState({ loading, error, empty, emptyText, onRetry }: {
  loading?: boolean; error?: string; empty?: boolean; emptyText?: string; onRetry?: () => void;
}) {
  const { colors } = useTheme();
  if (loading) return <PageLoader style={{ marginVertical: 36 }} />;
  if (error) {
    return (
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 32 }}>
        <Text style={{ color: colors.error, textAlign: 'center', fontSize: 13 }}>{error}</Text>
        {onRetry && <KitButton title="Try again" onPress={onRetry} outline />}
      </View>
    );
  }
  if (empty) return <Text style={{ color: colors.textLight, textAlign: 'center', paddingVertical: 32, fontSize: 13 }}>{emptyText || 'Nothing to show yet.'}</Text>;
  return null;
}

/** Bottom sheet with a title, scrolling body and fixed footer. */
export function Sheet({ visible, title, onClose, children, footer }: {
  visible: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode;
}) {
  const { colors } = useTheme();
  // Keeps the last button above the phone's navigation bar
  const bottom = Math.max(spacing.md, useSafeAreaInsets().bottom + 8);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
        <View style={{ maxHeight: '90%', backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: colors.text }}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="x" size={20} color={colors.textMid} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.md, paddingBottom: footer ? spacing.md : bottom }}>{children}</ScrollView>
          {footer && <View style={{ flexDirection: 'row', gap: 10, padding: spacing.md, paddingBottom: bottom, borderTopWidth: 1, borderTopColor: colors.border }}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Label, value and a proportional bar. */
export function BarRow({ label, value, max, display, color }: { label: string; value: number; max: number; display?: string; color?: string }) {
  const { colors } = useTheme();
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <View style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
        <Text style={{ flex: 1, fontSize: 12.5, color: colors.textMid }} numberOfLines={1}>{label}</Text>
        <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>{display ?? String(value)}</Text>
      </View>
      <View style={{ height: 7, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
        <View style={{ height: 7, borderRadius: 4, width: `${pct}%`, backgroundColor: color || colors.primary }} />
      </View>
    </View>
  );
}
