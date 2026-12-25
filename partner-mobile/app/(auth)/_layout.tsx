import React from 'react';
import { Stack } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function AuthLayout() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="home" />
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="verify-email" />
      <Stack.Screen name="products" />
      <Stack.Screen name="product-detail" />
    </Stack>
  );
}
