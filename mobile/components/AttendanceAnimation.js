import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import { Icon } from './Icon';

const PREPARING_STEPS = [
  { label: 'Preparing face scan', sub: 'Setting up a secure check', icon: 'camera' },
  { label: 'Finding your location', sub: 'Please allow camera and location', icon: 'location' },
];
const CHECKING_STEPS = [
  { label: 'Verifying your identity', sub: 'Matching your live photo', icon: 'shield-check' },
  { label: 'Confirming your location', sub: 'Checking office zone', icon: 'location' },
  { label: 'Almost done', sub: 'Finalizing your attendance', icon: 'sparkles' },
];

// A value that runs 0 -> 1 again and again. `offset` starts it part of the way through.
const useLoop = (duration, easing = Easing.linear, offset = 0) => {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }));
    const timer = setTimeout(() => loop.start(), offset);
    return () => { clearTimeout(timer); loop.stop(); };
  }, [value, duration, easing, offset]);
  return value;
};

const easeOut = Easing.out(Easing.ease);
const easeInOut = Easing.inOut(Easing.ease);

/** Shown while attendance is being marked. checking = the scan is done and the server is judging it. */
export default function AttendanceAnimation({ checking = false }) {
  const steps = checking ? CHECKING_STEPS : PREPARING_STEPS;
  const [index, setIndex] = useState(0);
  const pulse1 = useLoop(2000, easeOut);
  const pulse2 = useLoop(2000, easeOut, 1000);
  const spin = useLoop(1500);
  const beam = useLoop(1900, easeInOut);
  const bar = useLoop(1400, easeInOut);
  const appear = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => Math.min(i + 1, steps.length - 1)), 1800);
    return () => clearInterval(timer);
  }, [steps]);

  useEffect(() => {
    appear.setValue(0);
    Animated.timing(appear, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [appear, index]);

  const step = steps[index];
  const ring = (value) => ({
    opacity: value.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 0.55, 0] }),
    transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.4] }) }],
  });

  return (
    <View style={styles.box} accessibilityRole="progressbar" accessibilityLabel={step.label} accessibilityLiveRegion="polite">
      <View style={styles.emblem}>
        <Animated.View style={[styles.ring, ring(pulse1)]} />
        <Animated.View style={[styles.ring, ring(pulse2)]} />
        <Animated.View style={[styles.arc, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} />
        <View style={styles.orb}>
          <Animated.View style={{ opacity: appear, transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
            <Icon name={step.icon} size={34} color="#FFFFFF" />
          </Animated.View>
          <Animated.View style={[styles.beam, { transform: [{ translateY: beam.interpolate({ inputRange: [0, 0.5, 1], outputRange: [-38, 38, -38] }) }] }]} />
        </View>
      </View>
      <Animated.View style={{ alignItems: 'center', opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
        <Text style={styles.label}>{step.label}</Text>
        <Text style={styles.sub}>{step.sub}</Text>
      </Animated.View>
      <View style={styles.track}>
        <Animated.View style={[styles.bar, { transform: [{ translateX: bar.interpolate({ inputRange: [0, 1], outputRange: [-90, 220] }) }] }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', paddingVertical: 14 },
  emblem: { width: 124, height: 124, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  ring: { position: 'absolute', width: 104, height: 104, borderRadius: 52, borderWidth: 2, borderColor: '#10B981' },
  arc: { position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 3, borderColor: 'rgba(16,185,129,0.16)', borderTopColor: '#059669', borderRightColor: '#10B981' },
  orb: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#059669', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  beam: { position: 'absolute', left: 0, right: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.85)' },
  label: { fontSize: 18, fontWeight: '800', color: '#064E3B', textAlign: 'center' },
  sub: { fontSize: 13.5, fontWeight: '500', color: '#4B5563', marginTop: 4, textAlign: 'center' },
  track: { width: 220, height: 6, borderRadius: 3, backgroundColor: '#DCFCE7', overflow: 'hidden', marginTop: 20 },
  bar: { width: 90, height: 6, borderRadius: 3, backgroundColor: '#10B981' },
});
