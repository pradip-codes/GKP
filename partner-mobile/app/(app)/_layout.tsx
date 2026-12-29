import React, { useState, useEffect, useRef } from 'react';
import { Tabs, Redirect, useRouter, usePathname, useGlobalSearchParams } from 'expo-router';
import { Text, View, StyleSheet, AppState, TouchableOpacity, ScrollView, Image, BackHandler, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../contexts/ThemeContext';
import { LoadingState } from '../../components/LoadingState';
import { PartnerDock, PartnerDockItem } from '../../components/PartnerDock';
import { useKeyboardOpen } from '../../components/KeyboardSpace';
import { PartnerTopBar } from '../../components/PartnerTopBar';
import { notificationService } from '../../services/notification.service';
import { PARTNER_HOME } from '../../utils/appAccess';

// Pages open to a partner whose account is not active yet (same list as the website PartnerLayout)
const RESTRICTED_PATHS = ['/partner-dashboard', '/partner-kyc', '/profile', '/notifications', '/partner-settings'];

// Pages a team member may not open (same list as the website PartnerLayout)
const TEAM_MEMBER_BLOCKED_PATHS = ['/team', '/partner-reports'];

// Not offered to partners: old links to these pages go to the dashboard.
// Marketing and training are hidden for now. To bring them back, remove them here and add them to the menu in PartnerTopBar.
const REMOVED_PATHS = ['/messenger', '/travel-utilities', '/marketing', '/training'];

const isUnder = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

export default function PartnerLayout() {
  const { isAuthenticated, isLoading, userRole, user, logout } = useAuth();
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const routeParams = useGlobalSearchParams<{ category?: string }>();

  const [notificationUnread, setNotificationUnread] = useState<number>(0);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      setMenuOpen(false);
      return true;
    });
    return () => handler.remove();
  }, [menuOpen]);

  useEffect(() => {
    if (!isAuthenticated) return;
    
    const stopListening = notificationService.onUnreadCount(setNotificationUnread);
    const fetchUnread = async () => {
      try {
        await notificationService.fetchUnreadCount();
      } catch (_) {}
    };
    fetchUnread();
    // Again whenever the partner comes back to the app
    const appStateSub = AppState.addEventListener('change', (nextState) => { if (nextState === 'active') fetchUnread(); });
    return () => {
      stopListening();
      appStateSub.remove();
    };
  }, [isAuthenticated]);

  const isTeamMember = String(userRole || '').toUpperCase() === 'TEAM_MEMBER';
  const accountStatus = String(user?.status || 'active').toLowerCase();
  const isRestricted = ['pending', 'inactive', 'rejected'].includes(accountStatus);
  const isBlocked = ['blocked', 'suspended'].includes(accountStatus);

  useEffect(() => {
    if (isAuthenticated && !isLoading && isBlocked) {
      logout().finally(() => router.replace('/(auth)/login' as any));
    }
  }, [isAuthenticated, isLoading, isBlocked, logout, router]);

  const mustGoHome =
    REMOVED_PATHS.some((path) => isUnder(pathname, path)) ||
    (isRestricted && !RESTRICTED_PATHS.some((path) => isUnder(pathname, path))) ||
    (isTeamMember && TEAM_MEMBER_BLOCKED_PATHS.some((path) => isUnder(pathname, path)));

  // Redirects from an effect: a <Redirect> while rendering would unmount the tabs and loop
  const redirectedFrom = useRef<string | null>(null);
  useEffect(() => {
    if (!mustGoHome) {
      redirectedFrom.current = null;
    } else if (isAuthenticated && !isLoading && redirectedFrom.current !== pathname) {
      redirectedFrom.current = pathname;
      router.replace(PARTNER_HOME as any);
    }
  }, [mustGoHome, isAuthenticated, isLoading, pathname, router]);

  if (isLoading) return <LoadingState message="Loading your workspace..." />;
  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;

  // Always the bank boxes, even when one bank's cards were left open
  const openCreditCards = () => router.navigate({ pathname: '/(app)/products', params: { category: 'credit_card', company: '', type: '' } } as any);

  const dockItems: PartnerDockItem[] = [
    { id: 'panel', label: 'Dashboard', icon: 'home', active: pathname.includes('/partner-dashboard'), onPress: () => router.navigate(PARTNER_HOME as any) },
    { id: 'apps', label: 'Applications', icon: 'document-text', active: pathname.includes('/partner-applications'), onPress: () => router.navigate('/(app)/partner-applications' as any) },
    { id: 'add', label: 'Add Lead', icon: 'add', isCenter: true, onPress: openCreditCards },
    { id: 'credit-card', label: 'Credit Card', icon: 'card', active: pathname.includes('/products') && routeParams.category === 'credit_card', onPress: openCreditCards },
    { id: 'menu', label: 'More', icon: 'menu', onPress: () => setMenuOpen(true) },
  ];

  // Bottom space so the floating dock never covers screen content
  const dockClearance = Math.max(insets.bottom, Platform.OS === 'ios' ? 12 : 8) + 86;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingBottom: keyboardOpen ? 0 : dockClearance }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, backgroundColor: colors.bg }}>
        <PartnerTopBar notificationUnread={notificationUnread} onMenuPress={() => setMenuOpen(true)} />
      </View>
      <Tabs backBehavior="history" screenOptions={{ headerShown: false, tabBarStyle: { display: 'none' } }}>
        <Tabs.Screen name="add-lead" />
        <Tabs.Screen name="application-details" />
        <Tabs.Screen name="applications" />
        <Tabs.Screen name="customer-details" />
        <Tabs.Screen name="customers" />
        <Tabs.Screen name="finance-buddy" />
        <Tabs.Screen name="lead-details" />
        <Tabs.Screen name="leads" />
        <Tabs.Screen name="marketing" />
        <Tabs.Screen name="messenger" />
        <Tabs.Screen name="notifications" />
        <Tabs.Screen name="partner-applications" />
        <Tabs.Screen name="partner-dashboard" />
        <Tabs.Screen name="partner-kyc" />
        <Tabs.Screen name="partner-referrals" />
        <Tabs.Screen name="partner-reports" />
        <Tabs.Screen name="partner-settings" />
        <Tabs.Screen name="products" />
        <Tabs.Screen name="profile" />
        <Tabs.Screen name="recharge" />
        <Tabs.Screen name="security" />
        <Tabs.Screen name="share-tracking" />
        <Tabs.Screen name="support" />
        <Tabs.Screen name="team" />
        <Tabs.Screen name="team-dashboard" />
        <Tabs.Screen name="training" />
        <Tabs.Screen name="travel" />
        <Tabs.Screen name="travel-utilities" />
        <Tabs.Screen name="vault" />
        <Tabs.Screen name="wallet" />
      </Tabs>
      {/* While typing, the space is for the page */}
      {!keyboardOpen && <PartnerDock items={dockItems} />}

      {/* Side menu */}
      {menuOpen && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 10000 }]}>
          <View style={sidebarStyles.overlay}>
            <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setMenuOpen(false)} />
            <View style={[sidebarStyles.drawer, { backgroundColor: isDark ? colors.card : '#FFFFFF', borderColor: colors.border, paddingTop: Math.max(insets.top, 10) }]}>
              <View style={[sidebarStyles.drawerHeader, { borderBottomColor: colors.border }]}>
                <Image source={require('../../assets/images/logo.webp')} style={sidebarStyles.drawerLogo} resizeMode="contain" />
                <Text style={[sidebarStyles.drawerTitle, { color: isDark ? colors.text : '#111827' }]}>GharKaPaisa</Text>
                <TouchableOpacity onPress={() => setMenuOpen(false)} style={sidebarStyles.closeBtn}>
                  <Ionicons name="close" size={22} color={isDark ? colors.text : '#111827'} />
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
                {SIDEBAR_ITEMS.filter((item) => {
                  if (isRestricted) {
                    return item.id === 'panel';
                  }
                  if (isTeamMember && (item.id === 'reports' || item.id === 'team')) {
                    return false;
                  }
                  return true;
                }).map((item) => {
                  const itemCategory = item.route.includes('category=')
                    ? item.route.split('category=')[1]
                    : null;
                  const isActive = itemCategory
                    ? pathname.includes('/products') && routeParams.category === itemCategory
                    : pathname.includes(item.match);
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[sidebarStyles.item, isActive && { backgroundColor: colors.primarySoft }]}
                      onPress={() => {
                        setMenuOpen(false);
                        router.push(item.route as any);
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name={item.icon} size={20} color={isActive ? colors.primary : (colors.textMid || colors.textLight)} />
                      <Text style={[sidebarStyles.itemLabel, { color: isActive ? colors.primary : colors.text }]}>
                        {item.label}
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color={colors.textLight} />
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

// Pages listed in the profile pop-up (PartnerTopBar menuItems) are left out here on purpose, and so are
// recharge and travel, which open from the dashboard tiles
const SIDEBAR_ITEMS: { id: string; label: string; icon: keyof typeof Ionicons.glyphMap; route: string; match: string }[] = [
  { id: 'panel', label: 'Dashboard', icon: 'home', route: '/(app)/partner-dashboard', match: '/partner-dashboard' },
  { id: 'credit-cards', label: 'Credit Cards', icon: 'card', route: '/(app)/products?category=credit_card', match: '/products' },
  { id: 'loan-on-card', label: 'Loan on Credit Card', icon: 'cash', route: '/(app)/products?category=loan_on_credit_card', match: '/products' },
  { id: 'smart-emi', label: 'Smart EMI', icon: 'phone-portrait', route: '/(app)/products?category=smart_emi', match: '/products' },
  { id: 'loans', label: 'Loans', icon: 'business', route: '/(app)/products?category=loans', match: '/products' },
  { id: 'insurance', label: 'Insurance', icon: 'shield', route: '/(app)/products?category=insurance', match: '/products' },
  { id: 'applications', label: 'Applications', icon: 'document-text', route: '/(app)/partner-applications', match: '/partner-applications' },
  { id: 'team', label: 'My Team', icon: 'people', route: '/(app)/team', match: '/team' },
  { id: 'reports', label: 'Reports', icon: 'stats-chart', route: '/(app)/partner-reports', match: '/partner-reports' },
];

const sidebarStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  drawer: {
    width: '78%',
    maxWidth: 320,
    height: '100%',
    borderRightWidth: 1,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  drawerLogo: { width: 34, height: 34 },
  drawerTitle: { flex: 1, fontSize: 17, fontWeight: '800' },
  closeBtn: { padding: 4 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 13,
  },
  itemLabel: { flex: 1, fontSize: 14.5, fontWeight: '600' },
});
