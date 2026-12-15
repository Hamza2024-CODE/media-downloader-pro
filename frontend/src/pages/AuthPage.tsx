import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { DownloadCloud, Globe, Lock, Mail, Moon, Server, Smartphone, Sun, User as UserIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { Language, LANGUAGE_META } from '../i18n/translations';
import { getServerBaseUrl, isNativeCapacitor, setServerBaseUrl } from '../lib/api';
import { ToastContainer } from '../components/ToastContainer';

export function AuthPage() {
  const { t, language, setLanguage, theme, toggleTheme, pushToast } = useApp();
  const { login, register, switchMode } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serverUrl, setServerUrl] = useState(() => getServerBaseUrl());
  const [showServerField, setShowServerField] = useState(() => isNativeCapacitor());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (showServerField) {
      setServerBaseUrl(serverUrl);
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password, confirmPassword);
      }
      navigate('/', { replace: true });
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        Object.values(err.response?.data?.errors || {})
          .flat()
          .join(' ') ||
        t.common.error;
      setError(msg);
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="glass-canvas-grid relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-zinc-200/70 via-zinc-100 to-zinc-200/80 p-4 dark:from-[#040406] dark:via-[#070709] dark:to-[#030304]">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -start-20 -top-20 h-96 w-96 rounded-full bg-zinc-400/35 blur-3xl dark:bg-white/[0.08]" />
        <div className="absolute -end-24 bottom-10 h-96 w-96 rounded-full bg-zinc-500/20 blur-3xl dark:bg-zinc-400/[0.09]" />
      </div>
      <div className="absolute end-5 top-5 z-10 flex items-center gap-2">
        <div className="glass-pill flex items-center gap-1.5 px-3 py-1.5">
          <Globe className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-300" />
          <select
            aria-label="Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="bg-transparent text-xs font-medium focus:outline-none"
          >
            {(Object.keys(LANGUAGE_META) as Language[]).map((code) => (
              <option key={code} value={code} className="bg-white text-zinc-900 dark:bg-[#0d0d0d] dark:text-zinc-100">
                {LANGUAGE_META[code].label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className="glass-pill p-2"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-white" /> : <Moon className="h-4 w-4 text-zinc-900" />}
        </button>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card relative z-10 w-full max-w-md p-8"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-950 text-white shadow-sm dark:bg-white dark:text-zinc-950">
            <DownloadCloud className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold">{mode === 'login' ? t.auth.loginTitle : t.auth.registerTitle}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'login' ? t.auth.loginSubtitle : t.auth.registerSubtitle}
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-500 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">{t.auth.name}</label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="glass-input w-full ps-10"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">{t.auth.email}</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="glass-input w-full ps-10"
                placeholder="you@example.com"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">{t.auth.password}</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="glass-input w-full ps-10"
              />
            </div>
          </div>

          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                {t.auth.confirmPassword}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="glass-input w-full ps-10"
                />
              </div>
            </div>
          )}

          {showServerField && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                {t.auth.serverUrl}
              </label>
              <div className="relative">
                <Server className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="http://192.168.1.50:8088"
                  className="glass-input w-full ps-10"
                />
              </div>
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
            {submitting ? t.common.loading : mode === 'login' ? t.auth.signIn : t.auth.signUp}
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void switchMode('local')}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-zinc-100 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 dark:border-white/25 dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
          >
            <Smartphone className="h-4 w-4" />
            <span>{t.settings.useStandalone}</span>
          </button>

          {!showServerField && (
            <button
              type="button"
              onClick={() => setShowServerField(true)}
              className="flex w-full items-center justify-center gap-1.5 text-[11px] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              <Server className="h-3 w-3" />
              <span>{t.auth.serverUrl}</span>
            </button>
          )}
        </form>

        <div className="mt-5 rounded-xl bg-zinc-100 p-3 text-[11px] text-zinc-600 dark:bg-white/5 dark:text-zinc-400">
          {t.auth.demoHint}
        </div>

        <div className="mt-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
          {mode === 'login' ? t.auth.noAccount : t.auth.haveAccount}{' '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            className="font-semibold text-zinc-950 hover:underline dark:text-white"
          >
            {mode === 'login' ? t.auth.signUp : t.auth.signIn}
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center gap-3 border-t border-zinc-200 pt-4 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
            <Link
              to="/terms"
              className="rounded-lg border border-zinc-200 px-2.5 py-1 font-medium text-zinc-600 transition hover:border-zinc-900 hover:text-zinc-950 dark:border-white/15 dark:text-zinc-400 dark:hover:border-white dark:hover:text-white"
            >
              {t.nav.terms}
            </Link>
            <Link
              to="/privacy"
              className="rounded-lg border border-zinc-200 px-2.5 py-1 font-medium text-zinc-600 transition hover:border-zinc-900 hover:text-zinc-950 dark:border-white/15 dark:text-zinc-400 dark:hover:border-white dark:hover:text-white"
            >
              {t.nav.privacy}
            </Link>
          </div>
          <span className="inline-flex items-center rounded-full border border-zinc-300 bg-zinc-100 px-3.5 py-1 text-[11px] font-bold text-zinc-900 dark:border-white/20 dark:bg-white/10 dark:text-white">
            {t.legal.developerCredit}
          </span>
        </div>
      </motion.div>

      <ToastContainer />
    </div>
  );
}
