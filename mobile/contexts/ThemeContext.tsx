import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { useColorScheme } from 'react-native';
import { usePathname } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ThemeColors,
  BRAND,
  lightColors,
  PanelId,
  getPanelColors,
  getPanelFromPath,
  getPanelFromRole,
} from '../theme/colors';
import { useAuth } from './AuthContext';

const THEME_STORAGE_KEY = '@gkp_theme';

type ThemeMode = 'light' | 'dark';

interface ThemeContextValue {
  isDark: boolean;
  theme: ThemeMode;
  /** Panel flavour currently in effect (main / employee / partner / superadmin / admin). */
  panel: PanelId;
  colors: ThemeColors;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  brand: typeof BRAND;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Panel resolution:
 *  1. Explicit panel routes win (super-admin/* → blue, employee-* → green,
 *     partner-* → partner blue, admin/hr/work → orange, public/auth → main).
 *  2. Shared screens (wallet, products, applications…) use the logged-in
 *     user's role panel.
 *  3. Logged-out / unknown → main (website emerald).
 * Light/dark mode is orthogonal and persisted; every panel defines both.
 * NOTE: must be rendered inside <AuthProvider> (uses useAuth for role).
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const pathname = usePathname();
  const { userRole, userDesignation } = useAuth();
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [isLoaded, setIsLoaded] = useState(false);

  // Load saved theme preference on mount
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        if (!isMounted) return;
        if (saved === 'dark' || saved === 'light') {
          setThemeState(saved);
        } else if (systemScheme === 'dark') {
          setThemeState('dark');
        } else {
          setThemeState('light');
        }
      } catch (e) {
        // Fallback gracefully
        if (systemScheme === 'dark') setThemeState('dark');
      } finally {
        if (isMounted) setIsLoaded(true);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [systemScheme]);

  const setTheme = useCallback(async (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    try {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, newTheme);
    } catch (e) {
      console.warn('[ThemeContext] Failed to persist theme:', e);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
  }, [theme, setTheme]);

  const isDark = theme === 'dark';

  const panel = useMemo<PanelId>(
    () => getPanelFromPath(pathname) ?? getPanelFromRole(userRole, userDesignation),
    [pathname, userRole, userDesignation],
  );

  const colors = useMemo(() => getPanelColors(panel, isDark), [panel, isDark]);

  const value = useMemo(
    () => ({
      isDark,
      theme,
      panel,
      colors,
      toggleTheme,
      setTheme,
      brand: BRAND,
    }),
    [isDark, theme, panel, colors, toggleTheme, setTheme]
  );

  // Avoid rendering children with the wrong panel flash before the saved
  // light/dark preference is restored (panel itself is synchronous).
  void isLoaded;

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    // Provide safe fallback if accessed outside Provider
    return {
      isDark: false,
      theme: 'light',
      panel: 'main',
      colors: lightColors,
      toggleTheme: () => {},
      setTheme: () => {},
      brand: BRAND,
    };
  }
  return context;
};

export default ThemeContext;
