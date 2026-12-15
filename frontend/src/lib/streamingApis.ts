import { PlayableItem } from '../context/PlayerContext';

const AUDIUS_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP = 'MediaDownloaderPro';
const MP3QURAN_BASE = 'https://mp3quran.net/api/v3';
const QURAN_COM_BASE = 'https://api.quran.com/api/v4';
const JAMENDO_BASE = 'https://api.jamendo.com/v3.0';
const ARCHIVE_SEARCH_BASE = 'https://archive.org/advancedsearch.php';
const ARCHIVE_META_BASE = 'https://archive.org/metadata';
const RADIO_BROWSER_BASE = 'https://de1.api.radio-browser.info/json';

export function normalizeCountryCodeToIso2(code = 'DZA'): string {
  const upper = code.trim().toUpperCase();
  if (upper === 'DZA' || upper === 'DZ') return 'DZ';
  return upper.slice(0, 2) || 'DZ';
}

function getJamendoClientId(): string {
  const envId = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_JAMENDO_CLIENT_ID;
  return (envId || '').trim();
}

function stableHashInt(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  // Keep deterministic negative ID distinct from backend positive IDs and Android MediaStore IDs
  return -100000 - (Math.abs(hash) % 900000000);
}

/* ==========================================================================
   MUSIC STREAMING API (Audius Public API v1 + Optional Jamendo API v3.0)
   ========================================================================== */

export interface StreamMusicTrack {
  id: string;
  title: string;
  artist: string;
  genreOrAlbum: string;
  duration: number;
  artworkUrl: string | null;
  streamUrl: string;
  source: 'audius' | 'jamendo' | 'archive_dza' | 'radio_dza';
  isLiveStream?: boolean;
}

export interface StreamMusicCollection {
  id: string;
  title: string;
  creator: string;
  trackCount: number;
  isAlbum: boolean;
  artworkUrl: string | null;
  streamable: boolean;
  source: 'audius' | 'jamendo';
}

interface AudiusTrackRaw {
  id: string;
  title: string;
  duration?: number;
  genre?: string;
  artwork?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string } | null;
  user?: { name?: string; handle?: string } | null;
}

interface AudiusPlaylistRaw {
  id: string;
  playlist_name?: string;
  is_album?: boolean;
  track_count?: number;
  total_play_count?: number;
  artwork?: { '150x150'?: string; '480x480'?: string } | null;
  user?: { name?: string; handle?: string } | null;
}

function mapAudiusTrack(raw: AudiusTrackRaw): StreamMusicTrack {
  return {
    id: raw.id,
    title: raw.title || 'Untitled Track',
    artist: raw.user?.name || raw.user?.handle || 'Independent Artist',
    genreOrAlbum: raw.genre || 'Music',
    duration: Number(raw.duration || 0),
    artworkUrl: raw.artwork?.['480x480'] || raw.artwork?.['150x150'] || null,
    streamUrl: `${AUDIUS_BASE}/tracks/${encodeURIComponent(raw.id)}/stream?app_name=${AUDIUS_APP}`,
    source: 'audius',
  };
}

export async function fetchTrendingMusicTracks(limit = 24): Promise<StreamMusicTrack[]> {
  const clientId = getJamendoClientId();
  if (clientId) {
    try {
      const res = await fetch(
        `${JAMENDO_BASE}/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=${limit}&order=popularity_total&audioformat=mp32`,
      );
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{
            id: string;
            name: string;
            artist_name: string;
            album_name?: string;
            duration?: number;
            album_image?: string;
            audio: string;
          }>;
        };
        if (json.results && json.results.length > 0) {
          return json.results
            .filter((r) => Boolean(r.audio))
            .map((r) => ({
              id: `jm-${r.id}`,
              title: r.name,
              artist: r.artist_name,
              genreOrAlbum: r.album_name || 'Jamendo',
              duration: Number(r.duration || 0),
              artworkUrl: r.album_image || null,
              streamUrl: r.audio,
              source: 'jamendo',
            }));
        }
      }
    } catch {
      // Fallback transparently to Audius public streaming API
    }
  }

  const res = await fetch(`${AUDIUS_BASE}/tracks/trending?limit=${limit}&app_name=${AUDIUS_APP}`);
  if (!res.ok) {
    throw new Error(`Audius HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { data?: AudiusTrackRaw[] };
  return (payload.data || []).map(mapAudiusTrack);
}

export async function searchMusicTracks(query: string, limit = 24): Promise<StreamMusicTrack[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return fetchTrendingMusicTracks(limit);
  }

  const clientId = getJamendoClientId();
  if (clientId) {
    try {
      const res = await fetch(
        `${JAMENDO_BASE}/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=${limit}&search=${encodeURIComponent(trimmed)}&audioformat=mp32`,
      );
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{
            id: string;
            name: string;
            artist_name: string;
            album_name?: string;
            duration?: number;
            album_image?: string;
            audio: string;
          }>;
        };
        if (json.results && json.results.length > 0) {
          return json.results
            .filter((r) => Boolean(r.audio))
            .map((r) => ({
              id: `jm-${r.id}`,
              title: r.name,
              artist: r.artist_name,
              genreOrAlbum: r.album_name || 'Jamendo',
              duration: Number(r.duration || 0),
              artworkUrl: r.album_image || null,
              streamUrl: r.audio,
              source: 'jamendo',
            }));
        }
      }
    } catch {
      // Fallback to Audius
    }
  }

  const res = await fetch(
    `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(trimmed)}&limit=${limit}&app_name=${AUDIUS_APP}`,
  );
  if (!res.ok) {
    throw new Error(`Audius Search HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { data?: AudiusTrackRaw[] };
  return (payload.data || []).map(mapAudiusTrack);
}

export async function fetchMusicCollections(query = '', limit = 16): Promise<StreamMusicCollection[]> {
  const trimmed = query.trim();
  const url = trimmed
    ? `${AUDIUS_BASE}/playlists/search?query=${encodeURIComponent(trimmed)}&limit=${limit}&app_name=${AUDIUS_APP}`
    : `${AUDIUS_BASE}/playlists/trending?limit=${limit}&app_name=${AUDIUS_APP}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Audius Collections HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { data?: AudiusPlaylistRaw[] };
  return (payload.data || []).map((pl) => ({
    id: pl.id,
    title: pl.playlist_name || 'Untitled Collection',
    creator: pl.user?.name || pl.user?.handle || 'Curator',
    trackCount: Number(pl.track_count || 0),
    isAlbum: Boolean(pl.is_album),
    artworkUrl: pl.artwork?.['480x480'] || pl.artwork?.['150x150'] || null,
    streamable: true,
    source: 'audius',
  }));
}

export async function fetchCollectionTracks(collectionId: string): Promise<StreamMusicTrack[]> {
  const res = await fetch(
    `${AUDIUS_BASE}/playlists/${encodeURIComponent(collectionId)}/tracks?app_name=${AUDIUS_APP}`,
  );
  if (!res.ok) {
    throw new Error(`Audius Playlist Tracks HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { data?: AudiusTrackRaw[] };
  return (payload.data || []).map(mapAudiusTrack);
}

export function musicTrackToPlayableItem(track: StreamMusicTrack): PlayableItem {
  const providerLabel =
    track.source === 'jamendo'
      ? 'Jamendo'
      : track.source === 'archive_dza'
        ? 'Algeria · DZA'
        : track.source === 'radio_dza'
          ? 'DZA Live Stream'
          : 'Music Stream';

  return {
    id: stableHashInt(`music:${track.source}:${track.id}`),
    uuid: `stream-music-${track.source}-${track.id}`,
    download_job_id: 0,
    title: track.title,
    display_filename: `${track.title}.mp3`,
    container: 'mp3',
    mime_type: 'audio/mpeg',
    media_type: 'audio',
    file_size_bytes: 0,
    duration_seconds: track.duration || null,
    provider: providerLabel,
    author: track.artist,
    quality_label: track.isLiveStream ? 'LIVE DZA' : 'Full Stream',
    scan_status: 'stream',
    has_thumbnail: Boolean(track.artworkUrl),
    has_subtitle: false,
    created_at: new Date().toISOString(),
    remoteStreamUrl: track.streamUrl,
    thumbnailUrl: track.artworkUrl || undefined,
    isStreaming: true,
  };
}

/* ==========================================================================
   ALGERIAN MUSIC HUB (DZA · Rai, Chaabi, Kabyle, Chaoui, Andalusi, Variety)
   ========================================================================== */

export type AlgerianGenreKey = 'rai' | 'chaabi' | 'kabyle' | 'chaoui' | 'andalous' | 'variety';

export const ALGERIAN_GENRE_CONFIG: Record<
  AlgerianGenreKey,
  { seedTerms: string[]; archiveExpr: string; radioTags: string[]; quickArtists: string[] }
> = {
  rai: {
    seedTerms: ['Cheb Hasni', 'Cheb Khaled', 'Cheb Bilal', 'Cheb Mami'],
    archiveExpr: 'title:("cheb hasni" OR "cheb khaled" OR "cheb bilal" OR "cheb mami" OR "cheb akil")',
    radioTags: ['rai', 'oran'],
    quickArtists: ['Cheb Hasni', 'Cheb Khaled', 'Cheb Mami', 'Cheb Bilal'],
  },
  chaabi: {
    seedTerms: ['Dahmane El Harrachi', 'El Hachemi Guerouabi', 'Kamel Messaoudi', 'Amar Ezzahi'],
    archiveExpr: 'title:("el harrachi" OR "guerouabi" OR "messaoudi" OR "amar ezzahi" OR "chaabi")',
    radioTags: ['chaabi', 'bahdja', 'alger'],
    quickArtists: ['Dahmane El Harrachi', 'El Hachemi Guerouabi', 'Amar Ezzahi', 'Kamel Messaoudi'],
  },
  kabyle: {
    seedTerms: ['Idir', 'Matoub Lounes', 'Ait Menguellet', 'Takfarinas'],
    archiveExpr: 'title:(idir OR matoub OR menguellet OR takfarinas OR kabyle)',
    radioTags: ['kabyle', 'antinea', 'tizi', 'bejaia'],
    quickArtists: ['Idir', 'Matoub Lounes', 'Ait Menguellet', 'Takfarinas'],
  },
  chaoui: {
    seedTerms: ['Aissa Djarmouni', 'Houria Aichi', 'Chaoui Staifi'],
    archiveExpr: 'title:(chaoui OR djarmouni OR staifi)',
    radioTags: ['chaoui', 'batna', 'khenchela', 'aures'],
    quickArtists: ['Aissa Djarmouni', 'Cheb Amar Chaoui', 'Staifi'],
  },
  andalous: {
    seedTerms: ['Nouri Koufi', 'Malouf', 'Andalous', 'Gharnati'],
    archiveExpr: 'title:(malouf OR "nouri koufi" OR andalous OR gharnati) NOT "David Malouf"',
    radioTags: ['andalous', 'tlemcen', 'constantine'],
    quickArtists: ['Nouri Koufi', 'Malouf', 'Andalous', 'Gharnati'],
  },
  variety: {
    seedTerms: ['Warda', 'Soolking', 'Cheb Akil', 'Babylone'],
    archiveExpr: 'title:(warda OR soolking OR "cheb akil" OR babylone OR dahmane)',
    radioTags: ['algeria', 'dz', 'music'],
    quickArtists: ['Warda', 'Soolking', 'Babylone', 'Cheb Akil'],
  },
};

const ARABIC_TO_LATIN_ARTIST: Array<[RegExp, string]> = [
  [/الشاب\s*حسني|شاب\s*حسني/g, 'cheb hasni'],
  [/الشاب\s*خالد|شاب\s*خالد/g, 'cheb khaled'],
  [/الشاب\s*بلال|شاب\s*بلال/g, 'cheb bilal'],
  [/الشاب\s*مامي|شاب\s*مامي/g, 'cheb mami'],
  [/الشاب\s*عقيل|شاب\s*عقيل/g, 'cheb akil'],
  [/دحمان\s*الحراشي/g, 'el harrachi'],
  [/الهاشمي\s*قروابي|قروابي/g, 'guerouabi'],
  [/عمار\s*الزاهي/g, 'amar ezzahi'],
  [/كمال\s*مسعودي/g, 'kamel messaoudi'],
  [/إيدير|ايدير/g, 'idir'],
  [/معطوب\s*الوناس|معطوب/g, 'matoub'],
  [/أيت\s*منقلات|ايت\s*منقلات/g, 'menguellet'],
  [/تاكفاريناس/g, 'takfarinas'],
  [/عيسى\s*الجرموني|الجرموني/g, 'djarmouni'],
  [/نوري\s*الكوفي/g, 'nouri koufi'],
  [/مالوف/g, 'malouf'],
  [/أندلسي|اندلسي|الأندلسية/g, 'andalous'],
  [/شاوي/g, 'chaoui'],
  [/سطايفي/g, 'staifi'],
  [/شعبي/g, 'chaabi'],
  [/راي/g, 'rai'],
  [/وردة/g, 'warda'],
  [/سولكينغ/g, 'soolking'],
  [/بابيلون/g, 'babylone'],
];

export function normalizeAlgerianQueryTerm(rawQuery: string): string {
  const trimmed = rawQuery.trim();
  if (!trimmed) return '';
  for (const [pattern, latin] of ARABIC_TO_LATIN_ARTIST) {
    if (pattern.test(trimmed)) return latin;
  }
  return trimmed;
}

export function buildArchiveDownloadUrl(identifier: string, filename: string): string {
  const cleanName = filename
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `https://archive.org/download/${encodeURIComponent(identifier)}/${cleanName}`;
}

export async function fetchAlgerianMusic(params: {
  genre: AlgerianGenreKey;
  query?: string;
  countryCode?: string;
}): Promise<{ tracks: StreamMusicTrack[]; liveStations: StreamMusicTrack[] }> {
  const iso2 = normalizeCountryCodeToIso2(params.countryCode || 'DZA');
  const cfg = ALGERIAN_GENRE_CONFIG[params.genre];
  const rawQuery = (params.query || '').trim();
  const normalizedTerm = normalizeAlgerianQueryTerm(rawQuery);

  const safeTerm = normalizedTerm.replace(/"/g, '');
  const archiveQuery = safeTerm
    ? `mediatype:audio AND (title:("${safeTerm}") OR creator:("${safeTerm}")) NOT quran NOT mushaf`
    : `mediatype:audio AND (${cfg.archiveExpr}) NOT quran NOT mushaf`;

  const archivePromise = (async () => {
    const searchUrl = `${ARCHIVE_SEARCH_BASE}?q=${encodeURIComponent(archiveQuery)}&fl[]=identifier,title,creator&rows=5&sort[]=downloads+desc&output=json`;
    const searchRes = await fetch(searchUrl);
    if (!searchRes.ok) return [] as StreamMusicTrack[];
    const searchJson = (await searchRes.json()) as {
      response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[] }> };
    };
    const docs = (searchJson.response?.docs || []).filter((d) => Boolean(d.identifier));
    if (docs.length === 0) return [] as StreamMusicTrack[];

    const metaSettled = await Promise.allSettled(
      docs.map(async (doc) => {
        const id = doc.identifier!;
        const metaRes = await fetch(`${ARCHIVE_META_BASE}/${encodeURIComponent(id)}`);
        if (!metaRes.ok) return [] as StreamMusicTrack[];
        const metaJson = (await metaRes.json()) as {
          files?: Array<{
            name?: string;
            format?: string;
            length?: string | number;
            title?: string;
            artist?: string;
            creator?: string;
            album?: string;
          }>;
        };
        const docCreator = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator;
        const audioFiles = (metaJson.files || []).filter((f) => {
          if (!f.name) return false;
          const lower = f.name.toLowerCase();
          if (!/\.(mp3|m4a|ogg|flac)$/.test(lower)) return false;
          const dur = Number(f.length || 0);
          return dur === 0 || dur >= 45;
        });

        return audioFiles.slice(0, 7).map((f) => {
          const cleanFileTitle = f.name!
            .replace(/^.*\//, '')
            .replace(/\.(mp3|m4a|ogg|flac)$/i, '')
            .replace(/[_]+/g, ' ')
            .trim();
          const durationSec = Math.round(Number(f.length || 0));
          return {
            id: `arc-${id}-${f.name}`,
            title: (f.title || cleanFileTitle || doc.title || 'Algerian Track').trim(),
            artist: (f.artist || f.creator || docCreator || cfg.quickArtists[0] || 'Algerian Artist').trim(),
            genreOrAlbum: (f.album || doc.title || `${iso2} Full Audio`).trim(),
            duration: Number.isFinite(durationSec) && durationSec >= 45 ? durationSec : 0,
            artworkUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
            streamUrl: buildArchiveDownloadUrl(id, f.name!),
            source: 'archive_dza' as const,
          };
        });
      }),
    );

    const out: StreamMusicTrack[] = [];
    for (const item of metaSettled) {
      if (item.status === 'fulfilled') out.push(...item.value);
    }
    return out;
  })();

  const audiusPromise = (async () => {
    const term = normalizedTerm || `${cfg.seedTerms[0]} algeria`;
    const res = await fetch(
      `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(term)}&limit=15&app_name=${AUDIUS_APP}`,
    );
    if (!res.ok) return [] as StreamMusicTrack[];
    const json = (await res.json()) as { data?: AudiusTrackRaw[] };
    return (json.data || []).map(mapAudiusTrack).filter((t) => t.duration === 0 || t.duration >= 45);
  })();

  const radioPromise = (async () => {
    const endpoint =
      params.genre === 'rai' && !rawQuery
        ? `${RADIO_BROWSER_BASE}/stations/bytag/rai?limit=15`
        : `${RADIO_BROWSER_BASE}/stations/bycountrycodeexact/${iso2}?limit=60`;
    const res = await fetch(endpoint);
    if (!res.ok) return [] as StreamMusicTrack[];
    const stations = (await res.json()) as Array<{
      stationuuid?: string;
      name?: string;
      tags?: string;
      url_resolved?: string;
      favicon?: string;
    }>;

    const needles = normalizedTerm ? [normalizedTerm.toLowerCase(), rawQuery.toLowerCase()] : cfg.radioTags;
    const filtered = stations.filter((st) => {
      if (!st.url_resolved || !st.url_resolved.startsWith('https://')) return false;
      const hay = `${st.name || ''} ${st.tags || ''}`.toLowerCase();
      return needles.some((k) => hay.includes(k));
    });

    const sourceList = filtered.length > 0 ? filtered : stations.filter((s) => s.url_resolved?.startsWith('https://'));
    return sourceList.slice(0, 12).map((st) => ({
      id: `rb-${st.stationuuid || stableHashInt(st.url_resolved || st.name || '')}`,
      title: (st.name || 'Algeria Radio').trim(),
      artist: st.tags ? st.tags.split(',').slice(0, 3).join(' · ') : 'Algeria Live Radio · DZA',
      genreOrAlbum: 'DZA Live',
      duration: 0,
      artworkUrl: st.favicon && st.favicon.startsWith('https://') ? st.favicon : null,
      streamUrl: st.url_resolved!,
      source: 'radio_dza' as const,
      isLiveStream: true,
    }));
  })();

  const settledTracks = await Promise.allSettled([archivePromise, audiusPromise]);
  const mergedTracks: StreamMusicTrack[] = [];
  const seenKeys = new Set<string>();
  for (const res of settledTracks) {
    if (res.status !== 'fulfilled') continue;
    for (const tr of res.value) {
      const k = `${tr.title.toLowerCase()}::${tr.artist.toLowerCase()}`;
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        mergedTracks.push(tr);
      }
    }
  }

  let liveStations: StreamMusicTrack[] = [];
  try {
    liveStations = await radioPromise;
  } catch {
    liveStations = [];
  }

  return { tracks: mergedTracks, liveStations };
}

/* ==========================================================================
   HOLY QURAN API (MP3Quran API v3 + Quran.com API v4)
   ========================================================================== */

export interface Mp3QuranMoshaf {
  id: number;
  name: string;
  server: string;
  surah_total: number;
  moshaf_type?: number;
  surah_list: string;
}

export interface Mp3QuranReciter {
  id: number;
  name: string;
  letter?: string;
  moshaf: Mp3QuranMoshaf[];
}

export interface QuranChapter {
  id: number;
  name_simple: string;
  name_arabic: string;
  name_complex?: string;
  revelation_place: string;
  verses_count: number;
  translated_name?: { name: string };
}

export interface QuranVerse {
  id: number;
  verse_number: number;
  verse_key: string;
  text_uthmani: string;
  audio?: { url?: string | null; duration?: number };
}

export interface AyahReciterPreset {
  id: number;
  nameAr: string;
  nameEn: string;
}

export const AYAH_RECITER_PRESETS: AyahReciterPreset[] = [
  { id: 7, nameAr: 'مشاري راشد العفاسي', nameEn: 'Mishary Rashid Alafasy' },
  { id: 2, nameAr: 'عبد الباسط عبد الصمد (مرتل)', nameEn: 'AbdulBaset AbdulSamad (Murattal)' },
  { id: 3, nameAr: 'عبد الرحمن السديس', nameEn: 'Abdur-Rahman as-Sudais' },
  { id: 4, nameAr: 'أبو بكر الشاطري', nameEn: 'Abu Bakr al-Shatri' },
  { id: 5, nameAr: 'هاني الرفاعي', nameEn: 'Hani ar-Rifai' },
  { id: 6, nameAr: 'محمود خليل الحصري', nameEn: 'Mahmoud Khalil Al-Husary' },
  { id: 10, nameAr: 'سعود الشريم', nameEn: 'Saud al-Shuraim' },
  { id: 11, nameAr: 'محمد الطبلاوي', nameEn: 'Mohamed al-Tablawi' },
];

export async function fetchQuranReciters(lang: 'ar' | 'en' | 'fr'): Promise<Mp3QuranReciter[]> {
  const apiLang = lang === 'ar' ? 'ar' : lang === 'fr' ? 'fr' : 'eng';
  let res = await fetch(`${MP3QURAN_BASE}/reciters?language=${apiLang}`);
  if (!res.ok && apiLang !== 'eng') {
    res = await fetch(`${MP3QURAN_BASE}/reciters?language=eng`);
  }
  if (!res.ok) {
    throw new Error(`MP3Quran HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { reciters?: Mp3QuranReciter[] };
  return (payload.reciters || []).filter((r) => Array.isArray(r.moshaf) && r.moshaf.length > 0);
}

export async function fetchQuranChapters(lang: 'ar' | 'en' | 'fr'): Promise<QuranChapter[]> {
  const res = await fetch(`${QURAN_COM_BASE}/chapters?language=${lang}`);
  if (!res.ok) {
    throw new Error(`Quran.com Chapters HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { chapters?: QuranChapter[] };
  return payload.chapters || [];
}

export function buildSurahStreamUrl(serverUrl: string, surahId: number): string {
  const cleanBase = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
  const padded = String(Math.max(1, Math.min(114, surahId))).padStart(3, '0');
  return `${cleanBase}${padded}.mp3`;
}

export function parseAvailableSurahIds(surahList?: string): Set<number> | null {
  if (!surahList || !surahList.trim()) return null;
  const set = new Set<number>();
  for (const part of surahList.split(',')) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n >= 1 && n <= 114) {
      set.add(n);
    }
  }
  return set.size > 0 ? set : null;
}

export function resolveVerseAudioUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  return `https://verses.quran.com/${rawUrl.replace(/^\/+/, '')}`;
}

export async function fetchSurahVersesWithAudio(chapterId: number, recitationId = 7): Promise<QuranVerse[]> {
  const allVerses: QuranVerse[] = [];
  let page = 1;
  let hasMore = true;

  while (hasMore && page <= 10) {
    const res = await fetch(
      `${QURAN_COM_BASE}/verses/by_chapter/${chapterId}?fields=text_uthmani&audio=${recitationId}&per_page=300&page=${page}`,
    );
    if (!res.ok) {
      throw new Error(`Quran.com Verses HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      verses?: QuranVerse[];
      pagination?: { next_page?: number | null };
    };
    if (payload.verses) {
      allVerses.push(...payload.verses);
    }
    const nextPage = payload.pagination?.next_page;
    if (nextPage && nextPage > page) {
      page = nextPage;
    } else {
      hasMore = false;
    }
  }

  return allVerses;
}

export function surahToPlayableItem(
  chapter: QuranChapter,
  reciter: Mp3QuranReciter,
  moshaf: Mp3QuranMoshaf,
  isArabic: boolean,
): PlayableItem {
  const surahTitle = isArabic ? `سورة ${chapter.name_arabic}` : `Surah ${chapter.name_simple}`;
  return {
    id: stableHashInt(`quran-surah:${reciter.id}:${moshaf.id}:${chapter.id}`),
    uuid: `quran-surah-${reciter.id}-${moshaf.id}-${chapter.id}`,
    download_job_id: 0,
    title: surahTitle,
    display_filename: `${String(chapter.id).padStart(3, '0')}-${chapter.name_simple}.mp3`,
    container: 'mp3',
    mime_type: 'audio/mpeg',
    media_type: 'audio',
    file_size_bytes: 0,
    duration_seconds: null,
    provider: 'MP3Quran',
    author: `${reciter.name} · ${moshaf.name}`,
    quality_label: `${chapter.verses_count}`,
    scan_status: 'stream',
    has_thumbnail: false,
    has_subtitle: false,
    created_at: new Date().toISOString(),
    remoteStreamUrl: buildSurahStreamUrl(moshaf.server, chapter.id),
    isStreaming: true,
  };
}

export function verseToPlayableItem(
  chapter: QuranChapter,
  verse: QuranVerse,
  reciterName: string,
  isArabic: boolean,
): PlayableItem | null {
  const url = resolveVerseAudioUrl(verse.audio?.url);
  if (!url) return null;
  const label = isArabic
    ? `سورة ${chapter.name_arabic} · الآية ${verse.verse_number}`
    : `${chapter.name_simple} · Ayah ${verse.verse_number}`;
  return {
    id: stableHashInt(`quran-ayah:${chapter.id}:${verse.verse_number}:${url}`),
    uuid: `quran-ayah-${chapter.id}-${verse.verse_number}`,
    download_job_id: 0,
    title: label,
    display_filename: `${chapter.id}-${verse.verse_number}.mp3`,
    container: 'mp3',
    mime_type: 'audio/mpeg',
    media_type: 'audio',
    file_size_bytes: 0,
    duration_seconds: verse.audio?.duration || null,
    provider: 'Quran.com',
    author: reciterName,
    quality_label: verse.verse_key,
    scan_status: 'stream',
    has_thumbnail: false,
    has_subtitle: false,
    created_at: new Date().toISOString(),
    remoteStreamUrl: url,
    isStreaming: true,
  };
}
