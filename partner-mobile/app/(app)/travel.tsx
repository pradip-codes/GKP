import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AssistedForm, MyRequests } from '../../components/AssistedService';
import { ListState, Pills, ScreenHeader, apiError } from '../../components/ScreenKit';
import { useTheme } from '../../contexts/ThemeContext';
import { ServiceCatalog, fetchServiceCatalog } from '../../services/serviceRequests.service';

const TABS = [{ value: 'flight', label: 'Flight' }, { value: 'train', label: 'Train' }, { value: 'bus', label: 'Bus' }, { value: 'hotel', label: 'Hotel' }] as const;
type Tab = (typeof TABS)[number]['value'];

export default function TravelScreen() {
  const { colors } = useTheme();
  const route = useLocalSearchParams<{ service?: string; opened?: string }>();
  const [active, setActive] = useState<Tab>('flight');
  const [catalog, setCatalog] = useState<ServiceCatalog | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [version, setVersion] = useState(0);

  // The screen stays open in the background, so each tap on a dashboard tile picks its service again
  useEffect(() => {
    const asked = TABS.find((t) => t.value === route.service);
    if (asked) setActive(asked.value);
    if (route.opened) setVersion((v) => v + 1);
  }, [route.service, route.opened]);

  const load = useCallback(async () => {
    setError('');
    try { setCatalog(await fetchServiceCatalog()); } catch (e) { setError(apiError(e, 'Could not load travel services.')); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const refresh = async () => { setRefreshing(true); setVersion((v) => v + 1); await load(); setRefreshing(false); };
  const service = catalog?.services[active];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Travel & Transit" subtitle="Get the price, then pay from your wallet" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Pills options={TABS} selected={active} onPress={setActive} />
        <ListState loading={!catalog && !error} error={catalog ? '' : error} onRetry={load} />
        {!!service && <AssistedForm key={active} service={service} genders={catalog!.genders} onCreated={() => setVersion((v) => v + 1)} />}
        <MyRequests category="travel" version={version} title="My bookings" />
      </ScrollView>
    </View>
  );
}
