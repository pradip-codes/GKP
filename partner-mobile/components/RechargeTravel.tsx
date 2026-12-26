import React from 'react';
import { Alert, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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

/**
 * The home page's recharge and travel tiles, for the partner dashboard. They do not open the home page's
 * screens: those only simulate a payment or booking, and a partner could take a customer's money on that.
 */
export function RechargeTravel() {
  const { colors, isDark } = useTheme();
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
                onPress={() => Alert.alert(label, 'This service is coming soon.')}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${label}, coming soon`}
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
