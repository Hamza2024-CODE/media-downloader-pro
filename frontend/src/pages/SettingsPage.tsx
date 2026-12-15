import React, { useEffect, useState } from 'react';
import { Check, Lock, Moon, Palette, Save, Trash2 } from 'lucide-react';
import { ColorStudioPicker } from '../components/ColorStudioPicker';
import { ModernSelect } from '../components/ModernSelect';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { AodSettings, usePlayer } from '../context/PlayerContext';
import { Language } from '../i18n/translations';
import { api } from '../lib/api';
import { getDeviceAodCapabilities } from '../lib/localEngine';

export function SettingsPage() {
  const { t, language, setLanguage, theme, setTheme, pushToast } = useApp();
  const { user, refreshUser } = useAuth();
  const { aodSettings, updateAodSettings, setDisplayMode } = usePlayer();
  const [aodCap, setAodCap] = useState<{ nativeAodSupported: boolean; nativeAodEnabled: boolean | null } | null>(null);

  useEffect(() => {
    void getDeviceAodCapabilities().then((cap) =>
      setAodCap({ nativeAodSupported: cap.nativeAodSupported, nativeAodEnabled: cap.nativeAodEnabled }),
    );
  }, []);

  const [videoFmt, setVideoFmt] = useState<'mp4' | 'webm'>(user?.settings?.default_video_format || 'mp4');
  const [audioFmt, setAudioFmt] = useState<'mp3' | 'm4a' | 'wav' | 'flac' | 'opus'>(
    user?.settings?.default_audio_format || 'mp3',
  );
  const [audioBitrate, setAudioBitrate] = useState<number>(user?.settings?.default_audio_bitrate || 192);
  const [saving, setSaving] = useState(false);
  const [newVaultPin, setNewVaultPin] = useState('');
  const [currentVaultPin, setCurrentVaultPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/settings', {
        language,
        theme,
        default_video_format: videoFmt,
        default_audio_format: audioFmt,
        default_audio_bitrate: audioBitrate,
        wifi_only_downloads: false,
      });
      await refreshUser();
      pushToast(t.settings.saved, 'success');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t.settings.title}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t.settings.subtitle}</p>
      </div>

      <form onSubmit={handleSave} className="glass-card space-y-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">{t.settings.language}</label>
            <ModernSelect
              label={t.settings.language}
              value={language}
              onChange={(val) => setLanguage(val as Language)}
              className="w-full"
              options={[
                { value: 'en', label: 'English (LTR)' },
                { value: 'fr', label: 'Français (LTR)' },
                { value: 'ar', label: 'العربية (RTL)' },
              ]}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">{t.settings.theme}</label>
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-100 p-1 dark:border-white/15 dark:bg-white/5">
              {(['dark', 'light'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  className={`rounded-xl py-2 text-xs font-semibold transition ${
                    theme === mode
                      ? 'accent-surface shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {mode === 'dark' ? t.settings.dark : t.settings.light}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">
              {t.settings.defaultVideoFormat}
            </label>
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-100 p-1 dark:border-white/15 dark:bg-white/5">
              {(['mp4', 'webm'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setVideoFmt(fmt)}
                  className={`rounded-xl py-2 text-xs font-bold uppercase transition ${
                    videoFmt === fmt
                      ? 'accent-surface shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">
              {t.settings.defaultAudioFormat}
            </label>
            <ModernSelect
              label={t.settings.defaultAudioFormat}
              value={audioFmt}
              onChange={(val) => setAudioFmt(val as 'mp3' | 'm4a' | 'wav' | 'flac' | 'opus')}
              className="w-full"
              options={[
                { value: 'mp3', label: 'MP3' },
                { value: 'm4a', label: 'M4A' },
                { value: 'wav', label: 'WAV' },
                { value: 'flac', label: 'FLAC' },
                { value: 'opus', label: 'OPUS' },
              ]}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">
              {t.settings.defaultAudioBitrate}
            </label>
            <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-100 p-1 dark:border-white/15 dark:bg-white/5">
              {[128, 192, 256, 320].map((br) => (
                <button
                  key={br}
                  type="button"
                  onClick={() => setAudioBitrate(br)}
                  className={`rounded-xl py-2 font-mono text-xs font-bold transition ${
                    audioBitrate === br
                      ? 'accent-surface shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {br}k
                </button>
              ))}
            </div>
          </div>

        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-4 w-4" />
            <span>{t.settings.save}</span>
          </button>
        </div>
      </form>

      {/* Platform Color Studio (Modern HSV Spectrum + Swatches) */}
      <div className="glass-card space-y-4 p-6">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4" />
          <div>
            <h3 className="text-sm font-bold">{t.settings.colorPaletteTitle}</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.settings.colorPaletteDesc}</p>
          </div>
        </div>
        <ColorStudioPicker />
      </div>

      {/* Always-On Display (AOD) Standby & MediaSession Controls */}
      <div className="glass-card space-y-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="accent-surface flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
              <Moon className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold">{t.settings.aodTitle}</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.settings.aodDesc}</p>
            </div>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-bold ${
              aodSettings.enabled
                ? 'bg-emerald-500/15 text-emerald-500'
                : 'bg-zinc-500/15 text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {aodSettings.enabled ? t.settings.aodStatusActive : t.settings.aodStatusOff}
          </span>
        </div>

        {/* Main Always-On Display Toggle Switch */}
        <div className="glass-subcard flex items-center justify-between gap-3 p-3.5">
          <span className="text-xs font-bold sm:text-sm">{t.settings.aodEnableToggle}</span>
          <button
            type="button"
            role="switch"
            aria-checked={aodSettings.enabled}
            onClick={() => updateAodSettings({ enabled: !aodSettings.enabled })}
            className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full px-1 transition ${
              aodSettings.enabled ? 'accent-surface justify-end' : 'bg-zinc-300 dark:bg-white/15 justify-start'
            }`}
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[9px] font-black text-zinc-950 shadow">
              {aodSettings.enabled ? 'ON' : ''}
            </span>
          </button>
        </div>

        {/* Screen Content Options */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            {t.settings.aodContentHeader}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                { key: 'showTrackArtist', label: t.settings.aodShowTrackArtist },
                { key: 'showQuranReciter', label: t.settings.aodShowQuranReciter },
                { key: 'showControls', label: t.settings.aodShowControls },
                { key: 'showClockDate', label: t.settings.aodShowClockDate },
              ] as Array<{ key: keyof AodSettings; label: string }>
            ).map((opt) => {
              const checked = Boolean(aodSettings[opt.key]);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => updateAodSettings({ [opt.key]: !checked })}
                  className={`glass-subcard flex items-center justify-between gap-3 px-3.5 py-2.5 text-start text-xs font-semibold transition ${
                    checked ? 'ring-1 ring-[var(--mdp-accent)]/50' : 'opacity-70'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                      checked
                        ? 'accent-surface border-transparent'
                        : 'border-zinc-400/50 bg-transparent'
                    }`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* AMOLED Power Saving Toggle */}
        <div className="glass-subcard flex items-center justify-between gap-3 p-3.5">
          <div className="min-w-0">
            <p className="text-xs font-bold sm:text-sm">{t.settings.aodAmoledSave}</p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{t.settings.aodAmoledDesc}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aodSettings.amoledPowerSave}
            onClick={() => updateAodSettings({ amoledPowerSave: !aodSettings.amoledPowerSave })}
            className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full px-1 transition ${
              aodSettings.amoledPowerSave ? 'accent-surface justify-end' : 'bg-zinc-300 dark:bg-white/15 justify-start'
            }`}
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[9px] font-black text-zinc-950 shadow">
              {aodSettings.amoledPowerSave ? 'ON' : ''}
            </span>
          </button>
        </div>

        {/* Technical Status + Launch / Preview Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-900/5 pt-3 dark:border-white/10">
          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            {aodCap?.nativeAodSupported ? t.settings.aodTechBadgeNative : t.settings.aodTechBadgeFallback}
          </span>
          <button
            type="button"
            disabled={!aodSettings.enabled}
            onClick={() => setDisplayMode('aod')}
            className="btn-primary text-xs"
          >
            <Moon className="h-3.5 w-3.5" />
            <span>{t.settings.aodPreviewBtn}</span>
          </button>
        </div>
      </div>

      {/* Private Library Vault PIN Management */}
      <div className="glass-card space-y-4 p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4" />
            <h3 className="text-sm font-bold">{t.settings.vaultSecurityTitle}</h3>
          </div>
          {user?.settings?.has_vault_pin && (
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-500">
              {t.settings.vaultPinConfigured}
            </span>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {user?.settings?.has_vault_pin && (
            <input
              type="password"
              inputMode="numeric"
              value={currentVaultPin}
              onChange={(e) => setCurrentVaultPin(e.target.value)}
              placeholder={t.settings.vaultCurrentPinPlaceholder}
              className="glass-input text-xs"
            />
          )}
          <input
            type="password"
            inputMode="numeric"
            value={newVaultPin}
            onChange={(e) => setNewVaultPin(e.target.value)}
            placeholder={t.settings.vaultPinPlaceholder}
            className="glass-input text-xs"
          />
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {user?.settings?.has_vault_pin && (
            <button
              type="button"
              disabled={savingPin || !currentVaultPin}
              onClick={async () => {
                setSavingPin(true);
                try {
                  await api.delete('/vault/pin', { data: { current_pin: currentVaultPin } });
                  setCurrentVaultPin('');
                  await refreshUser();
                  pushToast('Vault PIN removed.', 'success');
                } catch (err: any) {
                  pushToast(err.response?.data?.message || t.common.error, 'error');
                } finally {
                  setSavingPin(false);
                }
              }}
              className="btn-secondary text-xs text-rose-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.settings.vaultPinClear}</span>
            </button>
          )}
          <button
            type="button"
            disabled={savingPin || !/^\d{4,8}$/.test(newVaultPin)}
            onClick={async () => {
              setSavingPin(true);
              try {
                await api.post('/vault/pin', {
                  pin: newVaultPin,
                  current_pin: currentVaultPin || undefined,
                });
                setNewVaultPin('');
                setCurrentVaultPin('');
                await refreshUser();
                pushToast('Vault PIN saved.', 'success');
              } catch (err: any) {
                pushToast(err.response?.data?.message || t.common.error, 'error');
              } finally {
                setSavingPin(false);
              }
            }}
            className="btn-primary text-xs"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>{t.settings.vaultPinSave}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
