import React, { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import apiClient from '../services/api';
import { inr } from '../services/serviceRequests.service';
import { apiError } from './ScreenKit';
import { KpiPanel } from './attendance/attendanceKit';

interface Tally { total: number; todo: number; statuses: Record<string, number>; amounts: Record<string, number>; services: Record<string, { total: number; todo: number }> }
type IconName = React.ComponentProps<typeof Ionicons>['name'];

// `todo` names the records that wait for our staff
const SECTIONS: { id: 'recharge' | 'travel'; title: string; page: string; todo: string; paid: string; stats: [string, string][]; services: [string, string, IconName][] }[] = [
  {
    id: 'recharge', title: 'Recharge & Bills', page: 'admin-recharges', todo: 'pending', paid: 'SUCCESS',
    stats: [['PENDING', 'Pending'], ['SUCCESS', 'Successful'], ['FAILED', 'Refunded']],
    services: [['prepaid', 'Prepaid', 'phone-portrait-outline'], ['postpaid', 'Postpaid', 'receipt-outline'], ['dth', 'DTH', 'tv-outline'], ['electricity', 'Electricity', 'flash-outline'], ['ott', 'OTT', 'play-circle-outline']],
  },
  {
    id: 'travel', title: 'Travel & Transit', page: 'admin-service-desk', todo: 'to do', paid: 'COMPLETED',
    stats: [['REQUESTED', 'Send price'], ['QUOTED', 'Price sent'], ['PAID', 'To book'], ['COMPLETED', 'Completed']],
    services: [['flight', 'Flight', 'airplane-outline'], ['train', 'Train', 'train-outline'], ['bus', 'Bus', 'bus-outline'], ['hotel', 'Hotel', 'bed-outline']],
  },
];

/** Recharge & Bills and Travel & Transit on the admin dashboards. Each number and service opens its records. */
export function ServicesOverview({ version = 0 }: { version?: number }) {
  const { colors } = useTheme();
  const router = useRouter();
  const [summary, setSummary] = useState<{ recharge: Tally; travel: Tally } | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);

  // Loads again when the user comes back from the records, or pulls to refresh (version)
  const load = useCallback(() => {
    setError('');
    apiClient.get('/service-requests/admin/summary').then((res) => setSummary(res.data.data)).catch((e) => {
      if (e?.response?.status === 403) setHidden(true); // operators do not handle these records
      else setError(apiError(e, 'Could not load the numbers.'));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  useFocusEffect(load);
  if (hidden) return null;

  return (
    <>
      {SECTIONS.map(({ id, title, page, todo, paid, stats, services }) => {
        const data = summary?.[id];
        const open = (params: { status?: string; service?: string }) =>
          router.navigate({ pathname: `/(app)/${page}`, params: { status: 'ALL', service: '', ...params, opened: String(Date.now()) } } as any);
        return (
          <View key={id} style={{ gap: 10 }}>
            <KpiPanel
              title={title}
              main={data ? data.total : '--'}
              note={data ? `${inr(data.amounts[paid] || 0)} completed` : undefined}
              perRow={stats.length > 3 ? 2 : 3}
              items={stats.map(([key, label]) => ({ key, label, count: data ? data.statuses[key] || 0 : '--' }))}
              onSelect={(status) => open({ status })}
              action={(
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`View all, ${title}`} onPress={() => open({})} style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.2)' }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>View all</Text>
                </TouchableOpacity>
              )}
            />
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {services.map(([service, label, icon]) => {
                const one = data?.services[service];
                return (
                  <TouchableOpacity key={service} accessibilityRole="button" accessibilityLabel={`${label}: ${one?.total || 0} total, ${one?.todo || 0} ${todo}`} activeOpacity={0.7} onPress={() => open({ service })}
                    style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 2, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                    <Ionicons name={icon} size={22} color={colors.primary} />
                    <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>{label}</Text>
                    <Text numberOfLines={1} style={{ color: one?.todo ? '#D97706' : colors.textMid, fontSize: 10.5, fontWeight: '600' }}>{one?.todo ? `${one.todo} ${todo}` : `${one?.total || 0} total`}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );
      })}
      {!!error && (
        <TouchableOpacity accessibilityRole="button" onPress={load}>
          <Text style={{ color: colors.error, fontSize: 13 }}>{error} Tap to try again.</Text>
        </TouchableOpacity>
      )}
    </>
  );
}
