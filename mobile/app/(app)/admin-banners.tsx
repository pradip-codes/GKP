import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, Switch, Alert, RefreshControl } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import apiClient, { API_BASE_URL } from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { apiError, Field, KitButton, ListState, Pills, ScreenHeader, Sheet } from '../../components/ScreenKit';

const PANELS = [
  { value: 'home', label: 'Home', url: '/credit-cards' },
  { value: 'partner', label: 'Partner', url: '/partner/credit-cards' },
  { value: 'referral', label: 'Referral', url: '/partner/team-network' },
  { value: 'employee', label: 'Employee', url: '/employee/dashboard' },
] as const;
type Panel = (typeof PANELS)[number]['value'];
type Links = Record<Panel, string>;

const LOCAL_IMAGES: Record<string, any> = {
  'lifetimefree card.png': require('../../assets/images/lifetimefree card.webp'),
  'loan.png': require('../../assets/images/loan.webp'),
  'insurance.png': require('../../assets/images/insurance.webp'),
  'smart emi.png': require('../../assets/images/smart emi.webp'),
  'emi.jpeg': require('../../assets/images/emi.webp'),
  'hdfc pixel card.png': require('../../assets/images/hdfc pixel card.webp'),
  'offerbanner.png': require('../../assets/images/offerbanner.webp'),
};
const imageSource = (url?: string) => {
  if (!url) return null;
  const file = decodeURIComponent(url.split('/').pop() || '');
  if (LOCAL_IMAGES[file]) return LOCAL_IMAGES[file];
  if (/^(https?:|file:|content:|data:)/.test(url)) return { uri: url };
  return { uri: `${API_BASE_URL.replace(/\/api\/v1\/?$/, '')}${url.startsWith('/') ? '' : '/'}${url}` };
};

const panelsOf = (target: any): Panel[] => {
  const t = String(target || 'all').toLowerCase();
  if (t.includes('all')) return PANELS.map((p) => p.value);
  const match: Record<Panel, RegExp> = { home: /home|offer/, partner: /partner|team/, referral: /referral|refer/, employee: /employee/ };
  return PANELS.map((p) => p.value).filter((p) => match[p].test(t));
};
const defaultLinks = () => Object.fromEntries(PANELS.map((p) => [p.value, p.url])) as Links;

interface Form { id?: string; title: string; subtitle: string; btn_text: string; order: string; active: boolean; panels: Panel[]; links: Links; image_url: string; file: { uri: string; name: string; type: string } | null }

export default function AdminBannersScreen() {
  const { colors } = useTheme();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const patch = (c: Partial<Form>) => setForm((f) => (f ? { ...f, ...c } : f));

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiClient.get('/banners/all');
      setRows(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (e) {
      setError(apiError(e, 'Could not load banners'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = (b?: any) => {
    setFormError('');
    const links = defaultLinks();
    if (b) PANELS.forEach((p) => { links[p.value] = b[`click_url_${p.value}`] || b.click_url || p.url; });
    setForm({
      id: b?.id, title: b?.title || '', subtitle: b?.subtitle || '', btn_text: b?.btn_text || '', order: String(b?.display_order ?? rows.length + 1),
      active: b ? b.is_active !== false : true, panels: b ? panelsOf(b.target_page) : ['home'], links, image_url: b?.image_url || '', file: null,
    });
  };

  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false });
    const a = res.canceled ? null : res.assets?.[0];
    if (!a) return;
    if (a.mimeType && !/^image\/(jpe?g|png)$/i.test(a.mimeType)) return setFormError('Use a JPG or PNG image.');
    if (a.fileSize && a.fileSize > 5 * 1024 * 1024) return setFormError('The image is larger than 5 MB.');
    const png = /png/i.test(a.mimeType || '') || /\.png$/i.test(a.uri);
    setFormError('');
    patch({ file: { uri: a.uri, name: a.fileName || `banner.${png ? 'png' : 'jpg'}`, type: png ? 'image/png' : 'image/jpeg' } });
  };

  const save = async () => {
    if (!form) return;
    if (!form.title.trim()) return setFormError('Enter a title.');
    if (!form.panels.length) return setFormError('Choose at least one place to show the banner.');
    if (!form.file && !form.image_url) return setFormError('Choose an image.');
    if (!/^\d+$/.test(form.order.trim())) return setFormError('Display order must be a number.');
    setSaving(true); setFormError('');
    try {
      const body = new FormData();
      const picked = PANELS.map((p) => p.value).filter((p) => form.panels.includes(p));
      const fields: Record<string, string> = {
        title: form.title.trim(), subtitle: form.subtitle.trim(), btn_text: form.btn_text.trim(), display_order: form.order.trim(), is_active: String(form.active),
        target_page: picked.length === PANELS.length ? 'all' : picked.join(','), link_type: 'custom', click_url: form.links[picked[0]].trim(),
      };
      PANELS.forEach((p) => { fields[`click_url_${p.value}`] = picked.includes(p.value) ? form.links[p.value].trim() : ''; });
      Object.entries(fields).forEach(([k, v]) => body.append(k, v));
      if (form.file) body.append('image', form.file as any); else body.append('image_url', form.image_url);
      const config = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 };
      if (form.id) await apiClient.put(`/banners/${form.id}`, body, config); else await apiClient.post('/banners', body, config);
      setForm(null);
      load();
    } catch (e) {
      setFormError(apiError(e, 'Could not save the banner'));
    } finally {
      setSaving(false);
    }
  };

  const remove = (b: any) => Alert.alert('Delete banner?', `"${b.title || 'This banner'}" will be removed from the website and the app.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await apiClient.delete(`/banners/${b.id}`); load(); } catch (e) { Alert.alert('Not deleted', apiError(e, 'Could not delete the banner')); }
    } },
  ]);

  const preview = form ? imageSource(form.file?.uri || form.image_url) : null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Banners" subtitle="Shown on the home page and panels" right={<KitButton title="Add" icon="plus" onPress={() => open()} />} />
      <ScrollView contentContainerStyle={{ padding: spacing.md }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} colors={[colors.primary]} />}>
        <ListState loading={loading} error={error} empty={!rows.length} emptyText="No banners yet." onRetry={load} />
        {!loading && !error && rows.map((b) => {
          const src = imageSource(b.image_url);
          return (
            <Card key={b.id}>
              {src && <Image source={src} style={{ width: '100%', height: 130, borderRadius: 10, marginBottom: 10, backgroundColor: colors.border }} resizeMode="cover" accessibilityLabel={b.title} />}
              <Text style={{ fontWeight: '800', fontSize: 15, color: colors.text }}>{b.title || 'Untitled'}</Text>
              {!!b.subtitle && <Text style={{ color: colors.textMid, fontSize: 12.5 }}>{b.subtitle}</Text>}
              <Text style={{ color: colors.textLight, fontSize: 12, marginVertical: 8 }}>
                {b.is_active === false ? 'Hidden' : 'Active'} • Order {b.display_order ?? 0} • {panelsOf(b.target_page).map((p) => PANELS.find((x) => x.value === p)?.label).join(', ')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <KitButton title="Edit" icon="edit" outline flex onPress={() => open(b)} />
                <KitButton title="Delete" icon="trash" outline flex color={colors.error} onPress={() => remove(b)} />
              </View>
            </Card>
          );
        })}
      </ScrollView>
      <Sheet
        visible={!!form}
        title={form?.id ? 'Edit banner' : 'New banner'}
        onClose={() => { if (!saving) setForm(null); }}
        footer={<><KitButton title="Cancel" outline flex disabled={saving} onPress={() => setForm(null)} /><KitButton title="Save" flex busy={saving} onPress={save} /></>}
      >
        {form && (
          <>
            {preview && <Image source={preview} style={{ width: '100%', height: 140, borderRadius: 10, marginBottom: 10, backgroundColor: colors.border }} resizeMode="cover" />}
            <View style={{ marginBottom: 14 }}><KitButton title={preview ? 'Change image' : 'Choose image'} icon="image" outline onPress={pickImage} /></View>
            <Field label="Title" value={form.title} onChange={(v) => patch({ title: v })} />
            <Field label="Subtitle" value={form.subtitle} onChange={(v) => patch({ subtitle: v })} />
            <Field label="Button text" value={form.btn_text} onChange={(v) => patch({ btn_text: v })} placeholder="Apply Now" />
            <Field label="Display order" value={form.order} onChange={(v) => patch({ order: v.replace(/\D/g, '') })} keyboard="number-pad" />
            <Pills label="Show on" options={PANELS} selected={form.panels} onPress={(p) => patch({ panels: form.panels.includes(p) ? form.panels.filter((x) => x !== p) : [...form.panels, p] })} />
            {PANELS.filter((p) => form.panels.includes(p.value)).map((p) => (
              <Field key={p.value} label={`${p.label} link`} value={form.links[p.value]} onChange={(v) => patch({ links: { ...form.links, [p.value]: v } })} caps="none" placeholder={p.url} />
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>Active</Text>
              <Switch value={form.active} onValueChange={(v) => patch({ active: v })} trackColor={{ false: colors.border, true: colors.primary }} accessibilityLabel="Active" />
            </View>
            {!!formError && <Text style={{ color: colors.error, fontSize: 13 }}>{formError}</Text>}
          </>
        )}
      </Sheet>
    </View>
  );
}
