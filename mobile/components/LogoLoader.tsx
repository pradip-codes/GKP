import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';

interface LogoLoaderProps {
  size?: number;
  fullScreen?: boolean;
}

// Website LoadingLogo parity — logo flips horizontally on a blurred backdrop.
// Uses the dedicated loader asset (logo-loader.webp) like LoadingState.
export const LogoLoader: React.FC<LogoLoaderProps> = ({ size = 110, fullScreen = false }) => {
  const { isDark } = useTheme();
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1600,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  // scaleX -1 → 1 simulates the horizontal 3D flip, faster cycle
  const scaleX = spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, -1, 1] });

  const logo = (
    <Animated.View style={{ transform: [{ perspective: 600 }, { scaleX }] }}>
      <Image
        source={require('../assets/images/logo-loader.webp')}
        style={{ width: size, height: size }}
        resizeMode="contain"
      />
    </Animated.View>
  );

  if (fullScreen) {
    return (
      <View style={[styles.fullscreen, { backgroundColor: isDark ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.85)' }]}>
        {logo}
      </View>
    );
  }

  return <View style={styles.wrapper}>{logo}</View>;
};

const styles = StyleSheet.create({
  fullscreen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
  },
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default LogoLoader;
