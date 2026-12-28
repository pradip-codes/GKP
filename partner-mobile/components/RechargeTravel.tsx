import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';

const SECTIONS = [
  {
    title: 'Recharge & Bills',
    items: [
      { label: 'To Mobile', img: require('../assets/images/tomobile.webp') },
      { label: 'Recharge', img: require('../assets/images/recharge.webp') },
      { label: 'Electricity', img: require('../assets/images/electricitybill.webp') },
      { label: 'Loan Repay', img: require('../assets/images/loan.webp') },
      { label: 'FASTag', img: require('../assets/images/fastag.webp') },
    ],
  },
  {
    title: 'Travel & Transit',
    items: [
      { label: 'Flight Booking', img: require('../assets/images/flight.webp') },
      { label: 'Train Ticket', img: require('../assets/images/train.webp') },
      { label: 'Bus Booking', img: require('../assets/images/bus.webp') },
      { label: 'Hotel Stay', img: require('../assets/images/hotel.webp') },
    ],
  },
];

const TILES: Record<string, ['recharge' | 'travel', string]> = {
  'To Mobile': ['recharge', 'prepaid'], Recharge: ['recharge', 'prepaid'], Electricity: ['recharge', 'electricity'], 'Loan Repay': ['recharge', 'loan'], FASTag: ['recharge', 'fastag'],
  'Flight Booking': ['travel', 'flight'], 'Train Ticket': ['travel', 'train'], 'Bus Booking': ['travel', 'bus'], 'Hotel Stay': ['travel', 'hotel'],
};

/** The home page's recharge and travel tiles, for the dashboard. */
export function RechargeTravel() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : '#E3EBE8';
  return (
    <>
      {SECTIONS.map(({ title, items }) => (
        <View key={title} style={styles.section}>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          <View style={styles.row}>
            {items.map(({ label, img }) => (
              <TouchableOpacity
                key={label}
                onPress={() => router.navigate({ pathname: `/(app)/${TILES[label][0]}`, params: { service: TILES[label][1], opened: String(Date.now()) } } as any)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={[styles.tile, { backgroundColor: isDark ? '#0D1411' : '#E8F7EF', borderColor }]}
              >
                <View style={[styles.iconBox, { backgroundColor: isDark ? colors.card : '#FFFFFF', borderColor }]}>
                  <Image source={img} style={styles.icon} resizeMode="contain" />
                </View>
                <Text style={[styles.label, { color: colors.text }]} numberOfLines={2}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 18 },
  title: { fontSize: 19, fontWeight: '800', letterSpacing: -0.4, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 6 },
  tile: { flex: 1, alignItems: 'center', paddingVertical: 9, paddingHorizontal: 2, borderRadius: 8, borderWidth: 1 },
  iconBox: { width: 40, height: 40, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 5 },
  icon: { width: 26, height: 26 },
  label: { fontSize: 10.5, lineHeight: 13, fontWeight: '700', textAlign: 'center' },
});
