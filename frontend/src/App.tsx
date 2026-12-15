import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { useAuth } from './context/AuthContext';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { DownloaderPage } from './pages/DownloaderPage';
import { DownloadManagerPage } from './pages/DownloadManagerPage';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { MusicStreamPage } from './pages/MusicStreamPage';
import { PlayerPage } from './pages/PlayerPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { ProfilePage } from './pages/ProfilePage';
import { QuranPage } from './pages/QuranPage';
import { SettingsPage } from './pages/SettingsPage';
import { TermsPage } from './pages/TermsPage';

function ProtectedRoutes() {
  const { user, loading, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-700 dark:bg-[#050505] dark:text-zinc-300">
        Loading Media Downloader Pro...
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/terms" element={<div className="min-h-screen p-6"><TermsPage /></div>} />
        <Route path="/privacy" element={<div className="min-h-screen p-6"><PrivacyPage /></div>} />
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<AuthPage />} />
      <Route element={<AppShell />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/downloader" element={<DownloaderPage />} />
        <Route path="/queue" element={<DownloadManagerPage />} />
        <Route path="/library" element={<MediaLibraryPage />} />
        <Route path="/music" element={<MusicStreamPage />} />
        <Route path="/quran" element={<QuranPage />} />
        <Route path="/player" element={<PlayerPage />} />
        <Route path="/playlists" element={<PlaylistsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        {isAdmin && <Route path="/admin" element={<AdminPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ProtectedRoutes />
    </BrowserRouter>
  );
}
