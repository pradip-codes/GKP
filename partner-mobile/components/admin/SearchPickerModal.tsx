import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { KeyboardModal as Modal } from '../KeyboardSpace';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { Icon } from '../Icon';

export interface PickerItem {
  id: string;
  label: string;
  sub?: string;
}

interface Props {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSelect: (item: PickerItem) => void;
  /** Called with the (debounced) search text; must return the matching items. */
  search: (text: string) => Promise<PickerItem[]>;
}

/** Partners for a picker. `id` is the partner profile id, as the admin endpoints expect. */
export const searchPartners = async (text: string): Promise<PickerItem[]> => {
  const res = await apiClient.get('/admin/partners', { params: { limit: 50, search: text || undefined } });
  const rows = Array.isArray(res.data?.data) ? res.data.data : [];
  return rows.map((p: any) => ({
    id: String(p.id),
    label: `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.company_name || p.partner_code || 'Partner',
    sub: [p.partner_code, p.mobile].filter(Boolean).join(' • '),
  }));
};

/** Staff who can process a card application. `id` is the user id (process_by references users). */
export const searchExecutives = async (text: string): Promise<PickerItem[]> => {
  const res = await apiClient.get('/sbi-credit-card-applications/executives');
  const rows = Array.isArray(res.data?.data) ? res.data.data : [];
  const q = text.toLowerCase();
  return rows
    .filter((u: any) => !q || String(u.full_name || '').toLowerCase().includes(q))
    .map((u: any) => ({ id: String(u.id), label: u.full_name || 'Unnamed', sub: u.role }));
};

export const SearchPickerModal: React.FC<Props> = ({ visible, title, onClose, onSelect, search }) => {
  const { colors: C } = useTheme();
  const [text, setText] = useState('');
  const [items, setItems] = useState<PickerItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (visible) setText('');
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await search(text.trim());
        if (!cancelled) { setItems(rows); setErrorMsg(''); }
      } catch (e: any) {
        if (!cancelled) { setItems([]); setErrorMsg(e?.response?.data?.message || 'Could not load the list'); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [visible, text, search]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, height: '75%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: C.text }}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
          </View>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search..."
            placeholderTextColor={C.textLight}
            style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 10, color: C.text, backgroundColor: C.inputBg, marginBottom: 10 }}
          />
          {loading ? <ActivityIndicator color={C.primary} style={{ marginTop: 24 }} /> : (
            <FlatList
              data={items}
              keyExtractor={i => i.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity onPress={() => onSelect(item)} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: C.text }}>{item.label}</Text>
                  {!!item.sub && <Text style={{ fontSize: 12, color: C.textLight, marginTop: 2 }}>{item.sub}</Text>}
                </TouchableOpacity>
              )}
              ListEmptyComponent={<Text style={{ color: C.textLight, textAlign: 'center', marginTop: 24 }}>{errorMsg || 'No results'}</Text>}
            />
          )}
        </View>
      </View>
    </Modal>
  );
};
