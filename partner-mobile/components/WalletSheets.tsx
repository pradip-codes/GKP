import React, { useEffect, useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { saveBankDetails, sendWithdrawalOtp, verifyWithdrawalOtp } from '../services/wallet.service';
import { WITHDRAW_MAX, inr, maskAccount, tdsOf, withdrawError } from '../utils/wallet';
import { Field, KitButton, Sheet } from './ScreenKit';
import { BankPicker } from './BankPicker';

const Line = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 5 }}>
      <Text style={{ fontSize: 13, color: colors.textMid }}>{label}</Text>
      <Text style={{ flexShrink: 1, textAlign: 'right', fontSize: bold ? 16 : 13, fontWeight: bold ? '800' : '600', color: colors.text }}>{value}</Text>
    </View>
  );
};

/** Amount, then the code sent by email. */
export function WithdrawSheet({ visible, available, bank, onClose, onDone }: {
  visible: boolean; available: number; bank: any; onClose: () => void; onDone: (message: string) => void;
}) {
  const { colors } = useTheme();
  const [amount, setAmount] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestKey = useRef('');

  useEffect(() => {
    if (visible) { setAmount(''); setSentTo(''); setCode(''); setError(''); }
  }, [visible]);

  const value = Number(amount) || 0;
  const most = Math.min(available, WITHDRAW_MAX);
  const chips = [500, 1000, 5000].filter((n) => n < most);
  const problem = withdrawError(amount, available);

  const sendCode = async () => {
    if (problem) return setError(problem);
    setBusy(true); setError('');
    try {
      const res = await sendWithdrawalOtp(value);
      if (!res?.success) throw res;
      requestKey.current = `app-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      setCode('');
      setSentTo(res.data?.email_sent_to || 'your registered email');
    } catch (e: any) {
      setError(e?.message || 'Could not send the code. Please try again.');
    } finally { setBusy(false); }
  };

  const confirm = async () => {
    setBusy(true); setError('');
    try {
      const res = await verifyWithdrawalOtp(code, value, bank?.id, requestKey.current);
      if (!res?.success) throw res;
      onDone(`Withdrawal of ${inr(value)} requested.`);
    } catch (e: any) {
      setError(e?.message || 'Could not submit the request. Please try again.');
    } finally { setBusy(false); }
  };

  const to = bank ? [bank.bank_name || 'UPI', maskAccount(bank.account_number) || bank.upi_id].filter(Boolean).join(' ') : '';

  return (
    <Sheet
      visible={visible}
      title={sentTo ? 'Enter Code' : 'Withdraw Money'}
      onClose={() => { if (!busy) onClose(); }}
      footer={sentTo ? (
        <>
          <KitButton title="Change Amount" outline onPress={() => { setSentTo(''); setError(''); }} disabled={busy} flex />
          <KitButton title="Confirm" onPress={confirm} busy={busy} disabled={code.length !== 6} flex />
        </>
      ) : <KitButton title="Send Code" onPress={sendCode} busy={busy} flex />}
    >
      {sentTo ? (
        <>
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text, marginBottom: 14 }}>
            We sent a 6-digit code to {sentTo}. It works for 10 minutes.
          </Text>
          <Field label="Code" value={code} onChange={(v) => { setCode(v.replace(/\D/g, '')); setError(''); }} keyboard="number-pad" maxLength={6} error={error} />
          <TouchableOpacity onPress={sendCode} disabled={busy} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-start', marginBottom: 12 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>Send a new code</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Field label={`Amount (available ${inr(available)})`} value={amount} onChange={(v) => { setAmount(v.replace(/[^\d.]/g, '')); setError(''); }} keyboard="decimal-pad" placeholder="₹0" error={error} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            {[...chips, most].map((n, i) => (
              <TouchableOpacity key={i} onPress={() => { setAmount(String(n)); setError(''); }} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 99, backgroundColor: colors.primarySoft }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>{i === chips.length ? (most < available ? `Max ${inr(most)}` : 'All') : inr(n)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}
      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
        <Line label="To" value={to} />
        {!problem && (
          <>
            <Line label="Withdrawal" value={inr(value)} />
            <Line label="TDS (2%)" value={`- ${inr(tdsOf(value))}`} />
            <Line label="You receive" value={inr(value - tdsOf(value))} bold />
          </>
        )}
      </View>
    </Sheet>
  );
}

const EMPTY = { account_holder_name: '', bank_name: '', account_number: '', ifsc_code: '', upi_id: '' };
type BankForm = typeof EMPTY;

export function BankSheet({ visible, bank, onClose, onDone }: { visible: boolean; bank: any; onClose: () => void; onDone: (message: string) => void }) {
  const [form, setForm] = useState<BankForm>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof BankForm | 'all', string>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setErrors({});
    setForm({
      account_holder_name: bank?.account_holder_name || '', bank_name: bank?.bank_name || '', ifsc_code: bank?.ifsc_code || '', upi_id: bank?.upi_id || '',
      account_number: /^\d+$/.test(bank?.account_number || '') ? bank.account_number : '',
    });
  }, [visible, bank]);

  const set = (k: keyof BankForm) => (v: string) => {
    setForm((f) => ({ ...f, [k]: k === 'ifsc_code' ? v.toUpperCase().replace(/\s/g, '') : k === 'account_number' ? v.replace(/\D/g, '') : v }));
    setErrors((e) => ({ ...e, [k]: undefined, all: undefined }));
  };

  const save = async () => {
    const bad: typeof errors = {};
    if (!form.account_holder_name.trim()) bad.account_holder_name = 'Enter the name on the account';
    if (!form.bank_name.trim()) bad.bank_name = 'Enter the bank name';
    if (!/^\d{9,18}$/.test(form.account_number)) bad.account_number = 'Enter 9 to 18 digits';
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.ifsc_code)) bad.ifsc_code = 'Enter a valid IFSC, for example HDFC0001234';
    if (form.upi_id.trim() && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/.test(form.upi_id.trim())) bad.upi_id = 'Enter a valid UPI ID, for example name@bank';
    setErrors(bad);
    if (Object.keys(bad).length) return;
    setBusy(true);
    try {
      const res = await saveBankDetails({
        account_holder_name: form.account_holder_name.trim(), bank_name: form.bank_name.trim(), account_number: form.account_number,
        ifsc_code: form.ifsc_code, upi_id: form.upi_id.trim() || undefined,
      });
      if (!res?.success) throw res;
      onDone(res.message || 'Bank account saved.');
    } catch (e: any) {
      setErrors({ all: e?.message || 'Could not save. Please try again.' });
    } finally { setBusy(false); }
  };

  const { colors } = useTheme();
  return (
    <Sheet visible={visible} title={bank ? 'Edit Bank Account' : 'Add Bank Account'} onClose={() => { if (!busy) onClose(); }} footer={<KitButton title="Verify & Save" onPress={save} busy={busy} flex />}>
      <Field label="Account holder name" value={form.account_holder_name} onChange={set('account_holder_name')} caps="words" error={errors.account_holder_name} />
      <BankPicker label="Bank name" value={form.bank_name} onChange={set('bank_name')} error={errors.bank_name} />
      <Field label="Account number" value={form.account_number} onChange={set('account_number')} keyboard="number-pad" maxLength={18} error={errors.account_number} />
      <Field label="IFSC code" value={form.ifsc_code} onChange={set('ifsc_code')} caps="characters" maxLength={11} error={errors.ifsc_code} />
      <Field label="UPI ID (optional)" value={form.upi_id} onChange={set('upi_id')} caps="none" keyboard="email-address" error={errors.upi_id} />
      <Text style={{ fontSize: 12.5, color: colors.textMid, marginBottom: 8 }}>The name must match the name on the bank account.</Text>
      {!!errors.all && <Text style={{ fontSize: 13, color: colors.error, marginBottom: 8 }}>{errors.all}</Text>}
    </Sheet>
  );
}
