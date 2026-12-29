import React, { useEffect, useRef, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { resolveMediaUrl } from '../services/messenger.service';

// The same images the website maps by filename
const LOCAL_IMAGES: Record<string, any> = {
  'lifetimefree card.png': require('../assets/images/lifetimefree card.webp'),
  'loan.png': require('../assets/images/loan.webp'),
  'insurance.png': require('../assets/images/insurance.webp'),
  'smart emi.png': require('../assets/images/smart emi.webp'),
  'emi.jpeg': require('../assets/images/emi.webp'),
  'hdfc pixel card.png': require('../assets/images/hdfc pixel card.webp'),
  'offerbanner.png': require('../assets/images/offerbanner.webp'),
};

// Shown when the server has no banners; same list as the website's employee dashboard
const DEFAULT_BANNERS = [
  { title: 'Mega Offers & Rewards', image_url: 'offerbanner.png', click_url: '/employee/credit-cards' },
  { title: 'Lifetime Free Credit Cards', image_url: 'lifetimefree card.png', click_url: '/employee/credit-cards' },
  { title: 'Instant Personal & Business Loans', image_url: 'loan.png', click_url: '/employee/loans' },
  { title: 'Smart EMI on Credit Card', image_url: 'smart emi.png', click_url: '/employee/smart-emi' },
  { title: 'HDFC Bank Pixel Credit Card', image_url: 'hdfc pixel card.png', click_url: '/employee/credit-cards' },
  { title: 'Comprehensive Insurance Plans', image_url: 'insurance.png', click_url: '/employee/insurance' },
];

const imageOf = (url: any) => {
  const raw = String(url || '').trim();
  let filename = raw.split(/[\\/]/).pop() || '';
  try { filename = decodeURIComponent(filename); } catch { /* keep the raw name */ }
  if (LOCAL_IMAGES[filename]) return LOCAL_IMAGES[filename];
  const uri = resolveMediaUrl(raw);
  return uri ? { uri } : LOCAL_IMAGES['offerbanner.png'];
};

/** Website addresses set on a banner, as pages of the employee panel. */
const routeOf = (url: string) => {
  if (/smart-emi/i.test(url)) return '/(app)/employee-smart-emi';
  if (/loan-on-(credit-)?card/i.test(url)) return '/(app)/employee-loan-on-card';
  if (/loan/i.test(url)) return '/(app)/employee-loans';
  if (/insurance/i.test(url)) return '/(app)/employee-insurance';
  if (/contest/i.test(url)) return '/(app)/employee-contests';
  return '/(app)/employee-credit-cards';
};

/** Offer banners of the employee dashboard: full image, swipeable, moves on by itself. */
export function OfferBanners({ banners }: { banners: any[] }) {
  const router = useRouter();
  const { colors } = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const slides = banners.length > 0 ? banners : DEFAULT_BANNERS;

  // Depends on index so a manual swipe restarts the countdown
  useEffect(() => {
    if (slides.length <= 1 || !width) return;
    const timer = setTimeout(() => {
      const next = (index + 1) % slides.length;
      scrollRef.current?.scrollTo({ x: next * width, animated: true });
      setIndex(next);
    }, 4500);
    return () => clearTimeout(timer);
  }, [index, slides.length, width]);

  const open = (url?: string) => {
    if (/^https?:\/\//i.test(url || '')) Linking.openURL(url as string).catch(() => {});
    else router.push(routeOf(url || '') as any);
  };

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => { if (width) setIndex(Math.round(e.nativeEvent.contentOffset.x / width)); }}
      >
        {slides.map((slide, i) => (
          <TouchableOpacity
            key={slide.id ?? i}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={slide.title || slide.name || 'Offer'}
            onPress={() => open(slide.click_url)}
            style={[styles.slide, { width, backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Image source={imageOf(slide.image_url || slide.image)} style={styles.image} resizeMode="contain" />
          </TouchableOpacity>
        ))}
      </ScrollView>
      {slides.length > 1 && (
        <View style={styles.dots}>
          {slides.map((slide, i) => (
            <View key={slide.id ?? i} style={[styles.dot, { backgroundColor: colors.border }, i === index && { width: 20, backgroundColor: colors.primary }]} />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 16 },
  slide: { aspectRatio: 2.2, borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
