import { useMemo, useState } from 'react';
import { useTheme } from '../../../contexts/ThemeContext';

export const errorText = (err, fallback) => err.response?.data?.message || fallback;

/** Styles shared by the WhatsApp pages, in the panel's own theme (light and dark). */
export function useUi() {
  const { C } = useTheme();
  return useMemo(() => {
    const field = {
      padding: '8px 12px', borderRadius: '8px', border: `1px solid ${C.inputBorder}`, background: C.inputBg, color: C.text,
      fontSize: '13px', fontFamily: 'inherit', boxSizing: 'border-box', minWidth: 0
    };
    return {
      C, field,
      card: { background: C.card, borderRadius: '12px', border: `1px solid ${C.border}`, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 },
      cell: { padding: '9px 12px', verticalAlign: 'top' },
      row: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' },
      line: `1px solid ${C.border}`,
      heading: { margin: 0, fontSize: '15px', fontWeight: 800, color: C.text },
      hint: { margin: '2px 0 0', fontSize: '12.5px', color: C.textLight },
      label: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 700, color: C.textMid },
      button: (primary) => ({
        ...field, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
        background: primary ? C.primaryButton : C.card, color: primary ? '#FFFFFF' : C.text, border: `1px solid ${primary ? C.primaryButton : C.border}`
      }),
      pill: (color) => ({ background: `${color}20`, color, padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800, whiteSpace: 'nowrap', display: 'inline-block' })
    };
  }, [C]);
}

/** Calls the API and keeps the outcome as a notice, so a failure is always visible. */
export function useAction() {
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const run = async (key, work, fallback) => {
    setBusy(key);
    setNotice(null);
    try {
      const text = await work();
      if (text) setNotice({ text });
      return true;
    } catch (err) {
      setNotice({ error: true, text: errorText(err, fallback) });
      return false;
    } finally {
      setBusy('');
    }
  };
  return { busy, notice, setNotice, run };
}
