// GharKaPaisa panel themes — mirrors the website per-panel themes
// (frontend/src/contexts/ThemeContext.jsx + App.css + layouts), adapted per panel:
//   main       → website canonical emerald (Home / Login / Register / public)
//   employee   → deeper green   (website EmployeeLayout: #008A60 → #065F46)
//   partner    → brand blue     (website PartnerLayout BRAND #0D5CAB)
//   superadmin → royal/navy blue (website Admin/SuperAdmin #3B82F6 → #1D4ED8)
//   admin      → orange          (Admin / HR / Operator panels)
// Every panel is fully defined for BOTH light and dark mode.
// Semantic colours (success/warning/error) stay identical across all panels.

export const BRAND = {
  // Main website brand (emerald). Legacy keys kept for backward compatibility.
  primary: '#008A60',
  primaryBlue: '#166397', // website BRAND blue (ThemeContext.jsx)
  brandGreen: '#8DC22F', // parrot green accent
  deepBlue: '#0F4F7A',
  deepGreen: '#063F38', // website sidebar green
};

export type PanelId = 'main' | 'employee' | 'partner' | 'superadmin' | 'admin';

export const PANEL_LABELS: Record<PanelId, string> = {
  main: 'Main',
  employee: 'Employee',
  partner: 'Partner',
  superadmin: 'Super Admin',
  admin: 'Admin / HR / Operator',
};

export interface ThemeColors {
  // Brand
  primary: string;
  primaryDark: string;
  primaryLight: string;
  primarySoft: string;
  accent: string;
  accentDark: string;
  accentLight: string;
  gold: string;
  goldSoft: string;
  purple: string;
  purpleLight: string;
  blue: string;
  blueLight: string;
  teal: string;
  tealDim: string;
  navy: string;
  navyMid: string;
  tealGlow: string;

  // Surfaces
  bg: string;
  bgSecondary: string;
  bgTertiary: string;
  card: string;
  cardElevated: string;
  inputBg: string;
  inputBorder: string;

  // Text
  text: string;
  textMid: string;
  textLight: string;

  // Borders
  border: string;
  borderLight: string;
  borderAccent: string;

  // Semantic
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  error: string;
  errorSoft: string;
  danger: string;
  info: string;
  infoSoft: string;

  // Sidebar / Header
  sidebar: string;
  sidebarGradient: string;

  // Gradients
  gradientPrimary: string[];
  gradientHero: string[];
  gradientGold: string[];
  gradientSuccess: string[];
  gradientCard: string[];
}

// ── Main panel (website canonical) — LIGHT ────────────────────────────────
export const lightColors: ThemeColors = {
  primary: '#008A60',
  primaryDark: '#007F5B',
  primaryLight: '#009B70',
  primarySoft: '#DDF8EA',
  accent: '#8DC22F',
  accentDark: '#7BC32E',
  accentLight: '#EFF7DB',
  gold: '#F59E0B',
  goldSoft: '#FFF1DF',
  purple: '#8B5CF6',
  purpleLight: '#F1EBFF',
  blue: '#3B82F6',
  blueLight: '#EAF2FF',
  teal: '#008A60',
  tealDim: '#007F5B',
  navy: '#063F38',
  navyMid: '#087F6B',
  tealGlow: 'rgba(0, 138, 96, 0.15)',

  bg: '#F5F8F7',
  bgSecondary: '#E8F7EF',
  bgTertiary: '#FFFFFF',
  card: '#FFFFFF',
  cardElevated: '#FFFFFF',
  inputBg: '#FFFFFF',
  inputBorder: '#CBD5E1',

  text: '#101828',
  textMid: '#475569',
  textLight: '#64748B',

  border: '#E3EBE8',
  borderLight: '#F1F5F9',
  borderAccent: '#008A60',

  success: '#008A60',
  successSoft: '#DDF8EA',
  warning: '#F59E0B',
  warningSoft: '#FFF1DF',
  error: '#F04444',
  errorSoft: '#FEE2E2',
  danger: '#EF4444',
  info: '#3B82F6',
  infoSoft: '#EAF2FF',

  sidebar: '#063F38',
  sidebarGradient: '#07594C',

  gradientPrimary: ['#008A60', '#007F5B'],
  gradientHero: ['#007F5B', '#063F38'],
  gradientGold: ['#F59E0B', '#F97316'],
  gradientSuccess: ['#8DC22F', '#7BC32E'],
  gradientCard: ['#FFFFFF', '#F5F8F7'],
};

// ── Main panel (website canonical) — DARK ─────────────────────────────────
export const darkColors: ThemeColors = {
  primary: '#00D4AA',
  primaryDark: '#00B898',
  primaryLight: '#00E6C2',
  primarySoft: 'rgba(0, 212, 170, 0.15)',
  accent: '#00D4AA',
  accentDark: '#00B898',
  accentLight: 'rgba(0, 212, 170, 0.15)',
  gold: '#FBBF24',
  goldSoft: 'rgba(251, 191, 36, 0.15)',
  purple: '#A78BFA',
  purpleLight: '#1E1B4B',
  blue: '#60A5FA',
  blueLight: '#1E3A8A',
  teal: '#00D4AA',
  tealDim: '#00B898',
  navy: '#063F38',
  navyMid: '#087F6B',
  tealGlow: 'rgba(0, 212, 170, 0.15)',

  bg: '#0A0F0D',
  bgSecondary: '#0D1411',
  bgTertiary: '#0F1A17',
  card: '#0F1A17',
  cardElevated: '#15211C',
  inputBg: '#0F1A17',
  inputBorder: '#334155',

  text: '#F1F5F9',
  textMid: '#CBD5E1',
  textLight: '#94A3B8',

  border: '#1E293B',
  borderLight: '#334155',
  borderAccent: '#00D4AA',

  success: '#00D4AA',
  successSoft: '#0D3D35',
  warning: '#FBBF24',
  warningSoft: 'rgba(245, 158, 11, 0.15)',
  error: '#F87171',
  errorSoft: 'rgba(248, 113, 113, 0.15)',
  danger: '#EF4444',
  info: '#60A5FA',
  infoSoft: 'rgba(96, 165, 250, 0.15)',

  sidebar: '#063F38',
  sidebarGradient: '#07594C',

  gradientPrimary: ['#00B898', '#00D4AA'],
  gradientHero: ['#0A0F0D', '#0D1411'],
  gradientGold: ['#FBBF24', '#F97316'],
  gradientSuccess: ['#00B898', '#00D4AA'],
  gradientCard: ['#0F1A17', '#0A0F0D'],
};

// ── Panel overrides ────────────────────────────────────────────────────────
// Only brand-bearing fields change per panel; surfaces/text/semantic inherit
// from the mode base so every panel stays readable in light AND dark.
const withPanel = (
  base: ThemeColors,
  overrides: Partial<ThemeColors>,
  isDarkMode: boolean,
): ThemeColors => {
  const merged: ThemeColors = { ...base, ...overrides };
  if (!overrides.gradientPrimary) merged.gradientPrimary = [merged.primary, merged.primaryDark];
  if (!overrides.gradientHero) {
    merged.gradientHero = isDarkMode ? [merged.bg, merged.bgSecondary] : [merged.primaryDark, merged.sidebar];
  }
  if (!overrides.borderAccent) merged.borderAccent = merged.primary;
  return merged;
};

const employeeLight = withPanel(lightColors, {
  primary: '#047857',
  primaryDark: '#065F46',
  primaryLight: '#059669',
  primarySoft: '#E5F5EF',
  teal: '#047857',
  tealDim: '#065F46',
  navy: '#064E3B',
  navyMid: '#047857',
  tealGlow: 'rgba(4, 120, 87, 0.15)',
  bg: '#F3F8F5',
  bgSecondary: '#E6F2EC',
  sidebar: '#064E3B',
  sidebarGradient: '#065F46',
}, false);

const employeeDark = withPanel(darkColors, {
  primary: '#34D399',
  primaryDark: '#10B981',
  primaryLight: '#6EE7B7',
  primarySoft: 'rgba(52, 211, 153, 0.16)',
  teal: '#34D399',
  tealDim: '#10B981',
  navy: '#064E3B',
  navyMid: '#047857',
  tealGlow: 'rgba(52, 211, 153, 0.16)',
  bg: '#0A100E',
  bgSecondary: '#0D1713',
  bgTertiary: '#0F1D18',
  card: '#0F1D18',
  inputBg: '#0F1D18',
  sidebar: '#064E3B',
  sidebarGradient: '#065F46',
}, true);

const partnerLight = withPanel(lightColors, {
  primary: '#0D5CAB',
  primaryDark: '#083E7A',
  primaryLight: '#2B7CD3',
  primarySoft: '#E8F1FA',
  blue: '#0D5CAB',
  blueLight: '#E8F1FA',
  teal: '#0D5CAB',
  tealDim: '#083E7A',
  navy: '#083E7A',
  navyMid: '#0D5CAB',
  tealGlow: 'rgba(13, 92, 171, 0.15)',
  bg: '#F2F7FC',
  bgSecondary: '#EAF2FA',
  sidebar: '#0D5CAB',
  sidebarGradient: '#083E7A',
}, false);

const partnerDark = withPanel(darkColors, {
  primary: '#4FA3E8',
  primaryDark: '#2B7CD3',
  primaryLight: '#7DBCF2',
  primarySoft: 'rgba(79, 163, 232, 0.18)',
  blue: '#4FA3E8',
  blueLight: 'rgba(79, 163, 232, 0.18)',
  teal: '#4FA3E8',
  tealDim: '#2B7CD3',
  navy: '#083E7A',
  navyMid: '#0D5CAB',
  tealGlow: 'rgba(79, 163, 232, 0.18)',
  bg: '#0B1220',
  bgSecondary: '#0F1B2E',
  bgTertiary: '#12233A',
  card: '#12233A',
  cardElevated: '#172C47',
  inputBg: '#12233A',
  sidebar: '#0B2E55',
  sidebarGradient: '#083E7A',
}, true);

const superadminLight = withPanel(lightColors, {
  primary: '#1D4ED8',
  primaryDark: '#1E3A8A',
  primaryLight: '#3B82F6',
  primarySoft: '#EAF0FE',
  blue: '#1D4ED8',
  blueLight: '#EAF0FE',
  teal: '#1D4ED8',
  tealDim: '#1E3A8A',
  navy: '#172554',
  navyMid: '#1D4ED8',
  tealGlow: 'rgba(29, 78, 216, 0.15)',
  bg: '#EFF4FC',
  bgSecondary: '#E6EEFA',
  sidebar: '#172554',
  sidebarGradient: '#1E3A8A',
}, false);

const superadminDark = withPanel(darkColors, {
  primary: '#60A5FA',
  primaryDark: '#3B82F6',
  primaryLight: '#93C5FD',
  primarySoft: 'rgba(59, 130, 246, 0.18)',
  blue: '#60A5FA',
  blueLight: 'rgba(59, 130, 246, 0.18)',
  teal: '#60A5FA',
  tealDim: '#3B82F6',
  navy: '#172554',
  navyMid: '#1D4ED8',
  tealGlow: 'rgba(59, 130, 246, 0.18)',
  bg: '#0B1120',
  bgSecondary: '#101A30',
  bgTertiary: '#14213D',
  card: '#14213D',
  cardElevated: '#1A2A4D',
  inputBg: '#14213D',
  sidebar: '#172554',
  sidebarGradient: '#1E3A8A',
}, true);

const adminLight = withPanel(lightColors, {
  primary: '#EA580C',
  primaryDark: '#C2410C',
  primaryLight: '#F97316',
  primarySoft: '#FFF1E7',
  accent: '#F59E0B',
  accentDark: '#D97706',
  accentLight: '#FEF3C7',
  blue: '#EA580C',
  blueLight: '#FFF1E7',
  teal: '#EA580C',
  tealDim: '#C2410C',
  navy: '#7C2D12',
  navyMid: '#EA580C',
  tealGlow: 'rgba(234, 88, 12, 0.15)',
  bg: '#FFF8F2',
  bgSecondary: '#FFEDDD',
  border: '#F0E2D8',
  sidebar: '#7C2D12',
  sidebarGradient: '#9A3412',
}, false);

const adminDark = withPanel(darkColors, {
  primary: '#FB923C',
  primaryDark: '#F97316',
  primaryLight: '#FDBA74',
  primarySoft: 'rgba(251, 146, 60, 0.18)',
  accent: '#FBBF24',
  accentDark: '#F59E0B',
  accentLight: 'rgba(251, 191, 36, 0.15)',
  blue: '#FB923C',
  blueLight: 'rgba(251, 146, 60, 0.18)',
  teal: '#FB923C',
  tealDim: '#F97316',
  navy: '#7C2D12',
  navyMid: '#EA580C',
  tealGlow: 'rgba(251, 146, 60, 0.18)',
  bg: '#140E08',
  bgSecondary: '#1C130B',
  bgTertiary: '#21160C',
  card: '#21160C',
  cardElevated: '#2A1D10',
  inputBg: '#21160C',
  inputBorder: '#4A3626',
  border: '#3A2A1A',
  borderLight: '#4A3626',
  sidebar: '#7C2D12',
  sidebarGradient: '#9A3412',
}, true);

export const PANELS: Record<PanelId, { label: string; light: ThemeColors; dark: ThemeColors }> = {
  main: { label: PANEL_LABELS.main, light: lightColors, dark: darkColors },
  employee: { label: PANEL_LABELS.employee, light: employeeLight, dark: employeeDark },
  partner: { label: PANEL_LABELS.partner, light: partnerLight, dark: partnerDark },
  superadmin: { label: PANEL_LABELS.superadmin, light: superadminLight, dark: superadminDark },
  admin: { label: PANEL_LABELS.admin, light: adminLight, dark: adminDark },
};

/** Light-mode primary colour per panel (used for hard-coded colour migration). */
export const PANEL_PRIMARY_LIGHT: Record<PanelId, string> = {
  main: '#008A60',
  employee: '#047857',
  partner: '#0D5CAB',
  superadmin: '#1D4ED8',
  admin: '#EA580C',
};

export function getPanelColors(panel: PanelId, isDark: boolean): ThemeColors {
  const p = PANELS[panel] ?? PANELS.main;
  return isDark ? p.dark : p.light;
}

/**
 * Infer the panel from a route pathname.
 * Returns undefined for shared screens (wallet, products, applications…) —
 * those fall back to the logged-in user's role panel.
 */
export function getPanelFromPath(pathname?: string | null): PanelId | undefined {
  if (!pathname) return undefined;
  const raw = pathname.replace(/^\//, '');
  if (raw.startsWith('(public)') || raw.startsWith('(auth)')) return 'main';

  const seg = raw.replace(/^\(app\)\//, '');
  const first = seg.split('/')[0] || '';

  // Signing in, registering and the support page are partner blue in this app
  if (['login', 'register', 'contact'].includes(first)) return 'partner';

  // Public / auth screens (expo-router pathname strips route groups)
  if (
    ['', 'index', 'reset-password', 'verify-email', 'home',
      'bank-cards', 'ltf-cards', 'product-detail', 'products', 'apply', 'services',
      'insurance', 'car-insurance', 'health-insurance', 'life-insurance', 'careers',
      'faq', 'guides', 'legal', 'policy', 'chatbot', 'track-application',
      'card-benefits', 'customer-upload', 'money-transfer', 'travel-booking'].includes(first) &&
    !seg.startsWith('partner') && !seg.startsWith('employee')
  ) {
    // `products`/`bank-cards` also exist in-app; role fallback handles those
    // when logged in, but pre-login they are main-panel screens.
    if (first === 'products' || first === 'bank-cards') return undefined;
    return 'main';
  }

  if (seg.startsWith('super-admin')) return 'superadmin';
  if (
    seg.startsWith('work/') ||
    first === 'op-queue' ||
    first.startsWith('admin-') ||
    first.startsWith('hr-') ||
    first === 'bulk-sms-dashboard' ||
    first === 'commission-rules'
  ) {
    return 'admin';
  }
  if (first.startsWith('employee-') || seg.startsWith('attendance')) return 'employee';
  if (first.startsWith('partner-') || first.startsWith('team') || first === 'share-tracking') {
    return 'partner';
  }
  return undefined;
}

/**
 * Infer the panel from the logged-in user's role + designation.
 * Operator/HR designations always map to the admin (orange) panel, even on
 * shared screens (wallet, details…) and even when the account role is
 * EMPLOYEE — matching the website AdminLayout designation grouping.
 */
export function getPanelFromRole(role?: string | null, designation?: string | null): PanelId {
  const r = (role || '').toUpperCase().trim();
  if (r === 'SUPER_ADMIN') return 'superadmin';
  if (r === 'HR') return 'admin';

  const d = (designation || '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  if (d) {
    if (/^(HR|SR\.?\s*HR|SENIOR\s*HR)\b/.test(d) && !/OPERATOR/.test(d)) return 'admin';
    if (
      /OPERATIONAL\s*HEAD|OPERATIONS\s*HEAD|BACKEND|ADMINISTRATIVE|OPERATOR|CURABLE|CHECKER|TELECALLER|SALES\s*EXECUTIVE|CARD\s*ACTIVATION|FINAL\s*STATUS|QUERABLE|QUERYABLE|KYC/i.test(d)
    ) {
      return 'admin';
    }
  }

  switch (r) {
    case 'ADMIN':
      return 'admin';
    case 'EMPLOYEE':
      return 'employee';
    case 'PARTNER':
    case 'TEAM_MEMBER':
      return 'partner';
    default:
      return 'main';
  }
}

// Default static colors export for backward compatibility (= main light)
export const colors = lightColors;
