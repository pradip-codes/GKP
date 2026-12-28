import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Icon } from './Icon';

interface OtpVerifyProps {
  /** The mobile number or email being verified. Pass it as `key` too, so editing it starts again. */
  target: string;
  valid: boolean;
  verified: boolean;
  send: (target: string) => Promise<any>;
  /** Must reject when the code is wrong. */
  verify: (target: string, otp: string) => Promise<any>;
  onVerified: (target: string, result: any) => void;
  /** Text above the code box; by default it names the target. */
  hint?: string;
}

const RESEND_SECONDS = 60;

/** Send OTP → enter code → verified, shown under the field it verifies. */
export const OtpVerify: React.FC<OtpVerifyProps> = ({ target, valid, verified, send, verify, onVerified, hint }) => {
  const { colors } = useTheme();
  const [sent, setSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  if (verified) {
    return (
      <View style={styles.row}>
        <Icon name="check" size={13} color={colors.primary} />
        <Text style={[styles.verifiedText, { color: colors.primary }]}>Verified</Text>
      </View>
    );
  }

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await send(target);
      setOtp('');
      setSent(true);
      setSeconds(RESEND_SECONDS);
    } catch (err: any) {
      setError(err?.message || 'Could not send the OTP. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (code: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onVerified(target, await verify(target, code));
    } catch (err: any) {
      setOtp('');
      setError(err?.message || 'Incorrect OTP. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      {sent && (
        <>
          <Text style={[styles.hint, { color: colors.textMid }]}>{hint || `Enter the 6-digit OTP sent to ${target}`}</Text>
          <TextInput
            value={otp}
            onChangeText={(v) => {
              const code = v.replace(/\D/g, '').slice(0, 6);
              setOtp(code);
              if (code.length === 6) checkCode(code);
            }}
            editable={!busy}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={6}
            accessibilityLabel={`6-digit OTP for ${target}`}
            style={[styles.input, { color: colors.text, borderColor: colors.border }]}
          />
        </>
      )}
      {error && <Text style={[styles.hint, { color: colors.error }]}>{error}</Text>}
      <TouchableOpacity
        onPress={sendCode}
        disabled={!valid || busy || seconds > 0}
        accessibilityRole="button"
        style={[styles.button, { borderColor: colors.primary, opacity: !valid || busy || seconds > 0 ? 0.6 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <Text style={[styles.buttonText, { color: colors.primary }]}>
            {seconds > 0 ? `Resend OTP in ${seconds}s` : sent ? 'Resend OTP' : 'Send OTP'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { marginTop: 8, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  verifiedText: { fontSize: 12, fontWeight: '700' },
  hint: { fontSize: 12 },
  input: { borderWidth: 1, borderRadius: 10, height: 46, fontSize: 18, letterSpacing: 6, textAlign: 'center' },
  button: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 },
  buttonText: { fontSize: 13, fontWeight: '700' },
});
