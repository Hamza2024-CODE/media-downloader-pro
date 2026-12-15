import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppMode, api, isLocalMode, setAppMode } from '../lib/api';
import { User } from '../types/api';
import { useApp } from './AppContext';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, passwordConfirmation: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  switchMode: (mode: AppMode) => Promise<void>;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLanguage, setTheme } = useApp();

  const applyUserPrefs = useCallback(
    (u: User | null) => {
      if (u?.settings && !u.is_guest && u.email !== 'device@mediadownloader.local') {
        if (u.settings.language && !localStorage.getItem('mdp_lang')) setLanguage(u.settings.language);
        if (u.settings.theme && !localStorage.getItem('mdp_theme')) setTheme(u.settings.theme);
      }
    },
    [setLanguage, setTheme],
  );

  const issueGuestSession = useCallback(async () => {
    const { data } = await api.post<{ token: string; user: User }>('/auth/guest');
    localStorage.setItem('mdp_token', data.token);
    setUser(data.user);
    applyUserPrefs(data.user);
  }, [applyUserPrefs]);

  const refreshUser = useCallback(async () => {
    const localMode = isLocalMode();
    const token = localStorage.getItem('mdp_token');
    if (!localMode && !token) {
      try {
        await issueGuestSession();
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      const { data } = await api.get<{ user: User }>('/auth/me');
      setUser(data.user);
      applyUserPrefs(data.user);
    } catch {
      if (!localMode) {
        localStorage.removeItem('mdp_token');
        try {
          await issueGuestSession();
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, [applyUserPrefs, issueGuestSession]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      const { data } = await api.post<{ token: string; user: User }>('/auth/login', {
        email,
        password,
      });
      localStorage.setItem('mdp_token', data.token);
      setUser(data.user);
      applyUserPrefs(data.user);
    },
    [applyUserPrefs],
  );

  const register = useCallback(
    async (name: string, email: string, password: string, passwordConfirmation: string) => {
      const { data } = await api.post<{ token: string; user: User }>('/auth/register', {
        name,
        email,
        password,
        password_confirmation: passwordConfirmation,
      });
      localStorage.setItem('mdp_token', data.token);
      setUser(data.user);
      applyUserPrefs(data.user);
    },
    [applyUserPrefs],
  );

  const logout = useCallback(async () => {
    const localMode = isLocalMode();
    try {
      await api.post('/auth/logout');
    } catch {
      // Ignore network errors on logout
    } finally {
      if (localMode) {
        setAppMode('server');
      } else {
        localStorage.removeItem('mdp_token');
      }
      await refreshUser();
    }
  }, [refreshUser]);

  const switchMode = useCallback(
    async (mode: AppMode) => {
      setAppMode(mode);
      setLoading(true);
      await refreshUser();
    },
    [refreshUser],
  );

  const isAdmin = Boolean(user?.roles?.includes('admin'));

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser, switchMode, isAdmin }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
