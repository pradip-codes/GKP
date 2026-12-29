import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, Image, BackHandler, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { spacing } from '../theme/spacing';
import { Icon } from './Icon';
import { SidebarLogout } from './SidebarLogout';
import { isPureEmployeeRole } from '../utils/subAdminUtils';

export interface PanelNavItem { label: string; k?: string; icon: string; route: string }
export interface PanelNavSection { title: string; titleKey?: string; items: PanelNavItem[] }

interface PanelTopBarProps {
  brand: string;
  subtitle: string;
  onMenuPress: () => void;
  messengerUnread?: number;
  notificationUnread?: number;
}

/**
 * Generic panel top navbar — mirrors the website AdminLayout mobile header:
 * logo + brand left, Messenger + Notifications + theme + hamburger right.
 */
export function PanelTopBar({ brand, subtitle, onMenuPress, messengerUnread = 0, notificationUnread = 0 }: PanelTopBarProps) {
  const router = useRouter();
  const { colors: themeColors, isDark, toggleTheme } = useTheme();

  return (
    <View style={[styles.navbar, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
      <View style={styles.navbarLeft}>
        <Image source={require('../assets/images/logo.webp')} style={styles.navbarLogo} resizeMode="contain" />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[styles.navbarBrand, { color: themeColors.text }]}>{brand}</Text>
          <Text numberOfLines={1} style={[styles.navbarSub, { color: themeColors.textLight }]}>{subtitle}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: themeColors.bgSecondary }]}
          onPress={() => router.push('/(app)/messenger' as any)}
          activeOpacity={0.8}
        >
          <Icon name="chatbubbles" size={18} color={themeColors.primary} />
          {messengerUnread > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{messengerUnread > 99 ? '99+' : messengerUnread}</Text>
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: themeColors.bgSecondary }]}
          onPress={() => router.push('/(app)/notifications' as any)}
          activeOpacity={0.8}
        >
          <Icon name="notifications" size={18} color={themeColors.primary} />
          {notificationUnread > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{notificationUnread > 99 ? '99+' : notificationUnread}</Text>
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: themeColors.bgSecondary }]}
          onPress={toggleTheme}
          activeOpacity={0.8}
        >
          <Icon name={isDark ? 'sunny' : 'moon'} size={18} color={themeColors.primary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onMenuPress} style={styles.iconBtn} activeOpacity={0.7}>
          <Icon name="menu" size={20} color={themeColors.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

interface PanelNavDrawerProps {
  visible: boolean;
  onClose: () => void;
  sections: PanelNavSection[];
  brand: string;
  subtitle: string;
}

/** Full-screen navigation drawer mirroring a website panel sidebar. */
export function PanelNavDrawer({ visible, onClose, sections, brand, subtitle }: PanelNavDrawerProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors: themeColors } = useTheme();
  const [activeSection, setActiveSection] = React.useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const backAction = () => {
      onClose();
      return true;
    };
    const handler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => handler.remove();
  }, [visible, onClose]);

  const navigate = (route: string) => {
    onClose();
    router.push(route as any);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.drawerOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.drawer, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
          <View style={[styles.drawerHeader, { borderBottomColor: themeColors.border }]}>
            <Image source={require('../assets/images/logo.webp')} style={styles.drawerLogo} resizeMode="contain" />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={[styles.drawerTitle, { color: themeColors.text }]}>{brand.toUpperCase()}</Text>
              <Text numberOfLines={1} style={[styles.drawerSub, { color: themeColors.primary }]}>{subtitle}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Icon name="x" size={20} color={themeColors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
            {sections.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catScroll}>
                <TouchableOpacity
                  style={[styles.catChip, { backgroundColor: themeColors.primary + '14', borderColor: themeColors.primary }]}
                  onPress={() => setActiveSection(null)}
                >
                  <Text style={[styles.catChipText, { color: themeColors.primary }]}>{t('common.all')}</Text>
                </TouchableOpacity>
                {sections.map((s) => (
                  <TouchableOpacity
                    key={s.title}
                    style={[
                      styles.catChip,
                      {
                        backgroundColor: activeSection === s.title ? themeColors.primary + '14' : themeColors.bgSecondary,
                        borderColor: activeSection === s.title ? themeColors.primary : themeColors.border,
                      },
                    ]}
                    onPress={() => setActiveSection(activeSection === s.title ? null : s.title)}
                  >
                    <Text style={[styles.catChipText, { color: activeSection === s.title ? themeColors.primary : themeColors.textMid }]}>
                      {s.titleKey ? t(s.titleKey) : s.title}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {sections.filter((s) => !activeSection || s.title === activeSection).map((section) => (
              <View key={section.title} style={styles.navSection}>
                <Text style={[styles.navSectionTitle, { color: themeColors.textLight }]}>{section.titleKey ? t(section.titleKey) : section.title}</Text>
                {section.items.map((item) => (
                  <TouchableOpacity
                    key={item.label}
                    style={[styles.navItem, { borderBottomColor: themeColors.border }]}
                    onPress={() => navigate(item.route)}
                    activeOpacity={0.7}
                  >
                    <Icon name={item.icon} size={18} color={themeColors.textMid || themeColors.textLight} />
                    <Text style={[styles.navItemText, { color: themeColors.text }]}>{item.k ? t(item.k) : item.label}</Text>
                    <Icon name="chevron-right" size={16} color={themeColors.textLight} />
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </ScrollView>
          <SidebarLogout onClose={onClose} />
        </View>
      </View>
    </Modal>
  );
}

// ── Admin panel nav — mirrors website AdminLayout sidebar ──
export const ADMIN_NAV_SECTIONS: PanelNavSection[] = [
  {
    title: 'OPERATIONS', titleKey: 'drawer.secOperations',
    items: [
      { label: 'Dashboard', k: 'drawer.dashboard', icon: 'grid', route: '/(app)/admin-dashboard' },
      { label: 'Applications', k: 'drawer.applications', icon: 'document-text', route: '/(app)/op-queue' },
      { label: 'Bank-wise Card Apps', k: 'drawer.bankCardApps', icon: 'business', route: '/(app)/admin-bank-applications' },
      { label: 'Loans', k: 'drawer.loans', icon: 'cash', route: '/(app)/admin-loans' },
      { label: 'Insurance', k: 'drawer.insurance', icon: 'shield', route: '/(app)/admin-insurance' },
      { label: 'Customers / Leads', k: 'drawer.customersLeads', icon: 'people', route: '/(app)/leads' },
      { label: 'Attendance', k: 'drawer.attendance', icon: 'calendar', route: '/(app)/attendance' },
      { label: 'Messenger', k: 'drawer.messenger', icon: 'chatbubbles', route: '/(app)/messenger' },
    ],
  },
  {
    title: 'MANAGEMENT', titleKey: 'drawer.secManagement',
    items: [
      { label: 'Partners', k: 'drawer.partners', icon: 'handshake', route: '/(app)/admin-partners' },
      { label: 'Wallet & Payouts', k: 'drawer.walletPayouts', icon: 'wallet', route: '/(app)/admin-withdrawals' },
      { label: 'Products', k: 'drawer.products', icon: 'grid', route: '/(app)/product-management' },
      { label: 'Product Links', k: 'drawer.productLinks', icon: 'link', route: '/(app)/product-links' },
      { label: 'Designation Rules', k: 'drawer.designationRules', icon: 'shield', route: '/(app)/admin-designation-rules' },
      { label: 'Banners', k: 'drawer.banners', icon: 'image', route: '/(app)/admin-banners' },
      { label: 'Website Sections', k: 'drawer.websiteSections', icon: 'layers', route: '/(app)/admin-sections' },
      { label: 'Services', k: 'drawer.services', icon: 'construct', route: '/(app)/admin-services' },
    ],
  },
  {
    title: 'SYSTEM', titleKey: 'drawer.secSystem',
    items: [
      { label: 'Reports', k: 'drawer.reports', icon: 'stats-chart', route: '/(app)/reports' },
      { label: 'Support', k: 'drawer.support', icon: 'help-buoy', route: '/(app)/support' },
      { label: 'Settings', k: 'drawer.settings', icon: 'settings', route: '/(app)/settings' },
      { label: 'Profile', k: 'drawer.profile', icon: 'person-circle', route: '/(app)/profile' },
    ],
  },
];

// ── Operator designation nav — mirrors website AdminLayout for queue roles ──
// KYC / QD / Remark / PAN Checker / Final Status / Querable / Curable / Sales Exec /
// Telecaller / Administrative Operator: the website collapses their sidebar to
// Applications (their queue) + Messenger + a few system links.
export const OPERATOR_NAV_SECTIONS: PanelNavSection[] = [
  {
    title: 'MY QUEUE', titleKey: 'drawer.secMyQueue',
    items: [
      { label: 'Applications', k: 'drawer.applicationsQueue', icon: 'document-text', route: '/(app)/op-queue' },
      { label: 'Attendance', k: 'drawer.attendance', icon: 'calendar', route: '/(app)/attendance' },
      { label: 'Messenger', k: 'drawer.messenger', icon: 'chatbubbles', route: '/(app)/messenger' },
    ],
  },
  {
    title: 'SYSTEM', titleKey: 'drawer.secSystem',
    items: [
      { label: 'Support', k: 'drawer.support', icon: 'help-buoy', route: '/(app)/support' },
      { label: 'Settings', k: 'drawer.settings', icon: 'settings', route: '/(app)/settings' },
      { label: 'Profile', k: 'drawer.profile', icon: 'person-circle', route: '/(app)/profile' },
    ],
  },
];

/**
 * Operator drawer filtered by designation (matches the route guards in (app)/_layout):
 * Sales Executive also gets Dashboard/Leads/Products; Backend (Administrative
 * Operator) also gets Dashboard/Bank-wise Apps/Loans/Insurance/Leads.
 * Pure queue designations (KYC/PAN/QD/Remark/Final/Querable/Curable/Card Activation)
 * keep the reduced queue-only drawer.
 */
export function getOperatorNavSections(designation?: string | null): PanelNavSection[] {
  const d = String(designation || '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  const isSalesExec = /ADMINISTRATIVE\s*SALES\s*EXECUTIVE|SALES\s*EXECUTIVE/.test(d);
  const isBackend = /BACKEND|ADMINISTRATIVE\s*OPERATOR/.test(d);
  if (!isSalesExec && !isBackend) return OPERATOR_NAV_SECTIONS;

  const extra: PanelNavItem[] = [
    { label: 'Dashboard', k: 'drawer.dashboard', icon: 'grid', route: '/(app)/admin-dashboard' },
  ];
  if (isSalesExec) {
    extra.push(
      { label: 'Customers / Leads', k: 'drawer.customersLeads', icon: 'people', route: '/(app)/leads' },
      { label: 'Products', k: 'drawer.products', icon: 'grid', route: '/(app)/products' },
    );
  }
  if (isBackend) {
    extra.push(
      { label: 'Bank-wise Card Apps', k: 'drawer.bankCardApps', icon: 'business', route: '/(app)/admin-bank-applications' },
      { label: 'Applications', k: 'drawer.applications', icon: 'document-text', route: '/(app)/op-queue' },
      { label: 'Loans', k: 'drawer.loans', icon: 'cash', route: '/(app)/admin-loans' },
      { label: 'Insurance', k: 'drawer.insurance', icon: 'shield', route: '/(app)/admin-insurance' },
      { label: 'Customers / Leads', k: 'drawer.customersLeads', icon: 'people', route: '/(app)/leads' },
    );
  }

  if (/ADMINISTRATIVE\s*OPERATOR/.test(d)) {
    extra.push({ label: 'Upload Audit Log', k: 'drawer.uploadAuditLog', icon: 'cloud-upload', route: '/(app)/bulk-upload-audit' });
  }

  return OPERATOR_NAV_SECTIONS.map((sec, i) =>
    i === 0
      ? { ...sec, items: [sec.items[0], ...extra.filter((e) => !sec.items.some((it) => it.route === e.route))] }
      : sec,
  );
}

// Designations that get the reduced operator drawer instead of the full admin nav.
// Mirrors the website AdminLayout role checks (operators lose Dashboard, Credit
// Cards, Loans, Insurance, Customers, Banks, Products, Wallet, Commissions).
const OPERATOR_DESIGNATION_RE = /OPERATOR|CURABLE|CHECKER|TELECALLER|SALES\s*EXECUTIVE|EXECUTIVE|CARD\s*ACTIVATION|FINAL\s*STATUS|QUERABLE|QUERYABLE|KYC/i;
const FULL_NAV_DESIGNATION_RE = /HEAD|MANAGER|LEADER|DIRECTOR/i;

export function isOperatorDesignation(designation?: string | null, role?: string | null): boolean {
  const r = String(role || '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  if (r === 'HR' || r === 'SUPER ADMIN' || r === 'PARTNER' || r === 'TEAM MEMBER') return false;
  const d = String(designation || '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  // Explicit standalone operator roles (e.g. KYC_OPERATOR, PAN_CHECKER)
  if (r && r !== 'ADMIN' && r !== 'EMPLOYEE' && OPERATOR_DESIGNATION_RE.test(r)) return true;
  if (!d) return false;
  if (FULL_NAV_DESIGNATION_RE.test(d)) return false;
  // Sales Executive, Telecaller and similar are ordinary employees, not operators
  if (r === 'EMPLOYEE' && isPureEmployeeRole({ role: r, designation: d })) return false;
  return OPERATOR_DESIGNATION_RE.test(d);
}

/** Filters ADMIN_NAV_SECTIONS by Operational Head / Backend designations (matches Web AdminLayout). */
export function getAdminNavSections(designation?: string | null): PanelNavSection[] {
  const d = String(designation || '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  const isOpHead = /OPERATIONAL\s*HEAD|OPERATIONS\s*HEAD/.test(d);
  const isBackend = /BACKEND|ADMINISTRATIVE\s*OPERATOR/.test(d);

  if (!isOpHead && !isBackend) return ADMIN_NAV_SECTIONS;

  const backendAllowed = new Set([
    '/(app)/admin-dashboard',
    '/(app)/op-queue',
    '/(app)/admin-bank-applications',
    '/(app)/admin-loans',
    '/(app)/admin-insurance',
    '/(app)/leads',
    '/(app)/attendance',
    '/(app)/messenger',
    '/(app)/support',
    '/(app)/settings',
    '/(app)/profile',
  ]);
  const opHeadBlocked = new Set([
    '/(app)/admin-withdrawals',
    '/(app)/admin-designation-rules',
  ]);

  return ADMIN_NAV_SECTIONS.map((sec) => ({
    ...sec,
    items: sec.items.filter((it) => {
      if (isBackend) return backendAllowed.has(it.route);
      if (isOpHead) return !opHeadBlocked.has(it.route);
      return true;
    }),
  })).filter((sec) => sec.items.length > 0);
}

// ── HR panel nav — mirrors website HR view of AdminLayout ──
export const HR_NAV_SECTIONS: PanelNavSection[] = [
  {
    title: 'HR OPERATIONS', titleKey: 'drawer.secHrOperations',
    items: [
      { label: 'HR Dashboard & Candidates', k: 'drawer.hrDashboardCandidates', icon: 'grid', route: '/(app)/hr-dashboard' },
      { label: 'Candidates', k: 'drawer.candidates', icon: 'id-card', route: '/(app)/hr-candidates' },
      { label: 'Employee Referrals', k: 'drawer.employeeReferrals', icon: 'users', route: '/(app)/employee-referrals' },
      { label: 'Attendance History', k: 'drawer.hrAttendance', icon: 'calendar', route: '/(app)/hr-attendance' },
      { label: 'Attendance', k: 'drawer.attendance', icon: 'flash', route: '/(app)/attendance' },
      { label: 'Payroll', k: 'drawer.payroll', icon: 'cash', route: '/(app)/hr-payroll' },
      { label: 'Senior HR Reports', k: 'drawer.hrReports', icon: 'bar-chart', route: '/(app)/hr-reports' },
      { label: 'HR Help & FAQ', k: 'drawer.hrHelp', icon: 'help-circle', route: '/(app)/hr-help' },
    ],
  },
  {
    title: 'SYSTEM', titleKey: 'drawer.secSystem',
    items: [
      { label: 'Messenger', k: 'drawer.messenger', icon: 'chatbubbles', route: '/(app)/messenger' },
      { label: 'Support', k: 'drawer.support', icon: 'help-buoy', route: '/(app)/support' },
      { label: 'Settings', k: 'drawer.settings', icon: 'settings', route: '/(app)/settings' },
      { label: 'Profile', k: 'drawer.profile', icon: 'person-circle', route: '/(app)/profile' },
    ],
  },
];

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
  },
  navbarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  navbarLogo: { width: 30, height: 30 },
  navbarBrand: { fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  navbarSub: { fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 1 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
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
  drawerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    flexDirection: 'row',
  },
  drawer: {
    width: '82%',
    maxWidth: 340,
    height: '100%',
    borderRightWidth: 1,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  drawerLogo: { width: 30, height: 30 },
  drawerTitle: { fontSize: 14, fontWeight: '900', letterSpacing: 0.5 },
  drawerSub: { fontSize: 10.5, fontWeight: '700', marginTop: 1 },
  closeBtn: { padding: 4 },
  catScroll: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  catChipText: { fontSize: 11, fontWeight: '800' },
  navSection: { paddingHorizontal: 14, paddingTop: 8 },
  navSectionTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 4,
    marginTop: 10,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  navItemText: { flex: 1, fontSize: 13.5, fontWeight: '600' },
});
