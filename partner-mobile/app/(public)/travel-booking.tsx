import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { fetchTravelServices } from '../../services/cms.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface TravelType {
  id: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  bg: string;
}

const DEFAULT_TRAVEL_TYPES: TravelType[] = [
  {
    id: 'flight',
    title: 'Flight Booking',
    description: 'Domestic and international flights',
    icon: 'plane',
    color: '#008A60',
    bg: '#EFF6FF',
  },
  {
    id: 'train',
    title: 'Train Tickets (IRCTC)',
    description: 'Train tickets across India',
    icon: 'activity',
    color: '#10B981',
    bg: '#ECFDF5',
  },
  {
    id: 'bus',
    title: 'Bus Reservation',
    description: 'Intercity AC Sleeper, Volvo, and State transport buses',
    icon: 'bus',
    color: '#F59E0B',
    bg: '#FFFBEB',
  },
  {
    id: 'hotel',
    title: 'Hotels & Homestays',
    description: 'Hotels and homestays',
    icon: 'home',
    color: '#8B5CF6',
    bg: '#F5F3FF',
  },
];

export default function TravelBookingScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const [travelList, setTravelList] = useState<TravelType[]>(DEFAULT_TRAVEL_TYPES);

  useEffect(() => {
    fetchTravelServices()
      .then((res) => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          const mapped = res.data.map((item: any, idx: number) => ({
            id: item.id || `travel-${idx}`,
            title: item.name || item.title || 'Travel Service',
            description: item.description || '',
            icon: item.icon || 'plane',
            color: DEFAULT_TRAVEL_TYPES[idx % DEFAULT_TRAVEL_TYPES.length].color,
            bg: DEFAULT_TRAVEL_TYPES[idx % DEFAULT_TRAVEL_TYPES.length].bg,
          }));
          setTravelList(mapped);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} showsVerticalScrollIndicator={false}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{i18n.t('travel_booking.travel_booking','Travel Booking')} </Text>
        <View style={{ width: 24 }} />
      </View>

      {/* Hero */}
      <View style={styles.hero}>
        <Icon name="map" size={48} color={colors.primary} />
        <Text style={styles.heroTitle}>{i18n.t('travel_booking.book_your_travel','Book Your Travel')} </Text>
        <Text style={styles.heroSubtitle}>
          Flights, trains, buses and hotels are coming soon
        </Text>
      </View>

      {/* Services List */}
      <View style={styles.travelList}>
        {travelList.map((travel) => (
          <View key={travel.id}>
            <Card style={styles.travelCard}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.iconContainer, { backgroundColor: travel.bg }]}>
                  <Icon name={travel.icon as any} size={28} color={travel.color} />
                </View>
                <View style={styles.tagBadge}>
                  <Text style={styles.tagText}>Coming soon</Text>
                </View>
              </View>
              <Text style={styles.travelTitle}>{travel.title}</Text>
              <Text style={styles.travelDesc} numberOfLines={2}>
                {travel.description}
              </Text>
            </Card>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: spacing.xs,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.md,
  },
  heroSubtitle: {
    fontSize: 14,
    color: colors.textMid,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 20,
  },
  travelList: {
    padding: spacing.md,
    gap: spacing.md,
  },
  travelCard: {
    padding: spacing.md,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tagBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#10B98140',
  },
  tagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  travelTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  travelDesc: {
    fontSize: 13,
    color: colors.textMid,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
});
