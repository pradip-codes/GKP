import React from 'react';
import { Stack } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function PublicLayout() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="apply" />
      <Stack.Screen name="bank-cards" />
      <Stack.Screen name="card-benefits" />
      <Stack.Screen name="careers" />
      <Stack.Screen name="contact" />
      <Stack.Screen name="customer-upload" />
      <Stack.Screen name="legal" />
      <Stack.Screen name="physical-application" />
      <Stack.Screen name="policy" />
      <Stack.Screen name="track-application" />
      <Stack.Screen name="web-form" />
    </Stack>
  );
}
