import React, { useCallback, useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import apiClient from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { Card } from './Card';
import { apiError, KitButton, ListState } from './ScreenKit';

const PAGE = 10;
const when = (d: any) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Recent sign-ins to the account, including failed attempts. */
export default function LoginHistoryCard() {
  const { colors } = useTheme();
  const [rows, setRows] = useState<any[]>([]);
  const [shown, setShown] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiClient.get('/auth/login-history');
      const list = res.data?.data ?? res.data;
      setRows(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(apiError(e, 'Could not load login history'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <Card>
      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>Login history</Text>
      <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2, marginBottom: 6 }}>If you do not recognise a login, change your password.</Text>
      <ListState loading={loading} error={error} empty={!rows.length} emptyText="No logins recorded." onRetry={load} />
      {!loading && !error && rows.slice(0, shown).map((r, i) => {
        const failed = /FAIL|BLOCK|LOCK|DENIED/i.test(String(r.status || ''));
        return (
          <View key={r.id || i} style={{ flexDirection: 'row', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', fontSize: 13, color: colors.text }}>{[r.device, r.browser].filter(Boolean).join(' • ') || 'Unknown device'}</Text>
              <Text style={{ fontSize: 11.5, color: colors.textLight, marginTop: 2 }}>
                {[r.ip_address, [r.city, r.country].filter(Boolean).join(', ')].filter(Boolean).join(' • ')}
              </Text>
              {!!r.login_time && <Text style={{ fontSize: 11.5, color: colors.textLight }}>{when(r.login_time)}{r.logout_time ? ` – signed out ${when(r.logout_time)}` : ''}</Text>}
              {failed && !!r.failure_reason && <Text style={{ fontSize: 11.5, color: colors.error }}>{String(r.failure_reason).replace(/_/g, ' ')}</Text>}
            </View>
            {!!r.status && <Text style={{ fontSize: 11, fontWeight: '800', color: failed ? colors.error : colors.success }}>{String(r.status).toUpperCase()}</Text>}
          </View>
        );
      })}
      {!loading && rows.length > shown && <KitButton title="Show more" outline onPress={() => setShown((n) => n + PAGE)} />}
    </Card>
  );
}
