import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { apiError, Field, KitButton, ListState, Sheet } from '../ScreenKit';
import { inr, memberState, num } from '../../utils/team';

const EMPTY = { first_name: '', last_name: '', email: '', mobile: '' };

/** Creates the member's account, then offers the invitation for WhatsApp. */
export function InviteSheet({ visible, onClose, onAdded }: { visible: boolean; onClose: () => void; onAdded: () => void }) {
  const { colors } = useTheme();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<typeof EMPTY>>({});
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null); // set once the member is added

  useEffect(() => {
    if (visible) { setForm(EMPTY); setErrors({}); setFailed(''); setLink(null); }
  }, [visible]);

  const set = (key: keyof typeof EMPTY) => (v: string) => {
    setForm((f) => ({ ...f, [key]: key === 'mobile' ? v.replace(/\D/g, '') : v }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const send = async () => {
    const body = { first_name: form.first_name.trim(), last_name: form.last_name.trim(), email: form.email.trim(), mobile: form.mobile };
    const problems: Partial<typeof EMPTY> = {};
    if (!body.first_name) problems.first_name = 'Enter the first name';
    if (!/^[6-9]\d{9}$/.test(body.mobile)) problems.mobile = 'Enter a valid 10-digit mobile number';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) problems.email = 'Enter a valid email';
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setBusy(true); setFailed('');
    try {
      const res = await apiClient.post('/partner/team/invite', body);
      setLink(res.data?.data?.whatsapp_link || '');
      onAdded();
    } catch (e) {
      setFailed(apiError(e, 'Could not add the member. Please try again.'));
    } finally { setBusy(false); }
  };

  const added = link !== null;
  return (
    <Sheet
      visible={visible}
      title={added ? 'Member Added' : 'Add Member'}
      onClose={() => { if (!busy) onClose(); }}
      footer={added ? (
        <>
          <KitButton title="Done" outline onPress={onClose} flex />
          {!!link && <KitButton title="Send on WhatsApp" onPress={() => { Linking.openURL(link).catch(() => Alert.alert('Could not open WhatsApp')); }} flex />}
        </>
      ) : <KitButton title="Add Member" onPress={send} busy={busy} flex />}
    >
      {added ? (
        <Text style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>
          {form.first_name.trim()} is in your team. Their login details were sent to {form.email.trim()}.
        </Text>
      ) : (
        <>
          <Field label="First name" value={form.first_name} onChange={set('first_name')} caps="words" error={errors.first_name} />
          <Field label="Last name (optional)" value={form.last_name} onChange={set('last_name')} caps="words" />
          <Field label="Mobile number" value={form.mobile} onChange={set('mobile')} keyboard="phone-pad" maxLength={10} error={errors.mobile} />
          <Field label="Email" value={form.email} onChange={set('email')} keyboard="email-address" caps="none" error={errors.email} />
          {!!failed && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 13 }}>{failed}</Text>}
        </>
      )}
    </Sheet>
  );
}

/** One member: results, contact, share of commission, remove or bring back. */
export function MemberSheet({ member, onClose, onChanged }: { member: any | null; onClose: () => void; onChanged: (message: string) => void }) {
  const { colors } = useTheme();
  const [detail, setDetail] = useState<any>(null);
  const [error, setError] = useState('');
  const [share, setShare] = useState('');
  const [shareError, setShareError] = useState('');
  const [busy, setBusy] = useState<'' | 'share' | 'status'>('');
  const id = member?.id;

  const load = useCallback(() => {
    if (!id) return undefined;
    let live = true;
    setDetail(null); setError('');
    apiClient.get(`/team/${id}`)
      .then((res) => { if (live) setDetail(res.data?.data || {}); })
      .catch((e) => { if (live) setError(apiError(e, 'Could not load this member.')); });
    return () => { live = false; };
  }, [id]);

  useEffect(() => load(), [load]);
  useEffect(() => { setShare(String(member?.commission_rate ?? 90)); setShareError(''); }, [member]);

  if (!member) return null;
  const profile = detail?.profile || {};
  const apps: any[] = detail?.applications || [];
  const direct = num(member.level) === 1;
  const state = memberState(member.status);

  const saveShare = async () => {
    const rate = Number(share);
    if (!share.trim() || !(rate >= 0 && rate <= 100)) return setShareError('Enter a number from 0 to 100');
    setBusy('share'); setShareError('');
    try {
      await apiClient.patch(`/team/${member.id}/commission-rate`, { commission_rate: rate });
      onChanged(`${member.full_name} now keeps ${rate}%.`);
    } catch (e) {
      setShareError(apiError(e, 'Could not save. Please try again.'));
    } finally { setBusy(''); }
  };

  const setStatus = async (status: 'active' | 'inactive') => {
    setBusy('status');
    try {
      await apiClient.patch(`/team/${member.id}/status`, { status });
      onChanged(status === 'active' ? `${member.full_name} is back in your team.` : `${member.full_name} was removed.`);
    } catch (e) {
      Alert.alert('Not changed', apiError(e, 'Please try again.'));
    } finally { setBusy(''); }
  };
  const remove = () => Alert.alert(`Remove ${member.full_name}?`, 'They will not be able to log in. You can bring them back later.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => setStatus('inactive') },
  ]);

  const row = (label: string, value?: string, onPress?: () => void) => !!value && (
    <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 7 }}>
      <Text style={{ fontSize: 13, color: colors.textMid }}>{label}</Text>
      <Text onPress={onPress} accessibilityRole={onPress ? 'link' : undefined} style={{ flexShrink: 1, textAlign: 'right', fontSize: 13.5, fontWeight: '700', color: onPress ? colors.primary : colors.text }}>{value}</Text>
    </View>
  );
  const heading = (text: string) => <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 18, marginBottom: 6 }}>{text}</Text>;

  return (
    <Sheet
      visible
      title={member.full_name || 'Member'}
      onClose={() => { if (!busy) onClose(); }}
      footer={direct && state !== 'Off' ? (
        state === 'Removed'
          ? <KitButton title="Bring Back" onPress={() => setStatus('active')} busy={busy === 'status'} flex />
          : <KitButton title="Remove from Team" outline color={colors.error} onPress={remove} busy={busy === 'status'} flex />
      ) : undefined}
    >
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([['Applications', String(num(member.applications_count))], ['Business', inr(member.total_business)], ['You earned', inr(member.total_commission)]] as const).map(([label, value]) => (
          <View key={label} style={{ flex: 1, padding: 10, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{value}</Text>
            <Text numberOfLines={1} style={{ fontSize: 11, color: colors.textMid, marginTop: 2 }}>{label}</Text>
          </View>
        ))}
      </View>

      <ListState loading={!detail && !error} error={error} onRetry={load} />
      {!!detail && (
        <>
          {heading('Details')}
          {row('Code', profile.partner_code || member.partner_code)}
          {row('Mobile', profile.mobile, () => { Linking.openURL(`tel:${profile.mobile}`).catch(() => {}); })}
          {row('Email', profile.email)}
          {row('KYC', profile.kyc_status === 'approved' ? 'Approved' : 'Not approved yet')}
          {!direct && row('Added by', profile.parent_name)}
          {row('Joined', profile.joined_at ? new Date(profile.joined_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '')}

          {direct && (
            <>
              {heading('Commission share')}
              <Field label="Member keeps (%)" value={share} onChange={(v) => { setShare(v.replace(/[^\d.]/g, '')); setShareError(''); }} keyboard="decimal-pad" maxLength={5} error={shareError} hint={`You get ${Math.max(0, Math.round((100 - num(share)) * 100) / 100)}%`} />
              <KitButton title="Save Share" onPress={saveShare} busy={busy === 'share'} disabled={num(share) === num(member.commission_rate) && share.trim() !== ''} />
            </>
          )}

          {heading('Latest applications')}
          {!apps.length && <Text style={{ fontSize: 13, color: colors.textMid }}>No applications yet.</Text>}
          {apps.slice(0, 5).map((a) => (
            <View key={a.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: colors.text }}>{a.product_name || a.app_number}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMid, textTransform: 'capitalize' }}>{String(a.status || '').replace(/_/g, ' ')}</Text>
            </View>
          ))}
        </>
      )}
    </Sheet>
  );
}
