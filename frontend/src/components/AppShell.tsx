import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  ChevronRight,
  Disc3,
  DownloadCloud,
  FileText,
  FolderOpen,
  Globe,
  Home,
  LayoutDashboard,
  ListChecks,
  ListVideo,
  LogOut,
  Menu,
  Moon,
  Music,
  Palette,
  PlaySquare,
  Send,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { Language, LANGUAGE_META } from '../i18n/translations';
import { isLocalMode, isNativeCapacitor } from '../lib/api';
import { CarAodOverlay } from './CarAodOverlay';
import { ColorStudioPicker } from './ColorStudioPicker';
import { MiniPlayerBar } from './MiniPlayerBar';
import { ModernSelect } from './ModernSelect';
import { ToastContainer } from './ToastContainer';

export function AppShell() {
  const { t, language, setLanguage, theme, toggleTheme, accentColor, palette, dir } = useApp();
  const { user, isAdmin, logout } = useAuth();
  const { displayMode, setDisplayMode } = usePlayer();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [colorModalOpen, setColorModalOpen] = useState(false);
  const location = useLocation();

  const hasNamedAccount = Boolean(
    user && !user.is_guest && !isLocalMode() && user.email !== 'device@mediadownloader.local',
  );

  const navItems = [
    { to: '/', label: t.nav.dashboard, icon: LayoutDashboard, end: true },
    { to: '/downloader', label: t.nav.downloader, icon: DownloadCloud },
    { to: '/queue', label: t.nav.queue, icon: ListChecks },
    { to: '/library', label: t.nav.library, icon: FolderOpen },
    { to: '/music', label: t.nav.music, icon: Music },
    { to: '/quran', label: t.nav.quran, icon: BookOpen },
    { to: '/player', label: t.nav.audioPlayer, icon: Disc3 },
    ...(!isLocalMode() ? [{ to: '/playlists', label: t.nav.playlists, icon: ListVideo }] : []),
    ...(hasNamedAccount ? [{ to: '/profile', label: t.nav.profile, icon: UserIcon }] : []),
    { to: '/settings', label: t.nav.settings, icon: Settings },
    ...(isAdmin ? [{ to: '/admin', label: t.nav.admin, icon: ShieldCheck }] : []),
    { to: '/terms', label: t.nav.terms, icon: FileText },
    { to: '/privacy', label: t.nav.privacy, icon: Shield },
  ];

  // Sleek floating pill bottom dock items for open visitor & phone experience
  const mobilePillItems = [
    { to: '/', label: t.nav.dashboard, icon: Home, matchExact: true },
    { to: '/downloader', label: t.nav.downloader, icon: Send },
    { to: '/player', label: t.nav.player, icon: Disc3 },
    { to: '/library', label: t.nav.library, icon: PlaySquare },
    { to: '/settings', label: t.nav.settings, icon: Settings },
  ];

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto p-4">
      <div>
        <div className="mb-6 flex items-center gap-3 px-2 pt-1">
          <img
            src="/icon-512.png"
            alt={t.appName}
            className="h-10 w-10 rounded-xl shadow-glow object-cover"
          />
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold leading-tight tracking-tight">{t.appName}</h1>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">Studio v3.0</p>
          </div>
        </div>

        <nav className="space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'accent-surface shadow-sm'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5'
                }`
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="mt-4 space-y-3 border-t border-slate-200/80 pt-4 dark:border-white/10">
        {hasNamedAccount && (
          <>
            <NavLink
              to="/profile"
              onClick={() => setMobileOpen(false)}
              className="glass-subcard flex items-center gap-2 p-2.5 transition hover:bg-white/60 dark:hover:bg-white/10"
            >
              <div className="accent-surface flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold">
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">{user?.name}</p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{user?.email}</p>
              </div>
            </NavLink>
            <button
              type="button"
              onClick={() => void logout()}
              className="btn-secondary w-full justify-start text-rose-500 hover:text-rose-600 dark:text-rose-400"
            >
              <LogOut className="h-4 w-4" />
              <span>{t.nav.logout}</span>
            </button>
          </>
        )}
        <p className="px-1 text-center text-[10px] font-medium text-slate-400">
          {t.legal.developerCredit}
        </p>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-gradient-to-br from-zinc-200/70 via-zinc-100 to-zinc-200/80 dark:from-[#040406] dark:via-[#070709] dark:to-[#030304]">
      {/* Ambient Monochrome / User 3-Color Depth Mesh + Architectural Grid */}
      <div className="glass-canvas-grid pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div
          className="absolute -start-20 -top-20 h-96 w-96 rounded-full blur-3xl transition-colors duration-500"
          style={{ backgroundColor: 'var(--mdp-accent-glow)' }}
        />
        <div
          className="absolute -end-24 top-1/4 h-[28rem] w-[28rem] rounded-full blur-3xl transition-colors duration-500"
          style={{ backgroundColor: 'var(--mdp-secondary-glow)' }}
        />
        <div
          className="absolute bottom-12 start-1/3 h-80 w-80 rounded-full blur-3xl transition-colors duration-500"
          style={{ backgroundColor: 'var(--mdp-accent-soft)' }}
        />
      </div>

      {/* Desktop Wide Sidebar (2xl+ only so Phone, Tablet & iPad Pro keep the sleek floating bar layout) */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-zinc-900/10 bg-white/70 backdrop-blur-2xl dark:border-white/15 dark:bg-black/60 2xl:block">
        {SidebarContent}
      </aside>

      {/* Signature Floating Mobile & Tablet Side Menu UI */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex 2xl:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-md"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: dir === 'rtl' ? 320 : -320, opacity: 0.5 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: dir === 'rtl' ? 320 : -320, opacity: 0.5 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10 m-3 flex max-h-[calc(100dvh-1.5rem)] w-[84vw] max-w-[330px] flex-col overflow-hidden rounded-[2rem] border border-zinc-900/10 bg-white/85 shadow-[0_24px_70px_rgba(0,0,0,0.45)] backdrop-blur-2xl dark:border-white/15 dark:bg-[#09090d]/85"
            >
              {/* Branded 3-Color Hero Drawer Header */}
              <div
                className="relative shrink-0 overflow-hidden border-b p-4"
                style={{
                  background:
                    'linear-gradient(135deg, var(--mdp-hero), color-mix(in srgb, var(--mdp-secondary) 28%, var(--mdp-hero)))',
                  color: 'var(--mdp-hero-fg)',
                  borderColor: 'var(--mdp-hero-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <img
                      src="/icon-512.png"
                      alt={t.appName}
                      className="h-11 w-11 shrink-0 rounded-2xl border border-white/25 object-cover shadow-md"
                    />
                    <div className="min-w-0">
                      <h1 className="truncate text-sm font-extrabold tracking-tight">{t.appName}</h1>
                      <p className="truncate text-[11px] opacity-75">Studio v3.0</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    aria-label={t.common.close}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 backdrop-blur transition hover:bg-white/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Floating Menu Cards */}
              <div className="no-scrollbar flex-1 space-y-3.5 overflow-y-auto p-3.5">
                {/* 2-Tile Hero Shortcuts */}
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { to: '/', label: t.nav.dashboard, icon: LayoutDashboard, end: true },
                    { to: '/downloader', label: t.nav.downloader, icon: DownloadCloud },
                  ].map((tile) => (
                    <NavLink
                      key={tile.to}
                      to={tile.to}
                      end={tile.end}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex flex-col gap-2 rounded-2xl border p-3 text-xs font-bold transition active:scale-[0.97] ${
                          isActive
                            ? 'accent-surface border-transparent shadow-md'
                            : 'border-zinc-900/10 bg-white/55 text-zinc-800 hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-100'
                        }`
                      }
                    >
                      <tile.icon className="h-4 w-4" />
                      <span className="truncate">{tile.label}</span>
                    </NavLink>
                  ))}
                </div>

                {/* Streaming & Audio Section (Music, Holy Quran, Audio Player) */}
                <div className="glass-subcard divide-y divide-zinc-900/5 overflow-hidden dark:divide-white/10">
                  {[
                    { to: '/music', label: t.nav.music, icon: Music },
                    { to: '/quran', label: t.nav.quran, icon: BookOpen },
                    { to: '/player', label: t.nav.audioPlayer, icon: Disc3 },
                  ].map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs font-bold transition ${
                          isActive
                            ? 'accent-pill-active text-zinc-950 dark:text-white'
                            : 'text-zinc-800 hover:bg-zinc-900/5 dark:text-zinc-100 dark:hover:bg-white/5'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl transition ${
                                isActive
                                  ? 'accent-surface shadow-sm'
                                  : 'bg-zinc-900/5 text-zinc-700 dark:bg-white/10 dark:text-zinc-200'
                              }`}
                            >
                              <item.icon className="h-3.5 w-3.5" />
                            </span>
                            <span className="truncate">{item.label}</span>
                          </div>
                          <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-45 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
                        </>
                      )}
                    </NavLink>
                  ))}
                </div>

                {/* Grouped Studio Navigation Card */}
                <div className="glass-subcard divide-y divide-zinc-900/5 overflow-hidden dark:divide-white/10">
                  {navItems
                    .filter(
                      (item) =>
                        item.to !== '/' &&
                        item.to !== '/downloader' &&
                        item.to !== '/music' &&
                        item.to !== '/quran' &&
                        item.to !== '/player' &&
                        item.to !== '/terms' &&
                        item.to !== '/privacy',
                    )
                    .map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className={({ isActive }) =>
                          `flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs font-semibold transition ${
                            isActive
                              ? 'accent-pill-active text-zinc-950 dark:text-white'
                              : 'text-zinc-700 hover:bg-zinc-900/5 dark:text-zinc-200 dark:hover:bg-white/5'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl transition ${
                                  isActive
                                    ? 'accent-surface shadow-sm'
                                    : 'bg-zinc-900/5 text-zinc-700 dark:bg-white/10 dark:text-zinc-300'
                                }`}
                              >
                                <item.icon className="h-3.5 w-3.5" />
                              </span>
                              <span className="truncate">{item.label}</span>
                            </div>
                            <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-45 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
                          </>
                        )}
                      </NavLink>
                    ))}
                </div>

                {/* Quick Controls Card inside Mobile Menu */}
                <div className="glass-subcard space-y-2.5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-900/10 bg-white/60 py-2 text-[11px] font-semibold text-zinc-800 dark:border-white/10 dark:bg-white/10 dark:text-zinc-100"
                    >
                      {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                      <span>{theme === 'dark' ? t.settings.light : t.settings.dark}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        setColorModalOpen(true);
                      }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-900/10 bg-white/60 py-2 text-[11px] font-semibold text-zinc-800 dark:border-white/10 dark:bg-white/10 dark:text-zinc-100"
                    >
                      <span className="flex -space-x-1 rtl:space-x-reverse">
                        <span
                          className="h-3 w-3 rounded-full border border-white/70"
                          style={{ backgroundColor: palette.primary === 'mono' ? '#ffffff' : palette.primary }}
                        />
                        <span
                          className="h-3 w-3 rounded-full border border-white/70"
                          style={{ backgroundColor: palette.secondary === 'mono' ? '#71717a' : palette.secondary }}
                        />
                        <span
                          className="h-3 w-3 rounded-full border border-white/70"
                          style={{ backgroundColor: palette.surface === 'mono' ? '#121216' : palette.surface }}
                        />
                      </span>
                      <span className="truncate">{t.settings.colorSlotPrimary}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(['ar', 'fr', 'en'] as Language[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setLanguage(code)}
                        className={`rounded-xl py-1.5 text-[11px] font-bold transition ${
                          language === code
                            ? 'accent-surface shadow-sm'
                            : 'bg-zinc-900/5 text-zinc-600 dark:bg-white/5 dark:text-zinc-300'
                        }`}
                      >
                        {LANGUAGE_META[code].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer Legal & Credit */}
              <div className="shrink-0 space-y-2 border-t border-zinc-900/10 px-4 py-3 dark:border-white/10">
                <div className="flex items-center justify-center gap-2 text-[11px]">
                  <NavLink
                    to="/terms"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-zinc-900/5 px-2.5 py-1 font-medium text-zinc-600 dark:bg-white/5 dark:text-zinc-300"
                  >
                    {t.nav.terms}
                  </NavLink>
                  <NavLink
                    to="/privacy"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-zinc-900/5 px-2.5 py-1 font-medium text-zinc-600 dark:bg-white/5 dark:text-zinc-300"
                  >
                    {t.nav.privacy}
                  </NavLink>
                </div>
                <p className="text-center text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                  {t.legal.developerCredit}
                </p>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="relative z-10 min-w-0 2xl:ps-64">
        <div className="sticky top-3 z-30 mx-auto w-[calc(100%-1.5rem)] max-w-7xl px-0 sm:top-4 2xl:px-8">
          <header className="glass-pill flex h-14 items-center justify-between gap-2 px-3 sm:h-15 sm:px-4">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-700 transition hover:bg-zinc-900/5 dark:text-zinc-200 dark:hover:bg-white/10 2xl:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 md:hidden">
                <span className="accent-surface flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm">
                  <DownloadCloud className="h-3.5 w-3.5" />
                </span>
                <span className="whitespace-nowrap text-xs font-extrabold tracking-tight text-zinc-950 dark:text-white">
                  MDP Pro
                </span>
              </div>
              <span className="hidden truncate text-xs font-medium text-zinc-600 dark:text-zinc-300 md:inline">
                {t.tagline}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {!isNativeCapacitor() && (
                <NavLink
                  to="/settings"
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition sm:gap-1.5 sm:px-3 ${
                    isLocalMode()
                      ? 'border-zinc-900 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                      : 'border-zinc-900/15 bg-white/60 text-zinc-900 dark:border-white/20 dark:bg-white/10 dark:text-white'
                  }`}
                >
                  {isLocalMode() ? <Smartphone className="h-3.5 w-3.5 shrink-0" /> : <Server className="h-3.5 w-3.5 shrink-0" />}
                  <span className="whitespace-nowrap sm:hidden">{isLocalMode() ? t.settings.localShort : t.settings.serverShort}</span>
                  <span className="hidden whitespace-nowrap sm:inline">{isLocalMode() ? t.settings.localBadge : t.settings.serverBadge}</span>
                </NavLink>
              )}
              <ModernSelect
                compact
                ariaLabel="Language"
                label={t.settings.language}
                value={language}
                onChange={(val) => setLanguage(val as Language)}
                className="!rounded-full"
                icon={<Globe className="h-3.5 w-3.5 shrink-0 text-zinc-700 dark:text-zinc-300" />}
                options={(Object.keys(LANGUAGE_META) as Language[]).map((code) => ({
                  value: code,
                  label: LANGUAGE_META[code].label,
                }))}
              />

              <button
                type="button"
                onClick={() => setColorModalOpen(true)}
                aria-label={t.settings.colorPaletteTitle}
                title={t.settings.colorPaletteTitle}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-900/10 bg-white/65 text-zinc-800 backdrop-blur-xl transition hover:bg-white dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
              >
                {accentColor === 'mono' ? (
                  <Palette className="h-4 w-4" />
                ) : (
                  <span
                    className="h-4 w-4 rounded-full border border-white/60 shadow-sm"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-900/10 bg-white/65 text-zinc-800 backdrop-blur-xl transition hover:bg-white dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4 text-white" /> : <Moon className="h-4 w-4 text-zinc-900" />}
              </button>
            </div>
          </header>
        </div>

        <main className="mx-auto min-w-0 max-w-7xl overflow-x-hidden p-4 pt-6 pb-44 sm:p-6 sm:pt-7 sm:pb-40 2xl:p-8 2xl:pb-12">
          <Outlet />
        </main>
      </div>

      {/* Bottom Scrim Gradient so scrolling text never peeks between MiniPlayer and Dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-36 bg-gradient-to-t from-zinc-100 via-zinc-100/90 to-transparent dark:from-[#050505] dark:via-[#050505]/90 2xl:hidden" />

      {/* Persistent Mini Music/Video Player */}
      <MiniPlayerBar />

      {/* Fullscreen Car / Focus Mode & Always-On Display (AOD) */}
      <CarAodOverlay mode={displayMode} onChangeMode={setDisplayMode} />

      {/* Floating Glass Pill Bottom Navigation Dock (Phone, Tablet & iPad) */}
      <nav
        aria-label="Mobile Navigation"
        className="glass-pill fixed inset-x-0 bottom-3.5 z-30 mx-auto flex w-[calc(100%-1.5rem)] max-w-md items-center justify-between p-1.5 2xl:hidden"
      >
        {mobilePillItems.map((item) => {
          const active = item.matchExact
            ? location.pathname === item.to
            : location.pathname.startsWith(item.to);

          return (
            <NavLink
              key={item.to}
              to={item.to}
              title={item.label}
              className="relative flex h-12 flex-1 items-center justify-center rounded-full"
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-pill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="accent-pill-active absolute inset-0 rounded-full shadow-inner"
                />
              )}
              <span className="relative z-10 flex items-center justify-center">
                <item.icon
                  strokeWidth={active ? 2.4 : 1.9}
                  style={active && accentColor !== 'mono' ? { color: accentColor } : undefined}
                  className={`h-5 w-5 transition ${
                    active
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                />
              </span>
            </NavLink>
          );
        })}
      </nav>

      {colorModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-md"
            onClick={() => setColorModalOpen(false)}
          >
            <div className="glass-card w-full max-w-sm space-y-4 p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4" />
                  <h3 className="text-base font-bold">{t.settings.colorPaletteTitle}</h3>
                </div>
                <button type="button" onClick={() => setColorModalOpen(false)} className="rounded-lg p-1.5 hover:bg-white/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ColorStudioPicker compact />
              <button type="button" onClick={() => setColorModalOpen(false)} className="btn-primary w-full justify-center text-xs">
                <span>{t.common.close}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}

      <ToastContainer />
    </div>
  );
}
