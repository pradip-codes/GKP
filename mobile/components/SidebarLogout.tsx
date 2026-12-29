import React from 'react';
import { Alert, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import i18n from '../i18n';
import { Icon } from './Icon';

/** Logout at the bottom of every sidebar; it stays in place while the menu above it scrolls. */
export function SidebarLogout({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const { logout } = useAuth();
  const router = useRouter();

  const confirm = () => Alert.alert('Logout', 'Are you sure you want to logout?', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Logout',
      style: 'destructive',
      onPress: async () => {
        onClose();
        await logout();
        router.replace('/(auth)/login' as any);
      },
    },
  ]);

  return (
    <TouchableOpacity onPress={confirm} activeOpacity={0.7} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingTop: 15, paddingBottom: 28, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Icon name="log-out" size={20} color={colors.error} />
      <Text style={{ fontSize: 14.5, fontWeight: '700', color: colors.error }}>{i18n.t('employeetopbar.logout', 'Logout')}</Text>
    </TouchableOpacity>
  );
}
