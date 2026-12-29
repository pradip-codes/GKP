import React, { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, StatusBar as NativeStatusBar, ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../contexts/AuthContext';
import { ThemeProvider, useTheme } from '../contexts/ThemeContext';
import { KeyboardSpace } from '../components/KeyboardSpace';
import { useDeepLinking } from '../hooks/useDeepLinking';
import { usePushNavigation } from '../hooks/usePushNavigation';
import { initI18n } from '../i18n';

function RootNavigation() {
  useDeepLinking();
  usePushNavigation();
  const { colors, isDark } = useTheme();

  return (
    <KeyboardSpace style={{ backgroundColor: colors.bg }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: {
            backgroundColor: colors.bg,
            paddingTop: Platform.OS === 'android' ? NativeStatusBar.currentHeight ?? 0 : 0,
          },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="(public)" />
      </Stack>
    </KeyboardSpace>
  );
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    initI18n().finally(() => setReady(true));
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0A0F0D' }}>
        <ActivityIndicator size="large" color="#0D5CAB" />
      </View>
    );
  }

  return (
    // AuthProvider must wrap ThemeProvider: the theme resolves the current
    // panel (employee/partner/superadmin/admin) from the logged-in role.
    <AuthProvider>
      <ThemeProvider>
        <SafeAreaProvider>
          <RootNavigation />
        </SafeAreaProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}
