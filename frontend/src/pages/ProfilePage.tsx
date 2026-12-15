import React, { useState } from 'react';
import { FileText, KeyRound, Save, Shield, ShieldCheck, User as UserIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';

export function ProfilePage() {
  const { t, pushToast } = useApp();
  const { user, refreshUser, isAdmin } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await api.put('/auth/profile', { name, email });
      await refreshUser();
      pushToast(t.profile.profileSaved, 'success');
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        Object.values(err.response?.data?.errors || {})
          .flat()
          .join(' ') ||
        t.common.error;
      pushToast(msg, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await api.put('/auth/password', {
        current_password: currentPassword,
        password: newPassword,
        password_confirmation: confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast(t.profile.passwordSaved, 'success');
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        Object.values(err.response?.data?.errors || {})
          .flat()
          .join(' ') ||
        t.common.error;
      pushToast(msg, 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t.profile.title}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t.profile.subtitle}</p>
      </div>

      {/* User Overview Header */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-950 text-xl font-bold text-white shadow-sm dark:bg-white dark:text-zinc-950">
            {user?.name?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div>
            <h3 className="text-lg font-bold">{user?.name}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{user?.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-3 py-1.5 text-xs font-bold uppercase text-white dark:bg-white dark:text-zinc-950">
            <ShieldCheck className="h-4 w-4" />
            {t.profile.roleLabel}: {user?.roles?.join(', ') || 'user'}
          </span>
          {isAdmin && (
            <Link to="/admin" className="btn-secondary px-3 py-1.5 text-xs">
              {t.nav.admin}
            </Link>
          )}
        </div>
      </div>

      {/* Update Profile */}
      <form onSubmit={handleSaveProfile} className="glass-card space-y-4 p-6">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <UserIcon className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
          <span>{t.profile.title}</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-500">{t.auth.name}</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-500">{t.auth.email}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="glass-input w-full"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={savingProfile} className="btn-primary">
            <Save className="h-4 w-4" />
            <span>{t.profile.updateProfile}</span>
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form onSubmit={handleSavePassword} className="glass-card space-y-4 p-6">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
          <span>{t.profile.changePassword}</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-500">{t.profile.currentPassword}</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-500">{t.profile.newPassword}</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-500">{t.profile.confirmNewPassword}</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="glass-input w-full"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={savingPassword} className="btn-secondary">
            <KeyRound className="h-4 w-4" />
            <span>{t.profile.updatePassword}</span>
          </button>
        </div>
      </form>

      {/* Legal & Developer Links */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-5 text-xs">
        <div className="flex flex-wrap gap-3">
          <Link to="/terms" className="inline-flex items-center gap-1.5 font-semibold text-zinc-950 hover:underline dark:text-white">
            <FileText className="h-3.5 w-3.5" />
            {t.nav.terms}
          </Link>
          <Link to="/privacy" className="inline-flex items-center gap-1.5 font-semibold text-zinc-950 hover:underline dark:text-white">
            <Shield className="h-3.5 w-3.5" />
            {t.nav.privacy}
          </Link>
        </div>
        <span className="font-semibold text-slate-500 dark:text-slate-300">{t.legal.developerCredit}</span>
      </div>
    </div>
  );
}
