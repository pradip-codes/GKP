import { useCallback, useEffect, useState } from 'react';
import api from '../../../services/api';
import { EmptyRow, Notice, Table } from './WhatsAppParts';
import { errorText, useAction, useUi } from './whatsappUi';

// [name sent to the server, name in its answer, label]. Only used when messages go through Meta directly.
const META_FIELDS = [
  ['phone_number_id', 'phoneNumberId', 'Phone Number ID'], ['waba_id', 'wabaId', 'WhatsApp Business Account ID'], ['meta_app_id', 'appId', 'Meta App ID'],
  ['api_version', 'apiVersion', 'Graph API Version'], ['webhook_verify_token', 'verifyToken', 'Webhook Verify Token']
];

function Switch({ on, label, disabled, onChange }) {
  const { C } = useUi();
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onChange}
      style={{ width: '40px', height: '22px', borderRadius: '11px', border: 'none', padding: '2px', flexShrink: 0, cursor: disabled ? 'default' : 'pointer', background: on ? C.green : C.inputBorder, opacity: disabled ? 0.6 : 1 }}>
      <span style={{ display: 'block', width: '18px', height: '18px', borderRadius: '50%', background: '#FFFFFF', transform: on ? 'translateX(18px)' : 'none', transition: 'transform 0.15s' }} />
    </button>
  );
}

function ConnectionCard({ metrics, onChanged }) {
  const { C, card, field, row, line, label, button, pill, heading, hint } = useUi();
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({});
  const { busy, notice, setNotice, run } = useAction();

  const load = useCallback(() => api.get('/whatsapp/settings').then(({ data: { data } }) => {
    setSettings(data);
    setForm({
      business_name: data.businessName || '', phone_number: data.phoneNumber || '', access_token: '', app_secret: '',
      ...Object.fromEntries(META_FIELDS.map(([name, key]) => [name, data[key] || '']))
    });
  }).catch(err => setNotice({ error: true, text: errorText(err, 'Could not load the settings.') })), [setNotice]);
  useEffect(() => { load(); }, [load]);

  const viaMsg91 = settings?.provider === 'msg91';
  const locked = (name) => Boolean(settings?.envManaged?.includes(name));
  const put = async (values) => {
    await api.put('/whatsapp/settings', values);
    await load();
    onChanged();
  };
  const save = (e) => {
    e.preventDefault();
    const names = ['business_name', 'phone_number', ...(viaMsg91 ? [] : [...META_FIELDS.map(([name]) => name), 'access_token', 'app_secret'])];
    run('save', async () => {
      await put(Object.fromEntries(names.filter(name => !locked(name)).map(name => [name, form[name]])));
      return 'Settings saved.';
    }, 'Could not save the settings.');
  };
  const toggleTest = () => run('test', async () => {
    await put({ test_mode: !settings.testMode });
    return settings.testMode ? 'Test mode is off. Messages are really sent.' : 'Test mode is on. Nothing is sent to anyone.';
  }, 'Could not change test mode.');
  const check = () => run('check', async () => {
    const { data } = (await api.get('/whatsapp/connection-check')).data;
    return data.provider === 'msg91' ? `Connected to MSG91: ${data.phone_number}.`
      : `Connected to Meta: ${data.verified_name || 'unnamed'} (${data.phone_number || 'no number'}), quality ${data.quality_rating || 'unknown'}.`;
  }, 'Could not check the connection.');

  const input = (name, text, type = 'text', placeholder = '') => (
    <label key={name} style={label}>{text}
      <input type={type} autoComplete={type === 'password' ? 'new-password' : 'off'} disabled={locked(name)} title={locked(name) ? 'Set on the server' : undefined} placeholder={placeholder}
        value={form[name] || ''} onChange={e => setForm(prev => ({ ...prev, [name]: e.target.value }))} style={{ ...field, opacity: locked(name) ? 0.65 : 1 }} />
    </label>
  );
  const lastUpdate = metrics?.config?.lastWebhookAt;
  const keySaved = viaMsg91 ? settings?.has_msg91_key : settings?.has_access_token;
  const updatesReady = viaMsg91 ? settings?.has_msg91_webhook_secret : settings?.has_app_secret;

  return (
    <div style={card}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div>
          <h3 style={heading}>Connection</h3>
          <p style={hint}>The number every message is sent from.</p>
        </div>
        <button type="button" onClick={check} disabled={Boolean(busy) || !settings} style={button(false)}>{busy === 'check' ? 'Checking...' : 'Check connection'}</button>
      </div>
      <Notice notice={notice} />
      {!settings && !notice && <div style={{ color: C.textLight, fontSize: '13px' }}>Loading...</div>}
      {settings && (
        <>
          <div style={row}>
            <span style={pill(settings.isLive ? C.green : C.gold)}>{settings.isLive ? '● Live' : settings.testMode ? '● Test mode' : '● Not connected'}</span>
            <span style={pill(C.primary)}>Through {viaMsg91 ? 'MSG91' : 'Meta'}</span>
            <span style={pill(keySaved ? C.green : C.red)}>{keySaved ? '✓ Key saved' : viaMsg91 ? '✕ MSG91_AUTH_KEY missing on the server' : '✕ Access token missing'}</span>
            <span style={pill(updatesReady ? C.green : C.red)}>{updatesReady ? '✓ Delivery updates allowed' : viaMsg91 ? '✕ MSG91_WEBHOOK_SECRET missing on the server' : '✕ App secret missing'}</span>
            <span style={{ fontSize: '12px', color: C.textLight }}>Last delivery update: {lastUpdate ? new Date(lastUpdate).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'none yet'}</span>
          </div>
          <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
              {input('business_name', 'Business Name')}
              {input('phone_number', `WhatsApp Number${locked('phone_number') ? ' (set on the server)' : ''}`)}
              {!viaMsg91 && <>
                {META_FIELDS.map(([name, , text]) => input(name, text))}
                {input('access_token', 'Access Token', 'password', settings.has_access_token ? `Saved ••••${settings.access_token_last4}` : '')}
                {input('app_secret', 'App Secret', 'password', settings.has_app_secret ? `Saved ••••${settings.app_secret_last4}` : '')}
              </>}
            </div>
            <div style={row}><button type="submit" disabled={Boolean(busy)} style={button(true)}>{busy === 'save' ? 'Saving...' : 'Save'}</button></div>
          </form>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', borderTop: line, paddingTop: '10px' }}>
            <div><strong style={{ fontSize: '13px', color: C.text }}>Test mode</strong><p style={hint}>When on, messages are only recorded. Nobody receives anything.</p></div>
            <Switch on={Boolean(settings.testMode)} label="Test mode" disabled={Boolean(busy)} onChange={toggleTest} />
          </div>
        </>
      )}
    </div>
  );
}

function MessageTypesCard() {
  const { C, card, cell, line, heading, hint } = useUi();
  const [policies, setPolicies] = useState(null);
  const { busy, notice, setNotice, run } = useAction();

  useEffect(() => {
    api.get('/whatsapp/message-policies')
      .then(res => setPolicies(res.data.data || []))
      .catch(err => setNotice({ error: true, text: errorText(err, 'Could not load the message types.') }));
  }, [setNotice]);

  const toggle = (policy) => run(policy.category, async () => {
    const res = await api.post('/whatsapp/message-policies', { category: policy.category, is_enabled: !policy.is_enabled });
    setPolicies(prev => prev.map(p => (p.category === policy.category ? res.data.data : p)));
    return `"${policy.category}" messages are now ${policy.is_enabled ? 'off' : 'on'}.`;
  }, 'Could not change this.');

  return (
    <div style={card}>
      <div>
        <h3 style={heading}>Which messages can be sent</h3>
        <p style={hint}>Switching one off stops those messages for everyone, including automatic ones.</p>
      </div>
      <Notice notice={notice} />
      <Table columns={['Type', 'Includes', 'Allowed']}>
        {!policies && <EmptyRow span={3}>{notice?.error ? 'Not loaded.' : 'Loading...'}</EmptyRow>}
        {policies?.map(p => (
          <tr key={p.category} style={{ borderBottom: line }}>
            <td style={{ ...cell, fontWeight: 700 }}>{p.category}</td>
            <td style={{ ...cell, color: C.textMid }}>{p.applies_to}</td>
            <td style={cell}><Switch on={p.is_enabled} label={p.category} disabled={Boolean(busy)} onChange={() => toggle(p)} /></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export default function SettingsPanel({ metrics, onChanged }) {
  return (
    <>
      <ConnectionCard metrics={metrics} onChanged={onChanged} />
      <MessageTypesCard />
    </>
  );
}
