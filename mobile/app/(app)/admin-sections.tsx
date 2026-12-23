import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Switch, Alert, RefreshControl, TouchableOpacity } from 'react-native';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { isSuperAdminPanelRole } from '../../utils/subAdminUtils';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { apiError, Field, KitButton, ListState, Pills, ScreenHeader, Sheet } from '../../components/ScreenKit';

interface SectionItem { id: string; label: string; icon: string; desc: string; color?: string }

// Same starting content as the website's Manage Sections page
const DEFAULTS: Record<string, { title: string; subtitle: string; items: SectionItem[] }> = {
  money_transfer: {
    title: 'Recharge & Bills',
    subtitle: 'Recharge mobile & DTH or pay utility bills',
    items: [
      { id: 'tomobile', label: 'To Mobile', icon: 'FaMobileAlt', desc: 'Send money instantly', color: '#27ae60' },
      { id: 'recharge', label: 'Recharge', icon: 'FaMobileAlt', desc: 'Mobile, DTH, FASTag', color: '#2980b9' },
      { id: 'electricity', label: 'Electricity', icon: 'FaBolt', desc: 'Pay electricity bills', color: '#f39c12' },
      { id: 'loanrepay', label: 'Loan Repay', icon: 'FaMoneyBillWave', desc: 'EMI & Loan Payments', color: '#8e44ad' },
      { id: 'fastag', label: 'FASTag', icon: 'FaTags', desc: 'Recharge FASTag tag', color: '#3498db' }
    ]
  },
  attractive_cards: {
    title: 'Attractive Cards & Loans',
    subtitle: 'Handpicked financial solutions for your profile',
    items: [
      { id: 'cibil-loans', label: 'CIBIL Score Based Loans', icon: 'FaUniversity', desc: 'Get loan based on score' },
      { id: 'hdfc-cc-loan', label: 'Loan on Credit Card', icon: 'FaLaptopHouse', desc: 'Pre-approved credit card loans' },
      { id: 'smart-emi', label: 'Smart EMI Cards', icon: 'FaMoneyCheckAlt', desc: 'Convert purchase to EMI' },
      { id: 'secured-cards', label: 'FD Backed Cards', icon: 'FaRegCreditCard', desc: 'Guaranteed approval cards' },
      { id: 'upi-cards', label: 'UPI Credit Cards', icon: 'FaBolt', desc: 'Link credit card to UPI' }
    ]
  },
  loans: {
    title: 'Loans',
    subtitle: 'Instant approvals with minimum documentation',
    items: [
      { id: 'personal-loan', label: 'Personal Loan', icon: 'FaUser', desc: 'Instant personal loans' },
      { id: 'home-loan', label: 'Home Loan', icon: 'FaHome', desc: 'Home purchase and renovation' },
      { id: 'business-loan', label: 'Business Loan', icon: 'FaBriefcase', desc: 'Expand your business' },
      { id: 'instant-loan', label: 'Instant Loan', icon: 'FaBolt', desc: 'Quick emergency funds' }
    ]
  },
  insurance: {
    title: 'Insurance',
    subtitle: 'Secure your future with complete health & life plans',
    items: [
      { id: 'health-insurance', label: 'Health Insurance', icon: 'FaHeartbeat', desc: 'Medical coverages' },
      { id: 'life-insurance', label: 'Life Insurance', icon: 'FaShieldAlt', desc: 'Term life coverage' },
      { id: 'general-insurance', label: 'General Insurance', icon: 'FaUmbrella', desc: 'Vehicle & assets' }
    ]
  },
  travel: {
    title: 'Travel & Transit',
    subtitle: 'Book flights, trains, hotels, and buses instantly',
    items: [
      { id: 'flight', label: 'Flight Booking', icon: 'FaPlane', desc: 'Domestic & international flights' },
      { id: 'train', label: 'Train Booking', icon: 'FaTrain', desc: 'IRCTC train tickets' },
      { id: 'bus', label: 'Bus Booking', icon: 'FaBus', desc: 'Intercity bus travels' },
      { id: 'hotels', label: 'Hotel Booking', icon: 'FaHotel', desc: 'Best hotels & resorts' }
    ]
  },
  recharge: {
    title: 'Recharge & Bills',
    subtitle: 'Pay utility bills and recharge connections',
    items: [
      { id: 'mobile-recharge', label: 'Mobile Recharge', icon: 'FaMobileAlt', desc: 'Recharge prepaid mobile' },
      { id: 'dth-recharge', label: 'DTH Recharge', icon: 'FaTv', desc: 'Recharge DTH connection' },
      { id: 'electricity-bill', label: 'Electricity Bill', icon: 'FaBolt', desc: 'Pay electricity bills' }
    ]
  },
  offers: {
    title: 'Offers & Campaigns',
    subtitle: 'Earn cashback and rewards',
    items: [
      { id: 'cashback-campaign', label: 'Cashback Offers', icon: 'FaGift', desc: 'Get flat cashback rewards' },
      { id: 'referral-program', label: 'Refer & Earn', icon: 'FaUsers', desc: 'Refer friends and earn commissions' }
    ]
  }
};

const POPULAR_ICONS = [
  { value: 'FaMobileAlt', label: 'Mobile Alt (Recharge)' },
  { value: 'FaBolt', label: 'Bolt (Electricity)' },
  { value: 'FaMoneyBillWave', label: 'Money Bill Wave (Repay)' },
  { value: 'FaTags', label: 'Tags (FASTag)' },
  { value: 'FaRegCreditCard', label: 'Credit Card' },
  { value: 'FaUniversity', label: 'University (CIBIL/Bank)' },
  { value: 'FaLaptopHouse', label: 'Laptop House (CC Loan)' },
  { value: 'FaMoneyCheckAlt', label: 'Money Check (Smart EMI)' },
  { value: 'FaUser', label: 'User (Personal Loan)' },
  { value: 'FaBriefcase', label: 'Briefcase (Business Loan)' },
  { value: 'FaHome', label: 'Home (Home Loan)' },
  { value: 'FaHeartbeat', label: 'Heartbeat (Health)' },
  { value: 'FaShieldAlt', label: 'Shield (Life)' },
  { value: 'FaUmbrella', label: 'Umbrella (General)' },
  { value: 'FaPlane', label: 'Plane (Flight)' },
  { value: 'FaTrain', label: 'Train (Train)' },
  { value: 'FaBus', label: 'Bus (Bus)' },
  { value: 'FaHotel', label: 'Hotel' },
  { value: 'FaGift', label: 'Gift (Offers)' },
  { value: 'FaUsers', label: 'Users (Referrals)' },
  { value: 'FaFileInvoiceDollar', label: 'File Invoice Dollar' }
];

const SECTIONS = [
  { key: 'section_visibility_money_transfer', cmsKey: 'money_transfer', label: 'Recharge & Bills' },
  { key: 'section_visibility_attractive_cards', cmsKey: 'attractive_cards', label: 'Attractive Cards & Loans' },
  { key: 'section_visibility_insurance', cmsKey: 'insurance', label: 'Insurance Section' },
  { key: 'section_visibility_travel', cmsKey: 'travel', label: 'Travel Section' },
  { key: 'section_visibility_recharge', cmsKey: 'recharge', label: 'Recharge Section' },
  { key: 'section_visibility_offers', cmsKey: 'offers', label: 'Offers Section' },
  { key: null, cmsKey: 'loans', label: 'Loans Category' },
];

const SITE_FIELDS = [
  { key: 'company_name', label: 'Company name' },
  { key: 'company_email', label: 'Email' },
  { key: 'company_phone', label: 'Phone' },
  { key: 'company_address', label: 'Address' },
  { key: 'company_copyright', label: 'Copyright text' },
  { key: 'digital_journey_link', label: 'Digital journey link' },
];

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const itemsOf = (v: any): SectionItem[] | null => {
  if (Array.isArray(v)) return v;
  try { const p = JSON.parse(v); return Array.isArray(p) ? p : null; } catch { return null; }
};

interface Design { cmsKey: string; label: string; exists: boolean; title: string; subtitle: string; active: boolean; order: string; items: SectionItem[] }
interface ItemForm { index: number; label: string; desc: string; icon: string; color: string }

export default function AdminSectionsScreen() {
  const { colors } = useTheme();
  const { userRole } = useAuth();
  const canEditSettings = isSuperAdminPanelRole(String(userRole || '').toUpperCase()); // the server accepts settings only from Super Admin
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [site, setSite] = useState<Record<string, string>>({});
  const [cms, setCms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [design, setDesign] = useState<Design | null>(null);
  const [item, setItem] = useState<ItemForm | null>(null);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [s, c] = await Promise.all([apiClient.get('/settings'), apiClient.get('/cms/sections/all')]);
      const values = s.data?.data || {};
      setSettings((prev) => ({ ...prev, ...values }));
      setSite(Object.fromEntries(SITE_FIELDS.map((f) => [f.key, String(values[f.key] ?? '')])));
      setCms(Array.isArray(c.data?.data) ? c.data.data : []);
    } catch (e) {
      setError(apiError(e, 'Could not load the sections'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setVisibility = async (key: string, value: 'show' | 'hide') => {
    setBusy(key);
    try {
      await apiClient.post('/settings', { key, value });
      setSettings((prev) => ({ ...prev, [key]: value }));
    } catch (e) {
      Alert.alert('Not changed', apiError(e, 'Could not change visibility'));
    } finally {
      setBusy('');
    }
  };

  const saveSite = async () => {
    // Only what changed, so a value the server did not send back is never overwritten with a blank
    const changed = Object.fromEntries(SITE_FIELDS.filter((f) => site[f.key].trim() !== String(settings[f.key] ?? '')).map((f) => [f.key, site[f.key].trim()]));
    if (!Object.keys(changed).length) return Alert.alert('Nothing to save', 'You have not changed anything.');
    setBusy('site');
    try {
      await apiClient.post('/settings', { settings: changed });
      setSettings((prev) => ({ ...prev, ...changed }));
      Alert.alert('Saved', 'Website details updated.');
    } catch (e) {
      Alert.alert('Not saved', apiError(e, 'Could not save the website details'));
    } finally {
      setBusy('');
    }
  };

  const openDesign = (cmsKey: string, label: string) => {
    const saved = cms.find((c) => c.key === cmsKey);
    const base = DEFAULTS[cmsKey];
    setItem(null); setFormError('');
    setDesign({
      cmsKey, label, exists: !!saved, title: saved?.title || base.title, subtitle: saved?.subtitle ?? base.subtitle, active: saved ? saved.is_active !== false : true,
      order: String(saved?.display_order ?? 0), items: itemsOf(saved?.items) || base.items,
    });
  };
  const patch = (c: Partial<Design>) => setDesign((d) => (d ? { ...d, ...c } : d));

  const saveDesign = async () => {
    if (!design) return;
    if (!design.title.trim()) return setFormError('Enter a title.');
    setBusy('design'); setFormError('');
    const body = { title: design.title.trim(), subtitle: design.subtitle.trim(), items: design.items, is_active: design.active, display_order: Number(design.order) || 0 };
    try {
      if (design.exists) await apiClient.put(`/cms/sections/${design.cmsKey}`, body); else await apiClient.post('/cms/sections', { key: design.cmsKey, ...body });
      setDesign(null);
      load();
    } catch (e) {
      setFormError(apiError(e, 'Could not save the section'));
    } finally {
      setBusy('');
    }
  };

  const saveItem = () => {
    if (!design || !item) return;
    const label = item.label.trim();
    if (!label) return setFormError('Enter a label for the item.');
    const old = design.items[item.index];
    const id = old?.id || slug(label);
    if (!old && design.items.some((i) => i.id === id)) return setFormError('An item with this label already exists.');
    const next: SectionItem = { ...old, id, label, desc: item.desc.trim(), icon: item.icon.trim() || 'FaRegCreditCard', ...(design.cmsKey === 'money_transfer' ? { color: item.color.trim() } : {}) };
    patch({ items: old ? design.items.map((i, n) => (n === item.index ? next : i)) : [...design.items, next] });
    setItem(null); setFormError('');
  };
  const move = (i: number, by: number) => {
    if (!design) return;
    const items = [...design.items];
    [items[i], items[i + by]] = [items[i + by], items[i]];
    patch({ items });
  };
  const small = (icon: string, label: string, onPress: () => void, color?: string) => (
    <TouchableOpacity onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={{ padding: 6 }}><Icon name={icon} size={17} color={color || colors.textMid} /></TouchableOpacity>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Website Sections" subtitle="Home page content and company details" />
      <ScrollView contentContainerStyle={{ padding: spacing.md }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={false} onRefresh={load} colors={[colors.primary]} />}>
        <ListState loading={loading} error={error} onRetry={load} />
        {!loading && !error && (
          <>
            {SECTIONS.map((s) => {
              const state = s.key ? settings[s.key] : undefined;
              return (
                <Card key={s.cmsKey}>
                  <Text style={{ fontWeight: '800', fontSize: 15, color: colors.text }}>{s.label}</Text>
                  {!!s.key && <Text style={{ color: colors.textLight, fontSize: 12, marginTop: 3 }}>{state ? (state === 'show' ? 'Visible' : 'Hidden') : 'Current visibility not reported by the server'}</Text>}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                    <KitButton title="Edit content" icon="edit" outline onPress={() => openDesign(s.cmsKey, s.label)} />
                    {!!s.key && canEditSettings && state !== 'show' && <KitButton title="Show" outline busy={busy === s.key} onPress={() => setVisibility(s.key!, 'show')} />}
                    {!!s.key && canEditSettings && state !== 'hide' && <KitButton title="Hide" outline color={colors.error} busy={busy === s.key} onPress={() => setVisibility(s.key!, 'hide')} />}
                  </View>
                </Card>
              );
            })}
            {canEditSettings && (
              <Card>
                <Text style={{ fontWeight: '800', fontSize: 15, color: colors.text, marginBottom: 12 }}>Footer and links</Text>
                {SITE_FIELDS.map((f) => <Field key={f.key} label={f.label} value={site[f.key] || ''} onChange={(v) => setSite((p) => ({ ...p, [f.key]: v }))} caps={/email|link/.test(f.key) ? 'none' : undefined} />)}
                <KitButton title="Save details" onPress={saveSite} busy={busy === 'site'} />
              </Card>
            )}
          </>
        )}
      </ScrollView>

      <Sheet
        visible={!!design}
        title={item ? (design?.items[item.index] ? 'Edit item' : 'New item') : design?.label || ''}
        onClose={() => { if (item) { setItem(null); setFormError(''); } else if (busy !== 'design') setDesign(null); }}
        footer={item
          ? <><KitButton title="Back" outline flex onPress={() => { setItem(null); setFormError(''); }} /><KitButton title="Done" flex onPress={saveItem} /></>
          : <><KitButton title="Cancel" outline flex disabled={busy === 'design'} onPress={() => setDesign(null)} /><KitButton title="Save section" flex busy={busy === 'design'} onPress={saveDesign} /></>}
      >
        {!!formError && <Text style={{ color: colors.error, fontSize: 13, marginBottom: 10 }}>{formError}</Text>}
        {design && !item && (
          <>
            <Field label="Title" value={design.title} onChange={(v) => patch({ title: v })} />
            <Field label="Subtitle" value={design.subtitle} onChange={(v) => patch({ subtitle: v })} />
            <Field label="Display order" value={design.order} onChange={(v) => patch({ order: v.replace(/\D/g, '') })} keyboard="number-pad" />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>Active</Text>
              <Switch value={design.active} onValueChange={(v) => patch({ active: v })} trackColor={{ false: colors.border, true: colors.primary }} accessibilityLabel="Active" />
            </View>
            {design.items.map((it, i) => (
              <View key={it.id || i} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text, fontSize: 13 }}>{it.label}</Text>
                  {!!it.desc && <Text style={{ color: colors.textLight, fontSize: 11.5 }}>{it.desc}</Text>}
                </View>
                {i > 0 && small('chevron-up', `Move ${it.label} up`, () => move(i, -1))}
                {i < design.items.length - 1 && small('chevron-down', `Move ${it.label} down`, () => move(i, 1))}
                {small('edit', `Edit ${it.label}`, () => setItem({ index: i, label: it.label, desc: it.desc || '', icon: it.icon || '', color: it.color || '#27ae60' }), colors.primary)}
                {small('trash', `Remove ${it.label}`, () => patch({ items: design.items.filter((_, n) => n !== i) }), colors.error)}
              </View>
            ))}
            <View style={{ marginTop: 12 }}><KitButton title="Add item" icon="plus" outline onPress={() => setItem({ index: design.items.length, label: '', desc: '', icon: 'FaRegCreditCard', color: '#27ae60' })} /></View>
          </>
        )}
        {design && item && (
          <>
            <Field label="Label" value={item.label} onChange={(v) => setItem({ ...item, label: v })} />
            <Field label="Description" value={item.desc} onChange={(v) => setItem({ ...item, desc: v })} />
            <Pills label="Icon" options={POPULAR_ICONS} selected={item.icon} onPress={(v) => setItem({ ...item, icon: v })} />
            <Field label="Icon name" value={item.icon} onChange={(v) => setItem({ ...item, icon: v })} caps="none" hint="Pick one above or type a Font Awesome name" />
            {design.cmsKey === 'money_transfer' && <Field label="Colour" value={item.color} onChange={(v) => setItem({ ...item, color: v })} caps="none" placeholder="#27ae60" />}
          </>
        )}
      </Sheet>
    </View>
  );
}
