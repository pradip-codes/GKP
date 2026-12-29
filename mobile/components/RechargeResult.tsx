import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { KitButton } from './ScreenKit';
import { useTheme } from '../contexts/ThemeContext';
import type { RechargeTxn } from '../services/recharge.service';
import { inr } from '../services/serviceRequests.service';

const LOOK = {
  SUCCESS: { color: '#059669', title: 'Payment successful', icon: 'checkmark' },
  PENDING: { color: '#D97706', title: 'Payment is being processed', icon: 'time-outline' },
  FAILED: { color: '#DC2626', title: 'Payment failed', icon: 'close' },
} as const;
const CONFETTI = ['#059669', '#8DC22F', '#F59E0B', '#3B82F6', '#EC4899'];
const PIECES = Array.from({ length: 20 }, (_, i) => {
  const angle = (i / 20) * Math.PI * 2;
  const distance = 85 + (i % 3) * 22;
  return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, color: CONFETTI[i % CONFETTI.length] };
});

/** Animated end of a payment. */
export function RechargeResult({ txn, onClose }: { txn: RechargeTxn | null; onClose: () => void }) {
  const { colors } = useTheme();
  const pop = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);

  useEffect(() => {
    if (!txn) return;
    let open = true;
    let animation: Animated.CompositeAnimation | undefined;
    pop.setValue(0);
    burst.setValue(0);
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (!open) return;
      setStill(reduced);
      if (reduced) { pop.setValue(1); return; }
      animation = Animated.parallel([
        Animated.spring(pop, { toValue: 1, friction: 5, tension: 70, useNativeDriver: true }),
        Animated.timing(burst, { toValue: 1, duration: 1200, delay: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]);
      animation.start();
    });
    return () => { open = false; animation?.stop(); };
  }, [txn, pop, burst]);

  if (!txn) return null;
  const { color, title, icon } = LOOK[txn.status] || LOOK.PENDING;
  const note = txn.status === 'PENDING' ? 'Do not repeat this payment. Its status will update in Recent payments.'
    : txn.status === 'FAILED' ? `${txn.message ? `${txn.message}. ` : ''}The amount is back in your wallet.` : '';
  const fade = burst.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1, 0] });
  const rows = [['Operator', txn.operator_name], ['Number', txn.customer_number], ['Reference', txn.operator_ref || txn.request_id]];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.card }]}>
          <View style={styles.badgeArea}>
            {!still && <Animated.View style={[styles.circle, StyleSheet.absoluteFill, { backgroundColor: color, opacity: burst.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }), transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.8] }) }] }]} />}
            {!still && txn.status === 'SUCCESS' && PIECES.map((p, i) => (
              <Animated.View key={i} style={[styles.piece, {
                backgroundColor: p.color, borderRadius: i % 2 ? 4 : 2, opacity: fade,
                transform: [
                  { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.x] }) },
                  { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.y] }) },
                  { rotate: burst.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '240deg'] }) },
                ],
              }]} />
            ))}
            <Animated.View style={[styles.circle, { backgroundColor: color, transform: [{ scale: pop }] }]}>
              <Ionicons name={icon} size={58} color="#fff" />
            </Animated.View>
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.amount, { color: colors.text }]}>{inr(Number(txn.amount))}</Text>
          {!!note && <Text style={[styles.note, { color: colors.textMid }]}>{note}</Text>}
          <View style={[styles.rows, { backgroundColor: colors.bgSecondary }]}>
            {rows.map(([name, value]) => (
              <View key={name} style={styles.row}>
                <Text style={{ color: colors.textMid, fontSize: 13 }}>{name}</Text>
                <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'right' }}>{value}</Text>
              </View>
            ))}
          </View>
          <KitButton title="Done" large onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.6)' },
  card: { borderRadius: 24, padding: 24, paddingTop: 32, overflow: 'hidden' },
  badgeArea: { width: 104, height: 104, alignSelf: 'center', marginBottom: 20 },
  circle: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center' },
  piece: { position: 'absolute', left: 48, top: 48, width: 8, height: 8 },
  title: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  amount: { fontSize: 34, fontWeight: '800', textAlign: 'center', marginTop: 4, marginBottom: 8 },
  note: { fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 6 },
  rows: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4, marginTop: 10, marginBottom: 20 },
  row: { flexDirection: 'row', gap: 16, paddingVertical: 9 },
});
