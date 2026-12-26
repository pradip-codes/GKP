import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Image,
  BackHandler,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { spacing } from '../theme/spacing';
import { Icon } from './Icon';
import { fetchPartnerWallet } from '../services/partner.service';
import { resolveMediaUrl } from '../services/messenger.service';
import i18n from '../i18n';

interface PartnerTopBarProps {
  name?: string;
  code?: string;
  balance?: string;
  notificationUnread?: number;
  onMenuPress?: () => void;
}

/**
 * Shared partner top navbar — mirrors website PartnerHeader:
 * logo + brand left; Search + Notifications + Wallet Balance + Theme + Profile right.
 */
export function PartnerTopBar({
  name,
  code,
  balance,
  notificationUnread = 0,
  onMenuPress,
}: PartnerTopBarProps) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { colors: themeColors, isDark } = useTheme();

  const [menuVisible, setMenuVisible] = useState(false);
  const [walletBalance, setWalletBalance] = useState<string | null>(balance ?? null);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (balance !== undefined) {
      setWalletBalance(balance);
      return;
    }
    fetchPartnerWallet()
      .then((res: any) => {
        const w = res?.wallet || res?.data || res || {};
        setWalletBalance(
          `₹${Number(w.available_balance || w.balance || 0).toLocaleString('en-IN')}`
        );
      })
      .catch(() => setWalletBalance('₹0'));
  }, [balance]);

  useEffect(() => {
    if (!menuVisible) return;
    const backAction = () => {
      setMenuVisible(false);
      return true;
    };
    const handler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => handler.remove();
  }, [menuVisible]);

  const partnerName = name || user?.full_name || user?.name || 'Partner';
  const partnerCode = code || user?.partner_code || '';
  const initial = (partnerName || 'P')[0].toUpperCase();
  const avatarUri = user?.profile_photo_url ? resolveMediaUrl(user.profile_photo_url) : null;
  const isTeamMember = (user?.role || '').toUpperCase() === 'TEAM_MEMBER';

  const menuItems = [
    { icon: 'person-circle', label: 'Profile Hub', route: '/(app)/profile' },
    { icon: 'shield-checkmark', label: 'KYC Centre', route: '/(app)/partner-kyc' },
    { icon: 'megaphone', label: 'Marketing Center', route: '/(app)/marketing' },
    { icon: 'school', label: 'Training Academy', route: '/(app)/training' },
    { icon: 'wallet', label: 'Wallet', route: '/(app)/wallet' },
    { icon: 'git-branch', label: 'Refers', route: '/(app)/partner-referrals' },
    { icon: 'notifications', label: 'Notifications', route: '/(app)/notifications' },
    ...(isTeamMember ? [] : [{ icon: 'people-circle', label: 'Manage Team', route: '/(app)/team' }]),
    { icon: 'headset', label: 'Support Center', route: '/(app)/support' },
    { icon: 'settings', label: 'Settings', route: '/(app)/partner-settings' },
  ] as { icon: string; label: string; route: string }[];

  return (
    <>
      <View
        style={[
          styles.navbar,
          { backgroundColor: themeColors.card, borderColor: themeColors.border },
        ]}
      >
        <View style={styles.navbarLeft}>
          {/* Hamburger — opens partner sidebar (left side) */}
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: themeColors.bg }]}
            onPress={onMenuPress}
            activeOpacity={0.8}
            accessibilityLabel="Open menu"
          >
            <Ionicons name="menu-outline" size={20} color={themeColors.primary} />
          </TouchableOpacity>
          <Image
            source={require('../assets/images/logo.webp')}
            style={styles.navbarLogo}
            resizeMode="contain"
          />
          <View style={{ flexShrink: 1 }}>
            <Text style={[styles.navbarBrand, { color: themeColors.text }]} numberOfLines={1}>
              {i18n.t('partnertopbar.gharkapaisa', 'GharKaPaisa')}
            </Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          {/* Notifications Bell + Badge */}
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: themeColors.bg }]}
            onPress={() => router.push('/(app)/notifications' as any)}
            activeOpacity={0.8}
            accessibilityLabel="Notifications"
          >
            <Ionicons name="notifications-outline" size={18} color={themeColors.text} />
            {notificationUnread > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {notificationUnread > 99 ? '99+' : notificationUnread}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {/* Clickable Wallet Balance Chip */}
          <TouchableOpacity
            style={[
              styles.walletChip,
              {
                backgroundColor: isDark
                  ? 'rgba(156, 216, 61, 0.14)'
                  : 'rgba(156, 216, 61, 0.18)',
                borderColor: isDark
                  ? 'rgba(156, 216, 61, 0.35)'
                  : 'rgba(27, 116, 187, 0.25)',
              },
            ]}
            onPress={() => router.push('/(app)/wallet' as any)}
            activeOpacity={0.8}
          >
            <Ionicons
              name="wallet-outline"
              size={14}
              color={isDark ? themeColors.accent : themeColors.primaryDark}
            />
            <Text
              style={[
                styles.walletChipText,
                { color: isDark ? themeColors.accent : themeColors.primaryDark },
              ]}
              numberOfLines={1}
            >
              {walletBalance ?? '₹0'}
            </Text>
          </TouchableOpacity>

          {/* Profile Avatar Button */}
          <TouchableOpacity
            style={[
              styles.profileBtn,
              {
                backgroundColor: themeColors.primary,
              },
            ]}
            onPress={() => setMenuVisible(true)}
            activeOpacity={0.85}
          >
            {avatarUri && !imgError ? (
              <Image
                source={{ uri: avatarUri }}
                style={styles.avatarImg}
                onError={() => setImgError(true)}
              />
            ) : (
              <Text style={styles.avatarInitial}>{initial}</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Profile dropdown menu */}
      <Modal
        visible={menuVisible}
        transparent
        animationType="none"
        onRequestClose={() => setMenuVisible(false)}
      >
        <View style={styles.menuOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setMenuVisible(false)}
          />
          <View
            style={[
              styles.menuCard,
              { backgroundColor: themeColors.card, borderColor: themeColors.border },
            ]}
          >
            {/* Partner identity */}
            <View style={styles.menuIdentity}>
              <View
                style={[styles.menuAvatar, { backgroundColor: themeColors.primary + '15' }]}
              >
                {avatarUri && !imgError ? (
                  <Image source={{ uri: avatarUri }} style={styles.avatarImg} />
                ) : (
                  <Icon name="person" size={22} color={themeColors.primary} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.menuName, { color: themeColors.text }]} numberOfLines={1}>
                  {partnerName}
                </Text>
                {partnerCode ? (
                  <Text style={[styles.menuCode, { color: themeColors.textLight }]}>
                    Partner Code: {partnerCode}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Available balance row */}
            <TouchableOpacity
              style={[
                styles.menuBalanceRow,
                { backgroundColor: themeColors.bg, borderColor: themeColors.border },
              ]}
              onPress={() => {
                setMenuVisible(false);
                router.push('/(app)/wallet' as any);
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon
                  name="wallet"
                  size={16}
                  color={isDark ? themeColors.accent : '#15803D'}
                />
                <Text style={[styles.menuBalanceLabel, { color: themeColors.textLight }]}>
                  {i18n.t('partnertopbar.available_balance', 'Available Balance')}
                </Text>
              </View>
              <Text style={[styles.menuBalanceValue, { color: themeColors.text }]}>
                {walletBalance ?? '—'}
              </Text>
            </TouchableOpacity>

            {/* Menu items */}
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {menuItems.map((item) => (
                <TouchableOpacity
                  key={item.label}
                  style={[styles.menuItem, { borderBottomColor: themeColors.border }]}
                  onPress={() => {
                    setMenuVisible(false);
                    router.push(item.route as any);
                  }}
                  activeOpacity={0.7}
                >
                  <Icon
                    name={item.icon as any}
                    size={18}
                    color={themeColors.textMid || themeColors.textLight}
                  />
                  <Text style={[styles.menuItemText, { color: themeColors.text }]}>
                    {item.label}
                  </Text>
                  <Icon name="chevron-right" size={16} color={themeColors.textLight} />
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[styles.menuItem, styles.menuLogout]}
              onPress={async () => {
                setMenuVisible(false);
                await logout();
                router.replace('/(auth)/login');
              }}
              activeOpacity={0.7}
            >
              <Icon name="log-out" size={18} color={themeColors.error} />
              <Text style={[styles.menuItemText, { color: themeColors.error }]}>
                {i18n.t('partnertopbar.logout', 'Logout')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  navbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 16,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    marginBottom: 10,
    borderWidth: 1,
    gap: 8,
  },
  navbarLeft: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  navbarLogo: { width: 28, height: 28 },
  navbarBrand: { fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#EF4444',
    borderRadius: 9,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: '#FFF', fontSize: 9, fontWeight: '900' },
  walletChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: 96,
  },
  walletChipText: { fontSize: 11.5, fontWeight: '800' },
  profileBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitial: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  menuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 84,
    paddingHorizontal: spacing.md,
  },
  menuCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  menuIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12 },
  menuAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  menuName: { fontSize: 15, fontWeight: '800' },
  menuCode: { fontSize: 11, marginTop: 2 },
  menuBalanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 6,
  },
  menuBalanceLabel: { fontSize: 12 },
  menuBalanceValue: { fontSize: 15, fontWeight: '800' },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  menuItemText: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  menuLogout: { borderBottomWidth: 0, marginTop: 4 },
});
