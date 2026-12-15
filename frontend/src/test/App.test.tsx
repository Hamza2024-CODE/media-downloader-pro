import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ColorStudioPicker } from '../components/ColorStudioPicker';
import { AppProvider } from '../context/AppContext';
import { AuthProvider } from '../context/AuthContext';
import { DEFAULT_AOD_SETTINGS, PlayerProvider } from '../context/PlayerContext';
import { AuthPage } from '../pages/AuthPage';
import { SettingsPage } from '../pages/SettingsPage';
import { formatBytes, formatDuration } from '../lib/formatters';
import { generateQrMatrix } from '../lib/qrcode';
import { parseSubtitles, sha256Hex } from '../lib/subtitles';
import {
  ALGERIAN_GENRE_CONFIG,
  buildArchiveDownloadUrl,
  buildSurahStreamUrl,
  musicTrackToPlayableItem,
  normalizeAlgerianQueryTerm,
  normalizeCountryCodeToIso2,
  parseAvailableSurahIds,
  resolveVerseAudioUrl,
  surahToPlayableItem,
} from '../lib/streamingApis';

describe('Media Downloader Pro Frontend', () => {
  it('formats bytes and durations accurately', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatDuration(125)).toBe('2:05');
    expect(formatDuration(3665)).toBe('1:01:05');
  });

  it('switches language to Arabic, sets RTL direction, and renders developer credit', () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <AuthProvider>
            <AuthPage />
          </AuthProvider>
        </AppProvider>
      </MemoryRouter>,
    );

    const langSelect = screen.getByLabelText('Language');
    fireEvent.change(langSelect, { target: { value: 'ar' } });
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByText('مرحباً بعودتك')).toBeInTheDocument();
    expect(screen.getByText('تم تطوير المنصة من طرف حمزة بوبكر الصديق')).toBeInTheDocument();

    fireEvent.change(langSelect, { target: { value: 'fr' } });
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getByText('Bon retour')).toBeInTheDocument();
  });

  it('parses SRT and VTT subtitle cues with accurate start and end timestamps', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,000
Hello <b>World</b>

2
01:02:03.250 --> 01:02:06.000
Second Line`;
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({ id: 1, start: 1.5, end: 4, text: 'Hello World' });
    expect(cues[1].start).toBeCloseTo(3723.25, 2);
  });

  it('generates valid QR code finder patterns and deterministic PIN hashes', async () => {
    const matrix = generateQrMatrix('http://192.168.1.12:36561/d/801d2b4107ad.mp3');
    // 45 bytes fits Version 3 (29x29) cleanly for fast camera scanning
    expect(matrix.length).toBe(29);
    expect(matrix[0].length).toBe(matrix.length);
    // Top-left finder corners must be dark
    expect(matrix[0][0]).toBe(true);
    expect(matrix[6][6]).toBe(true);
    expect(matrix[3][3]).toBe(true);
    // Separator around top-left finder must be light
    expect(matrix[7][0]).toBe(false);
    // Dark module and timing pattern invariants (ISO/IEC 18004)
    expect(matrix[matrix.length - 8][8]).toBe(true);
    expect(matrix[6][8]).toBe(true);
    expect(matrix[6][9]).toBe(false);

    const h1 = await sha256Hex('1234');
    const h2 = await sha256Hex('1234');
    const h3 = await sha256Hex('9999');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('updates CSS accent variable dynamically from ColorStudioPicker without native color dialog', () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <AppProvider>
          <ColorStudioPicker />
        </AppProvider>
      </MemoryRouter>,
    );
    expect(document.documentElement.style.getPropertyValue('--mdp-accent')).toBe('#ffffff');
    const hexInput = screen.getByLabelText('Hex color code');
    fireEvent.change(hexInput, { target: { value: '#10b981' } });
    expect(document.documentElement.style.getPropertyValue('--mdp-accent')).toBe('#10b981');

    fireEvent.click(screen.getAllByRole('button', { name: 'Secondary' })[0]);
    fireEvent.change(screen.getByLabelText('Hex color code'), { target: { value: '#06b6d4' } });
    expect(document.documentElement.style.getPropertyValue('--mdp-secondary')).toBe('#06b6d4');

    fireEvent.click(screen.getByRole('button', { name: 'Card / Surface' }));
    fireEvent.change(screen.getByLabelText('Hex color code'), { target: { value: '#0c1836' } });
    expect(document.documentElement.style.getPropertyValue('--mdp-hero')).toBe('#0c1836');
  });

  it('builds valid online streaming items and Quran URLs without download URLs', () => {
    expect(buildSurahStreamUrl('https://cdn.mp3quran.net/audio/alafasy', 1)).toBe(
      'https://cdn.mp3quran.net/audio/alafasy/001.mp3',
    );
    expect(buildSurahStreamUrl('https://cdn.mp3quran.net/audio/alafasy/', 114)).toBe(
      'https://cdn.mp3quran.net/audio/alafasy/114.mp3',
    );
    expect(resolveVerseAudioUrl('Alafasy/mp3/001001.mp3')).toBe(
      'https://verses.quran.com/Alafasy/mp3/001001.mp3',
    );
    expect(resolveVerseAudioUrl('https://audio.example.com/001001.mp3')).toBe(
      'https://audio.example.com/001001.mp3',
    );
    const parsed = parseAvailableSurahIds('1, 2, 114, 999');
    expect(parsed?.has(1)).toBe(true);
    expect(parsed?.has(114)).toBe(true);
    expect(parsed?.has(999)).toBe(false);

    const streamTrack = musicTrackToPlayableItem({
      id: 'trk-1',
      title: 'Calm Oud',
      artist: 'Artist',
      genreOrAlbum: 'Acoustic',
      duration: 185,
      artworkUrl: 'https://img.example.com/art.jpg',
      streamUrl: 'https://api.audius.co/v1/tracks/trk-1/stream',
      source: 'audius',
    });
    expect(streamTrack.isStreaming).toBe(true);
    expect(streamTrack.remoteStreamUrl).toBe('https://api.audius.co/v1/tracks/trk-1/stream');
    expect(streamTrack.id).toBeLessThan(0);

    const surahItem = surahToPlayableItem(
      { id: 1, name_simple: 'Al-Fatihah', name_arabic: 'الفاتحة', revelation_place: 'makkah', verses_count: 7 },
      { id: 7, name: 'العفاسي', moshaf: [] },
      { id: 1, name: 'حفص', server: 'https://cdn.mp3quran.net/audio/alafasy/', surah_total: 114, surah_list: '1' },
      true,
    );
    expect(surahItem.remoteStreamUrl).toBe('https://cdn.mp3quran.net/audio/alafasy/001.mp3');
    expect(surahItem.isStreaming).toBe(true);

    expect(normalizeCountryCodeToIso2('DZA')).toBe('DZ');
    expect(normalizeCountryCodeToIso2('dza')).toBe('DZ');
    expect(normalizeAlgerianQueryTerm('الشاب حسني')).toBe('cheb hasni');
    expect(buildArchiveDownloadUrl('ChebBilalBasta_201404', '01.Cheb Bilal.mp3')).toBe(
      'https://archive.org/download/ChebBilalBasta_201404/01.Cheb%20Bilal.mp3',
    );
    expect(Object.keys(ALGERIAN_GENRE_CONFIG)).toEqual([
      'rai',
      'chaabi',
      'kabyle',
      'chaoui',
      'andalous',
      'variety',
    ]);
  });

  it('persists Always-On Display (AOD) settings locally from SettingsPage', () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <AppProvider>
          <AuthProvider>
            <PlayerProvider>
              <SettingsPage />
            </PlayerProvider>
          </AuthProvider>
        </AppProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText('Always-On Display')).toBeInTheDocument();
    expect(screen.getByText('Enable Always-On Display')).toBeInTheDocument();

    const mainSwitch = screen.getAllByRole('switch')[0];
    expect(mainSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(mainSwitch);
    expect(mainSwitch).toHaveAttribute('aria-checked', 'false');

    const stored = JSON.parse(localStorage.getItem('mdp_aod_settings_v1') || '{}');
    expect(stored.enabled).toBe(false);
    expect(stored.amoledPowerSave).toBe(DEFAULT_AOD_SETTINGS.amoledPowerSave);
  });
});
