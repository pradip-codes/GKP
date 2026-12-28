import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '../services/api';

/**
 * Meta template controls for the Super Admin WhatsApp screen. Mirrors WhatsAppPanels.jsx on the website:
 * check the account, submit templates for approval, sync their status and turn them on or off.
 */

type Look = { C: any; styles: any };
type Notice = { error?: boolean; text: string } | null;

function useAction() {
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const run = async (key: string, work: () => Promise<Notice | void>, fallback: string) => {
    setBusy(key);
    setNotice(null);
    try {
      setNotice((await work()) || null);
    } catch (err: any) {
      setNotice({ error: true, text: err.response?.data?.message || fallback });
    } finally {
      setBusy('');
    }
  };
  return { busy, notice, run };
}

function NoticeBox({ notice, C, styles }: Look & { notice: Notice }) {
  if (!notice) return null;
  return (
    <View
      accessibilityRole={notice.error ? 'alert' : undefined}
      style={[styles.infoBox, notice.error && { backgroundColor: C.redBg, borderColor: C.red }]}
    >
      <Text style={[styles.infoBoxText, notice.error && { color: C.red }]}>{notice.text}</Text>
    </View>
  );
}

function Pill({ good, text, C, styles }: Look & { good: boolean; text: string }) {
  return (
    <View style={[styles.chip, { backgroundColor: good ? C.greenBg : C.amberBg }]}>
      <Text style={[styles.chipText, { color: good ? C.greenText : C.amber }]}>{text}</Text>
    </View>
  );
}

function Button({ label, onPress, disabled, primary, styles }: Pick<Look, 'styles'> & {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={[primary ? styles.smallPrimaryBtn : [styles.outlineBtn, { marginTop: 0 }], disabled && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
    >
      <Text style={primary ? styles.smallPrimaryBtnText : styles.outlineBtnText}>{label}</Text>
    </TouchableOpacity>
  );
}

function metaState(t: any) {
  if (t.status !== 'APPROVED') return { good: false, text: t.status === 'DISABLED' ? 'Turned off' : String(t.status || 'Unknown') };
  if (t.meta_status === 'PENDING') return { good: false, text: 'Waiting for Meta' };
  if (t.meta_template_name && t.meta_status === 'APPROVED') return { good: true, text: 'Linked to Meta' };
  if (t.meta_template_name && !t.meta_status) return { good: false, text: 'Not confirmed by Meta' };
  if (t.meta_status) return { good: false, text: `Meta: ${String(t.meta_status).toLowerCase()}` };
  return { good: false, text: 'Not in Meta' };
}

export function MetaBadge({ template, C, styles }: Look & { template: any }) {
  return <Pill {...metaState(template)} C={C} styles={styles} />;
}

const TEMPLATE_STATES: Record<string, string> = {
  APPROVED: 'Approved', PENDING: 'Waiting for Meta', MISSING: 'Not submitted', REJECTED: 'Rejected',
};

export function MetaSetupCard({ onChanged, C, styles }: Look & { onChanged: () => void }) {
  const [status, setStatus] = useState<any>(null);
  const { busy, notice, run } = useAction();

  const check = () => run('check', async () => {
    setStatus((await apiClient.get('/whatsapp/meta-setup', { timeout: 60000 })).data.data);
  }, 'Could not check the WhatsApp setup.');

  const setUp = () => run('setup', async () => {
    const { data } = (await apiClient.post('/whatsapp/meta-setup', {}, { timeout: 120000 })).data;
    setStatus(data.status);
    onChanged();
    const lines = [...data.done.map((d: string) => `✓ ${d}`), ...data.problems.map((p: string) => `✕ ${p}`)];
    return data.problems.length
      ? { error: true, text: lines.join('\n') }
      : { text: `${lines.join('\n')}\nMeta reviews new templates before they can be used. Check again later.` };
  }, 'Could not finish the WhatsApp setup.');

  const sync = () => run('sync', async () => {
    const { data } = (await apiClient.post('/whatsapp/templates/sync', {}, { timeout: 60000 })).data;
    onChanged();
    return { text: [`${data.linked} linked, ${data.waiting} waiting for Meta, ${data.not_in_meta} not in Meta.`, ...data.problems].join('\n') };
  }, 'Could not sync with Meta.');

  const missing = (status?.templates || []).filter((t: any) => t.status === 'MISSING').length;
  const appMissing = (status?.checks || []).some((c: any) => c.label === 'Delivery updates and replies' && !c.ok);
  const canSetUp = status?.connected && (missing > 0 || appMissing);
  const submitLabel = missing
    ? `${appMissing ? 'Connect app and submit' : 'Submit'} ${missing} template${missing > 1 ? 's' : ''} to Meta`
    : 'Connect app';

  const row = (key: string, title: string, detail: string, good: boolean, result: string) => (
    <View key={key} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, gap: 4 }}>
      <View style={styles.rowBetween}>
        <Text style={[styles.strong, { flex: 1, fontSize: 12.5 }]}>{title}</Text>
        <Pill good={good} text={result} C={C} styles={styles} />
      </View>
      <Text style={styles.mutedText}>{detail}</Text>
    </View>
  );

  return (
    <View style={styles.templateCard}>
      <Text style={styles.templateName}>WhatsApp account setup</Text>
      <Text style={styles.mutedText}>
        Submit the templates to Meta, then sync once they are approved. Linked templates reach anyone; the others only
        reach people who messaged you in the last 24 hours.
      </Text>
      <View style={styles.rowCenterGap}>
        <Button styles={styles} label={busy === 'check' ? 'Checking...' : status ? 'Check again' : 'Check setup'} onPress={check} disabled={!!busy} />
        <Button styles={styles} label={busy === 'sync' ? 'Syncing...' : 'Sync from Meta'} onPress={sync} disabled={!!busy} />
        {canSetUp ? (
          <Button styles={styles} primary label={busy === 'setup' ? 'Setting up...' : submitLabel} onPress={setUp} disabled={!!busy} />
        ) : null}
      </View>
      <NoticeBox notice={notice} C={C} styles={styles} />
      {status?.ready ? <NoticeBox notice={{ text: 'Everything is ready. All templates are approved.' }} C={C} styles={styles} /> : null}
      {status ? (
        <View>
          {status.checks.map((c: any) => row(`check-${c.label}`, c.label, c.detail, c.ok, c.ok ? 'OK' : 'Fix'))}
          {status.templates.map((t: any) => row(
            `template-${t.name}`, t.name, `${t.purpose}${t.reason ? `. Meta: ${t.reason}` : ''}`,
            t.status === 'APPROVED' && !t.reason, TEMPLATE_STATES[t.status] || String(t.status).toLowerCase()
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Submit one template for approval, and turn it on or off. */
export function TemplateActions({ template, onSaved, C, styles }: Look & { template: any; onSaved: (t: any) => void }) {
  const [marketing, setMarketing] = useState(['marketing', 'lead'].includes(template.template_category));
  const [withDocument, setWithDocument] = useState(
    template.header_type === 'DOCUMENT' || ['staff_report', 'document_shared'].includes(template.template_name)
  );
  const { busy, notice, run } = useAction();
  const active = template.status === 'APPROVED';

  const submit = () => run('submit', async () => {
    const res = await apiClient.post(
      `/whatsapp/templates/${template.id}/submit`,
      { category: marketing ? 'MARKETING' : 'UTILITY', with_document: withDocument },
      { timeout: 60000 }
    );
    onSaved(res.data.data);
    return { text: 'Sent to Meta for approval. Press "Sync from Meta" later to link it once approved.' };
  }, 'Could not submit the template.');

  const toggle = () => run('status', async () => {
    const res = await apiClient.patch(`/whatsapp/templates/${template.id}/status`, { status: active ? 'DISABLED' : 'APPROVED' });
    onSaved(res.data.data);
    return { text: active ? 'Template turned off. It can no longer be sent.' : 'Template turned on.' };
  }, 'Could not change the template.');

  const option = (label: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={[styles.rowCenterGap, { paddingVertical: 6 }]}
      onPress={onPress}
    >
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={18} color={on ? C.green : C.textLight} />
      <Text style={styles.mutedText}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ gap: 8, marginTop: 12 }}>
      <View style={styles.rowCenterGap}>
        <MetaBadge template={template} C={C} styles={styles} />
        <Button styles={styles} label={busy === 'status' ? 'Saving...' : active ? 'Turn off' : 'Turn on'} onPress={toggle} disabled={!!busy} />
      </View>
      {!['PENDING', 'APPROVED'].includes(template.meta_status) ? (
        <View style={styles.rowCenterGap}>
          {option('Marketing message', marketing, () => setMarketing(!marketing))}
          {option('Carries a PDF', withDocument, () => setWithDocument(!withDocument))}
          <Button styles={styles} primary label={busy === 'submit' ? 'Submitting...' : 'Submit to Meta'} onPress={submit} disabled={!!busy} />
        </View>
      ) : null}
      {template.meta_reason ? <Text style={[styles.tinyText, { color: C.red }]}>Meta: {template.meta_reason}</Text> : null}
      <NoticeBox notice={notice} C={C} styles={styles} />
    </View>
  );
}
