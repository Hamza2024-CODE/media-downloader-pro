import { Capacitor } from '@capacitor/core';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Language, LANGUAGE_META, translations } from '../i18n/translations';
import { LocalMedia } from '../lib/localEngine';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface AccentPreset {
  id: string;
  label: string;
  hex: string | 'mono';
  swatch: string;
}

export type PaletteSlot = 'primary' | 'secondary' | 'surface';

export interface ThemePalette {
  primary: string;
  secondary: string;
  surface: string;
}

export interface TrioPreset {
  id: string;
  label: string;
  palette: ThemePalette;
}

export const DEFAULT_PALETTE: ThemePalette = {
  primary: 'mono',
  secondary: 'mono',
  surface: 'mono',
};

export const TRIO_PRESETS: TrioPreset[] = [
  { id: 'mono', label: 'Classic Mono', palette: { primary: 'mono', secondary: 'mono', surface: 'mono' } },
  { id: 'emerald', label: 'Emerald Cyan', palette: { primary: '#10b981', secondary: '#06b6d4', surface: '#06261d' } },
  { id: 'cobalt', label: 'Cobalt Indigo', palette: { primary: '#3b82f6', secondary: '#8b5cf6', surface: '#0c1836' } },
  { id: 'violet', label: 'Royal Rose', palette: { primary: '#8b5cf6', secondary: '#ec4899', surface: '#1b0d2f' } },
  { id: 'amber', label: 'Solar Ember', palette: { primary: '#f59e0b', secondary: '#f43f5e', surface: '#28130a' } },
  { id: 'glacier', label: 'Arctic Blue', palette: { primary: '#06b6d4', secondary: '#38bdf8', surface: '#082330' } },
];

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'mono', label: 'Monochrome', hex: 'mono', swatch: '#ffffff' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4', swatch: '#06b6d4' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6', swatch: '#3b82f6' },
  { id: 'violet', label: 'Violet', hex: '#8b5cf6', swatch: '#8b5cf6' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981', swatch: '#10b981' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b', swatch: '#f59e0b' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e', swatch: '#f43f5e' },
];

function isValidColorToken(val: string | undefined | null): val is string {
  return val === 'mono' || Boolean(val && /^#[0-9a-fA-F]{6}$/.test(val));
}

function hexLuminance(hexColor: string): number {
  const clean = hexColor.replace('#', '');
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function computeContrastForeground(hexColor: string): string {
  return hexLuminance(hexColor) > 0.56 ? '#09090b' : '#ffffff';
}

interface AppContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  theme: 'dark' | 'light';
  setTheme: (theme: 'dark' | 'light') => void;
  toggleTheme: () => void;
  accentColor: string;
  setAccentColor: (hexOrMono: string) => void;
  palette: ThemePalette;
  setPaletteColor: (slot: PaletteSlot, hexOrMono: string) => void;
  applyTrioPreset: (trio: ThemePalette) => void;
  resetAccentColor: () => void;
  t: (typeof translations)[Language];
  dir: 'ltr' | 'rtl';
  toasts: ToastItem[];
  pushToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('mdp_lang') as Language | null;
    return saved && saved in translations ? saved : 'en';
  });

  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('mdp_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [palette, setPaletteState] = useState<ThemePalette>(() => {
    try {
      const savedJson = localStorage.getItem('mdp_theme_palette');
      if (savedJson) {
        const parsed = JSON.parse(savedJson) as Partial<ThemePalette>;
        if (
          isValidColorToken(parsed.primary) &&
          isValidColorToken(parsed.secondary) &&
          isValidColorToken(parsed.surface)
        ) {
          return { primary: parsed.primary, secondary: parsed.secondary, surface: parsed.surface };
        }
      }
    } catch {
      // Fallback cleanly
    }
    const legacy = localStorage.getItem('mdp_accent_color');
    if (isValidColorToken(legacy)) {
      return { primary: legacy, secondary: legacy, surface: 'mono' };
    }
    return DEFAULT_PALETTE;
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const dir = LANGUAGE_META[language].dir;

  useEffect(() => {
    localStorage.setItem('mdp_lang', language);
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
  }, [language, dir]);

  useEffect(() => {
    localStorage.setItem('mdp_theme', theme);
    localStorage.setItem('mdp_theme_palette', JSON.stringify(palette));
    localStorage.setItem('mdp_accent_color', palette.primary);

    const isDark = theme === 'dark';
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');

    // Primary color tokens
    const effPrimary = palette.primary === 'mono' ? (isDark ? '#ffffff' : '#09090b') : palette.primary;
    const effPrimaryFg = computeContrastForeground(effPrimary);
    const primarySoft = palette.primary === 'mono' ? (isDark ? 'rgba(255,255,255,0.14)' : 'rgba(9,9,11,0.10)') : `${effPrimary}26`;
    const primaryBorder = palette.primary === 'mono' ? (isDark ? 'rgba(255,255,255,0.28)' : 'rgba(9,9,11,0.25)') : `${effPrimary}66`;
    const primaryGlow = palette.primary === 'mono' ? (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(113,113,122,0.22)') : `${effPrimary}42`;

    root.style.setProperty('--mdp-accent', effPrimary);
    root.style.setProperty('--mdp-accent-fg', effPrimaryFg);
    root.style.setProperty('--mdp-accent-soft', primarySoft);
    root.style.setProperty('--mdp-accent-border', primaryBorder);
    root.style.setProperty('--mdp-accent-glow', primaryGlow);

    // Secondary color tokens
    const effSecondary = palette.secondary === 'mono' ? (isDark ? '#a1a1aa' : '#52525b') : palette.secondary;
    const effSecondaryFg = computeContrastForeground(effSecondary);
    const secondarySoft = palette.secondary === 'mono' ? (isDark ? 'rgba(255,255,255,0.09)' : 'rgba(9,9,11,0.08)') : `${effSecondary}29`;
    const secondaryGlow = palette.secondary === 'mono' ? (isDark ? 'rgba(161,161,170,0.09)' : 'rgba(113,113,122,0.18)') : `${effSecondary}38`;

    root.style.setProperty('--mdp-secondary', effSecondary);
    root.style.setProperty('--mdp-secondary-fg', effSecondaryFg);
    root.style.setProperty('--mdp-secondary-soft', secondarySoft);
    root.style.setProperty('--mdp-secondary-glow', secondaryGlow);

    // Hero / Card Surface tokens
    const effSurface = palette.surface === 'mono' ? (isDark ? '#121216' : '#09090b') : palette.surface;
    const heroLight = hexLuminance(effSurface) > 0.56;
    const heroFg = heroLight ? '#09090b' : '#ffffff';
    const heroMuted = heroLight ? 'rgba(9,9,11,0.68)' : 'rgba(255,255,255,0.72)';
    const heroPill = heroLight ? 'rgba(9,9,11,0.08)' : 'rgba(255,255,255,0.10)';
    const heroBorder = heroLight ? 'rgba(9,9,11,0.16)' : 'rgba(255,255,255,0.16)';

    root.style.setProperty('--mdp-hero', effSurface);
    root.style.setProperty('--mdp-hero-fg', heroFg);
    root.style.setProperty('--mdp-hero-muted', heroMuted);
    root.style.setProperty('--mdp-hero-pill', heroPill);
    root.style.setProperty('--mdp-hero-border', heroBorder);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#050505' : '#fafafa');
    }
    if (Capacitor.isNativePlatform()) {
      void LocalMedia.setSystemBarsTheme({ dark: isDark }).catch(() => {});
    }
  }, [theme, palette]);

  const setLanguage = useCallback((lang: Language) => setLanguageState(lang), []);
  const setTheme = useCallback((next: 'dark' | 'light') => setThemeState(next), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')),
    [],
  );

  const setPaletteColor = useCallback((slot: PaletteSlot, next: string) => {
    if (isValidColorToken(next)) {
      setPaletteState((prev) => ({ ...prev, [slot]: next }));
    }
  }, []);

  const setAccentColor = useCallback((next: string) => {
    setPaletteColor('primary', next);
  }, [setPaletteColor]);

  const applyTrioPreset = useCallback((trio: ThemePalette) => {
    setPaletteState(trio);
  }, []);

  const resetAccentColor = useCallback(() => setPaletteState(DEFAULT_PALETTE), []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, message }]);
      setTimeout(() => removeToast(id), 4500);
    },
    [removeToast],
  );

  return (
    <AppContext.Provider
      value={{
        language,
        setLanguage,
        theme,
        setTheme,
        toggleTheme,
        accentColor: palette.primary,
        setAccentColor,
        palette,
        setPaletteColor,
        applyTrioPreset,
        resetAccentColor,
        t: translations[language],
        dir,
        toasts,
        pushToast,
        removeToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
