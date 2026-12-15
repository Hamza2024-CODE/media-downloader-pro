import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { handleLocalApiRequest } from './localEngine';

const DEFAULT_NATIVE_SERVER = 'http://10.0.2.2:8088';

export type AppMode = 'local' | 'server';

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // ignore
  }
  return window.location.protocol === 'capacitor:';
}

export function getAppMode(): AppMode {
  if (typeof window === 'undefined') return 'server';
  if (isNativeCapacitor()) return 'local';
  const saved = localStorage.getItem('mdp_app_mode');
  if (saved === 'local' || saved === 'server') return saved;
  return 'server';
}

export function setAppMode(mode: AppMode): void {
  localStorage.setItem('mdp_app_mode', mode);
}

export function isLocalMode(): boolean {
  return getAppMode() === 'local';
}

export function getServerBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const saved = localStorage.getItem('mdp_server_url')?.trim() || '';
  if (saved) return saved.replace(/\/+$/, '');
  return isNativeCapacitor() ? DEFAULT_NATIVE_SERVER : '';
}

export function setServerBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (cleaned) {
    localStorage.setItem('mdp_server_url', cleaned);
  } else {
    localStorage.removeItem('mdp_server_url');
  }
}

export function resolveServerUrl(path: string): string {
  if (!path) return path;
  if (/^(https?|capacitor|file|_capacitor_):/i.test(path)) return path;
  const base = getServerBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export const api = axios.create({
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (isLocalMode()) {
    config.adapter = async (cfg) => handleLocalApiRequest(cfg);
    return config;
  }

  const base = getServerBaseUrl();
  config.baseURL = `${base}/api/v1`;
  const token = localStorage.getItem('mdp_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (!isLocalMode() && error.response?.status === 401) {
      localStorage.removeItem('mdp_token');
    }
    return Promise.reject(error);
  },
);
