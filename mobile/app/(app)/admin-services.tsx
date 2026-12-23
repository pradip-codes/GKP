import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Alert, RefreshControl } from 'react-native';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { isSuperAdminPanelRole } from '../../utils/subAdminUtils';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { apiError, Field, KitButton, ListState, Pills, ScreenHeader, Sheet } from '../../components/ScreenKit';

const STATUS = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] as const;
type Status = (typeof STATUS)[number]['value'];
interface ServiceForm { id?: string; name: string; icon: string; route: string; order: string; status: Status }
const EMPTY_GATEWAY = { provider: '', endpoint: '', api_key: '', commission_rate: '' };

export default function AdminServicesScreen() {
  const { colors } = useTheme();
  const { userRole } = useAuth();
  const canEditGateway = isSuperAdminPanelRole(String(userRole || '').toUpperCase()); // the server accepts settings only from Super Admin
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState<ServiceForm | null>(null);
  const [gateway, setGateway] = useState<any>(null);
  const [gatewayForm, setGatewayForm] = useState(EMPTY_GATEWAY);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiClient.get('/service-catalog');
      const list: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
      // The server lists active services only, so keep the ones switched off here in view
      setRows((prev) => [...list, ...prev.filter((p) => p.status === 'inactive' && !list.some((l) => l.id === p.id))]);
    } catch (e) {
      setError(apiError(e, 'Could not load services'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (s: any, status: Status) => {
    setBusyId(s.id);
    try {
      await apiClient.put(`/service-catalog/${s.id}`, { status });
      setRows((prev) => prev.map((r) => (r.id === s.id ? { ...r, status } : r)));
    } catch (e) {
      Alert.alert('Not changed', apiError(e, 'Could not change the status'));
    } finally {
      setBusyId(null);
    }
  };
  const toggle = (s: any) => {
    if (s.status !== 'active') return setStatus(s, 'active');
    Alert.alert('Turn off this service?', 'The server does not list services that are off, so once you leave this page you will not be able to turn it back on from here.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Turn off', style: 'destructive', onPress: () => setStatus(s, 'inactive') },
    ]);
  };
  const remove = (s: any) => Alert.alert('Delete service?', `"${s.name}" will be removed.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await apiClient.delete(`/service-catalog/${s.id}`); setRows((prev) => prev.filter((r) => r.id !== s.id)); } catch (e) { Alert.alert('Not deleted', apiError(e, 'Could not delete the service')); }
    } },
  ]);

  const saveService = async () => {
    if (!form) return;
    if (!form.name.trim() || !form.route.trim()) return setFormError('Name and route are required.');
    setSaving(true); setFormError('');
    const body = { name: form.name.trim(), icon: form.icon.trim(), route: form.route.trim(), display_order: Number(form.order) || 0, status: form.status };
    try {
      if (form.id) await apiClient.put(`/service-catalog/${form.id}`, body); else await apiClient.post('/service-catalog', body);
      if (form.id) setRows((prev) => prev.map((r) => (r.id === form.id ? { ...r, ...body } : r)));
      setForm(null);
      load();
    } catch (e) {
      setFormError(apiError(e, 'Could not save the service'));
    } finally {
      setSaving(false);
    }
  };

  const saveGateway = async () => {
    const filled = Object.entries(gatewayForm).filter(([, v]) => v.trim());
    if (!filled.length) return setFormError('Fill in at least one field.');
    if (gatewayForm.commission_rate.trim() && !Number.isFinite(Number(gatewayForm.commission_rate))) return setFormError('Commission rate must be a number.');
    setSaving(true); setFormError('');
    try {
      // Batch form: the server's audit log then records the setting names but not the API key itself
      await apiClient.post('/settings', { settings: Object.fromEntries(filled.map(([k, v]) => [`${gateway.name}_${k}`, v.trim()])) });
      setGateway(null);
      Alert.alert('Saved', 'Gateway settings updated.');
    } catch (e) {
      setFormError(apiError(e, 'Could not save the gateway'));
    } finally {
      setSaving(false);
    }
  };

  const patch = (c: Partial<ServiceForm>) => setForm((f) => (f ? { ...f, ...c } : f));
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader
        title="Services"
        subtitle="Service catalogue and gateways"
        right={<KitButton title="Add" icon="plus" onPress={() => { setFormError(''); setForm({ name: '', icon: '', route: '', order: String(rows.length + 1), status: 'active' }); }} />}
      />
      <ScrollView contentContainerStyle={{ padding: spacing.md }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} colors={[colors.primary]} />}>
        <ListState loading={loading} error={error} empty={!rows.length} emptyText="No active services." onRetry={load} />
        {!loading && !error && rows.map((s) => (
          <Card key={s.id}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={{ flex: 1, fontWeight: '800', fontSize: 15, color: colors.text }}>{s.name}</Text>
              <Text style={{ fontWeight: '800', fontSize: 11, color: s.status === 'active' ? colors.success : colors.textLight }}>{String(s.status || '').toUpperCase()}</Text>
            </View>
            <Text style={{ color: colors.textLight, fontSize: 12, marginTop: 4, marginBottom: 10 }}>{s.route} • Order {s.display_order ?? 0} • {s.clicks ?? 0} clicks</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <KitButton title={s.status === 'active' ? 'Turn off' : 'Turn on'} outline busy={busyId === s.id} onPress={() => toggle(s)} />
              <KitButton title="Edit" outline onPress={() => { setFormError(''); setForm({ id: s.id, name: s.name || '', icon: s.icon || '', route: s.route || '', order: String(s.display_order ?? 0), status: s.status === 'inactive' ? 'inactive' : 'active' }); }} />
              {canEditGateway && <KitButton title="Gateway" outline onPress={() => { setFormError(''); setGatewayForm(EMPTY_GATEWAY); setGateway(s); }} />}
              <KitButton title="Delete" outline color={colors.error} onPress={() => remove(s)} />
            </View>
          </Card>
        ))}
      </ScrollView>

      <Sheet visible={!!form} title={form?.id ? 'Edit service' : 'New service'} onClose={() => { if (!saving) setForm(null); }}
        footer={<><KitButton title="Cancel" outline flex disabled={saving} onPress={() => setForm(null)} /><KitButton title="Save" flex busy={saving} onPress={saveService} /></>}>
        {form && (
          <>
            <Field label="Name" value={form.name} onChange={(v) => patch({ name: v })} />
            <Field label="Icon" value={form.icon} onChange={(v) => patch({ icon: v })} caps="none" placeholder="FaBolt" />
            <Field label="Route" value={form.route} onChange={(v) => patch({ route: v })} caps="none" placeholder="/recharge" />
            <Field label="Display order" value={form.order} onChange={(v) => patch({ order: v.replace(/\D/g, '') })} keyboard="number-pad" />
            <Pills label="Status" options={STATUS} selected={form.status} onPress={(v) => patch({ status: v })} />
            {!!formError && <Text style={{ color: colors.error, fontSize: 13 }}>{formError}</Text>}
          </>
        )}
      </Sheet>

      <Sheet visible={!!gateway} title={`${gateway?.name || ''} gateway`} onClose={() => { if (!saving) setGateway(null); }}
        footer={<><KitButton title="Cancel" outline flex disabled={saving} onPress={() => setGateway(null)} /><KitButton title="Save" flex busy={saving} onPress={saveGateway} /></>}>
        <Text style={{ color: colors.textMid, fontSize: 12.5, marginBottom: 12 }}>The server does not send saved gateway values back, so they are not shown here. Empty fields are left unchanged.</Text>
        <Field label="Provider" value={gatewayForm.provider} onChange={(v) => setGatewayForm((g) => ({ ...g, provider: v }))} />
        <Field label="Endpoint" value={gatewayForm.endpoint} onChange={(v) => setGatewayForm((g) => ({ ...g, endpoint: v }))} caps="none" keyboard="url" />
        <Field label="API key" value={gatewayForm.api_key} onChange={(v) => setGatewayForm((g) => ({ ...g, api_key: v }))} caps="none" secure />
        <Field label="Commission rate (%)" value={gatewayForm.commission_rate} onChange={(v) => setGatewayForm((g) => ({ ...g, commission_rate: v }))} keyboard="decimal-pad" />
        {!!formError && <Text style={{ color: colors.error, fontSize: 13 }}>{formError}</Text>}
      </Sheet>
    </View>
  );
}
