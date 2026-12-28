import React, { useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, StyleProp, Text, TextInput, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { searchBanks } from '../utils/bankSearch';
import { Icon } from './Icon';

/** Bank name field: opens a searchable list of Indian banks. A bank that is not listed can still be typed. */
export function BankPicker({ value, onChange, label, error, disabled, style }: {
  value: string; onChange: (bank: string) => void; label?: string; error?: string; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const found = useMemo(() => (open ? searchBanks(query) : []), [open, query]);
  const typed = query.trim().replace(/\s+/g, ' ');
  const canUseTyped = typed.length >= 3 && !found.some((bank) => bank.toLowerCase() === typed.toLowerCase());
  const close = () => { setOpen(false); setQuery(''); };
  const choose = (bank: string) => { onChange(bank); close(); };

  return (
    <View style={label ? { marginBottom: 12 } : undefined}>
      {!!label && <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 }}>{label}</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Bank name, ${value || 'not selected'}`} accessibilityState={{ disabled }} disabled={disabled} onPress={() => setOpen(true)}
        style={[{ borderWidth: 1, borderColor: error ? colors.error : colors.inputBorder, backgroundColor: colors.inputBg, borderRadius: 10, minHeight: 46, paddingHorizontal: 12 }, style, { flexDirection: 'row', alignItems: 'center', opacity: disabled ? 0.6 : 1 }]}>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: value ? colors.text : colors.textLight }}>{value || 'Select bank'}</Text>
        <Icon name="chevron-down" size={16} color={colors.textLight} />
      </TouchableOpacity>
      {!!error && <Text style={{ fontSize: 12, color: colors.error, marginTop: 4 }}>{error}</Text>}

      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <View style={{ height: '85%', backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
              <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: colors.text }}>Select bank</Text>
              <TouchableOpacity onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"><Icon name="x" size={20} color={colors.textMid} /></TouchableOpacity>
            </View>
            <TextInput autoFocus value={query} onChangeText={setQuery} maxLength={100} autoCorrect={false} placeholder="Search bank name" placeholderTextColor={colors.textLight} accessibilityLabel="Search bank name"
              style={{ marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.inputBg, color: colors.text, borderRadius: 10, paddingHorizontal: 12, minHeight: 46, fontSize: 14 }} />
            <FlatList data={found} keyExtractor={(bank) => bank} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 16 }}
              renderItem={({ item }) => (
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: item === value }} onPress={() => choose(item)}
                  style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <Text style={{ flex: 1, fontSize: 14, color: item === value ? colors.primary : colors.text, fontWeight: item === value ? '700' : '500' }}>{item}</Text>
                  {item === value && <Icon name="check" size={16} color={colors.primary} />}
                </TouchableOpacity>
              )}
              ListEmptyComponent={<Text style={{ color: colors.textMid, fontSize: 13, paddingVertical: 14 }}>No bank found.</Text>}
              ListFooterComponent={canUseTyped ? (
                <TouchableOpacity accessibilityRole="button" onPress={() => choose(typed)} style={{ minHeight: 48, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary }}>Not in the list? Use “{typed}”</Text>
                </TouchableOpacity>
              ) : undefined} />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
