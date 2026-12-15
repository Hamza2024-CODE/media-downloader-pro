import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Car,
  Disc3,
  Loader2,
  Mic,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { AudioSpectrumVisualizer } from '../components/AudioSpectrumVisualizer';
import { ModernSelect } from '../components/ModernSelect';
import { useApp } from '../context/AppContext';
import { PlayableItem, usePlayer } from '../context/PlayerContext';
import { formatDuration } from '../lib/formatters';
import {
  AYAH_RECITER_PRESETS,
  fetchQuranChapters,
  fetchQuranReciters,
  fetchSurahVersesWithAudio,
  Mp3QuranMoshaf,
  Mp3QuranReciter,
  parseAvailableSurahIds,
  QuranChapter,
  QuranVerse,
  surahToPlayableItem,
  verseToPlayableItem,
} from '../lib/streamingApis';

type QuranRepeatMode = 'off' | 'ayah' | 'surah';

export function QuranPage() {
  const { t, language, pushToast } = useApp();
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    repeatMode,
    playFile,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    setRepeatMode,
    setDisplayMode,
  } = usePlayer();

  const isArabic = language === 'ar';

  const [reciters, setReciters] = useState<Mp3QuranReciter[]>([]);
  const [chapters, setChapters] = useState<QuranChapter[]>([]);
  const [reciterSearch, setReciterSearch] = useState('');
  const [surahSearch, setSurahSearch] = useState('');
  const [ayahSearch, setAyahSearch] = useState('');

  const [selectedReciterId, setSelectedReciterId] = useState<number | null>(null);
  const [selectedMoshafId, setSelectedMoshafId] = useState<number | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<number>(1);
  const [ayahReciterId, setAyahReciterId] = useState<number>(7);

  const [verses, setVerses] = useState<QuranVerse[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingVerses, setLoadingVerses] = useState(false);
  const [quranRepeat, setQuranRepeat] = useState<QuranRepeatMode>('off');
  const [mobilePanel, setMobilePanel] = useState<'reciters' | 'surahs' | 'reader'>('reader');

  // Load Reciters (MP3Quran v3) & 114 Chapters (Quran.com v4)
  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoadingInit(true);
      try {
        const [recList, chapList] = await Promise.all([
          fetchQuranReciters(language),
          fetchQuranChapters(language),
        ]);
        if (!active) return;
        setReciters(recList);
        setChapters(chapList);

        if (recList.length > 0 && selectedReciterId === null) {
          const preferred =
            recList.find((r) => /العفاسي|alafasy/i.test(r.name)) ||
            recList.find((r) => /الحصري|husary|husari/i.test(r.name)) ||
            recList[0];
          setSelectedReciterId(preferred.id);
          setSelectedMoshafId(preferred.moshaf[0]?.id ?? null);
        }
      } catch {
        if (active) pushToast(t.quran.loadError, 'error');
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // Load Quran Uthmani text & per-ayah audio whenever selected chapter or ayah reciter changes
  useEffect(() => {
    let active = true;
    const loadVerses = async () => {
      setLoadingVerses(true);
      try {
        const list = await fetchSurahVersesWithAudio(selectedChapterId, ayahReciterId);
        if (active) setVerses(list);
      } catch {
        if (active) pushToast(t.quran.loadError, 'error');
      } finally {
        if (active) setLoadingVerses(false);
      }
    };
    void loadVerses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedChapterId, ayahReciterId]);

  const selectedReciter = useMemo(
    () => reciters.find((r) => r.id === selectedReciterId) || reciters[0] || null,
    [reciters, selectedReciterId],
  );

  const selectedMoshaf: Mp3QuranMoshaf | null = useMemo(() => {
    if (!selectedReciter) return null;
    return (
      selectedReciter.moshaf.find((m) => m.id === selectedMoshafId) || selectedReciter.moshaf[0] || null
    );
  }, [selectedMoshafId, selectedReciter]);

  const selectedChapter = useMemo(
    () => chapters.find((c) => c.id === selectedChapterId) || chapters[0] || null,
    [chapters, selectedChapterId],
  );

  const availableSurahIds = useMemo(
    () => parseAvailableSurahIds(selectedMoshaf?.surah_list),
    [selectedMoshaf?.surah_list],
  );

  const filteredReciters = useMemo(() => {
    const q = reciterSearch.trim().toLowerCase();
    if (!q) return reciters;
    return reciters.filter((r) => r.name.toLowerCase().includes(q));
  }, [reciterSearch, reciters]);

  const filteredChapters = useMemo(() => {
    const q = surahSearch.trim().toLowerCase();
    return chapters.filter((c) => {
      if (!q) return true;
      return (
        String(c.id) === q ||
        c.name_arabic.toLowerCase().includes(q) ||
        c.name_simple.toLowerCase().includes(q) ||
        (c.translated_name?.name || '').toLowerCase().includes(q)
      );
    });
  }, [chapters, surahSearch]);

  const filteredVerses = useMemo(() => {
    const q = ayahSearch.trim().toLowerCase();
    if (!q) return verses;
    return verses.filter(
      (v) => String(v.verse_number) === q || v.verse_key.includes(q) || v.text_uthmani.includes(q),
    );
  }, [ayahSearch, verses]);

  const ayahReciterName = useMemo(() => {
    const preset = AYAH_RECITER_PRESETS.find((p) => p.id === ayahReciterId);
    return preset ? (isArabic ? preset.nameAr : preset.nameEn) : 'Quran.com';
  }, [ayahReciterId, isArabic]);

  // Pre-build Surah queue for selected Reciter/Moshaf
  const surahQueue: PlayableItem[] = useMemo(() => {
    if (!selectedReciter || !selectedMoshaf) return [];
    return chapters
      .filter((c) => !availableSurahIds || availableSurahIds.has(c.id))
      .map((c) => surahToPlayableItem(c, selectedReciter, selectedMoshaf, isArabic));
  }, [availableSurahIds, chapters, isArabic, selectedMoshaf, selectedReciter]);

  // Pre-build Ayah queue for selected Chapter
  const ayahQueue: PlayableItem[] = useMemo(() => {
    if (!selectedChapter) return [];
    return verses
      .map((v) => verseToPlayableItem(selectedChapter, v, ayahReciterName, isArabic))
      .filter((it): it is PlayableItem => it !== null);
  }, [ayahReciterName, isArabic, selectedChapter, verses]);

  const isPlayingFullSurah = Boolean(currentTrack?.provider === 'MP3Quran');
  const isPlayingAyah = Boolean(currentTrack?.provider === 'Quran.com');

  const applyRepeatMode = (mode: QuranRepeatMode, targetType: 'surah' | 'ayah' = isPlayingFullSurah ? 'surah' : 'ayah') => {
    setQuranRepeat(mode);
    if (mode === 'off') {
      setRepeatMode('off');
    } else if (mode === 'ayah') {
      setRepeatMode('one');
    } else {
      // Repeat Surah: repeat the single Full-Surah file ('one') or loop all ayahs of the Surah ('all')
      setRepeatMode(targetType === 'surah' ? 'one' : 'all');
    }
  };

  const handlePlayFullSurah = (chapter: QuranChapter) => {
    if (!selectedReciter || !selectedMoshaf) return;
    if (availableSurahIds && !availableSurahIds.has(chapter.id)) {
      pushToast(t.quran.surahUnavailableForReciter, 'error');
      return;
    }
    setSelectedChapterId(chapter.id);
    const item = surahToPlayableItem(chapter, selectedReciter, selectedMoshaf, isArabic);
    if (currentTrack?.uuid === item.uuid) {
      togglePlay();
      return;
    }
    if (quranRepeat === 'surah') {
      setRepeatMode('one');
    } else if (quranRepeat === 'off') {
      setRepeatMode('off');
    }
    void playFile(item, surahQueue);
  };

  const handlePlayVerse = (verse: QuranVerse) => {
    if (!selectedChapter) return;
    const item = verseToPlayableItem(selectedChapter, verse, ayahReciterName, isArabic);
    if (!item) {
      pushToast(t.quran.ayahAudioUnavailable, 'error');
      return;
    }
    if (currentTrack?.uuid === item.uuid) {
      togglePlay();
      return;
    }
    if (quranRepeat === 'ayah') {
      setRepeatMode('one');
    } else if (quranRepeat === 'surah') {
      setRepeatMode('all');
    } else {
      setRepeatMode('off');
    }
    void playFile(item, ayahQueue);
  };

  const showActiveDeck = isPlayingFullSurah || isPlayingAyah;

  return (
    <div className="space-y-4 pb-8">
      {/* Header & Repeat Controls */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card space-y-3 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="accent-surface flex h-8 w-8 items-center justify-center rounded-xl">
                <BookOpen className="h-4 w-4" />
              </span>
              <h2 className="text-lg font-extrabold tracking-tight sm:text-xl">{t.quran.title}</h2>
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t.quran.subtitle}</p>
          </div>
          <span className="glass-pill inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold">
            <Mic className="h-3.5 w-3.5" />
            {t.quran.streamOnlyBadge}
          </span>
        </div>

        {/* Repeat & Playback Quick Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-900/5 pt-3 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
              {t.quran.repeatLabel}:
            </span>
            <button
              type="button"
              onClick={() => applyRepeatMode('off')}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                quranRepeat === 'off' && repeatMode === 'off'
                  ? 'accent-surface shadow-sm'
                  : 'glass-pill text-zinc-600 dark:text-zinc-300'
              }`}
            >
              {t.quran.repeatOff}
            </button>
            <button
              type="button"
              onClick={() => applyRepeatMode('ayah', 'ayah')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                quranRepeat === 'ayah'
                  ? 'accent-surface shadow-sm'
                  : 'glass-pill text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <Repeat1 className="h-3.5 w-3.5" />
              <span>{t.quran.repeatAyah}</span>
            </button>
            <button
              type="button"
              onClick={() => applyRepeatMode('surah')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                quranRepeat === 'surah'
                  ? 'accent-surface shadow-sm'
                  : 'glass-pill text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>{t.quran.repeatSurah}</span>
            </button>
          </div>

          {/* Mobile Panel Switcher */}
          <div className="glass-pill inline-flex p-0.5 lg:hidden">
            {(
              [
                { key: 'reciters', label: t.quran.recitersTab },
                { key: 'surahs', label: t.quran.surahsTab },
                { key: 'reader', label: t.quran.readerTab },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setMobilePanel(item.key)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  mobilePanel === item.key ? 'accent-surface shadow-sm' : 'text-zinc-500 dark:text-zinc-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </motion.div>

      {/* Active Quran Audio Controls Deck */}
      {showActiveDeck && currentTrack && (
        <div className="glass-card space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="accent-surface flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl">
                <Disc3 className={`h-5 w-5 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold">{currentTrack.title}</p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{currentTrack.author}</p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDisplayMode('car')}
                title={t.player.carModeBtn}
                className="glass-pill inline-flex h-9 w-9 items-center justify-center gap-1 text-[11px] font-bold sm:w-auto sm:px-3"
              >
                <Car className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.player.carModeBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('aod')}
                title={t.player.aodModeBtn}
                className="glass-pill inline-flex h-9 w-9 items-center justify-center gap-1 text-[11px] font-bold sm:w-auto sm:px-3"
              >
                <Moon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">AOD</span>
              </button>
              <button
                type="button"
                onClick={prev}
                aria-label="Previous"
                className="glass-pill flex h-9 w-9 items-center justify-center"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="accent-surface flex h-10 w-10 items-center justify-center rounded-full shadow-md"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next"
                className="glass-pill flex h-9 w-9 items-center justify-center"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>
          </div>

          <AudioSpectrumVisualizer bars={24} height={36} />

          <div className="grid gap-3 sm:grid-cols-[1fr_170px] sm:items-center">
            <div className="flex items-center gap-2.5" dir="ltr">
              <span className="w-10 text-end text-[11px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                {formatDuration(Math.floor(currentTime))}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(duration || 1, 1)}
                value={Math.min(currentTime, Math.max(duration || 1, 1))}
                onChange={(e) => seek(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-300 dark:bg-white/15"
                style={{ accentColor: 'var(--mdp-accent)' }}
              />
              <span className="w-10 text-[11px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                {formatDuration(Math.floor(duration || 0))}
              </span>
            </div>

            <div className="flex items-center gap-2" dir="ltr">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/10"
              >
                {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-300 dark:bg-white/15"
                style={{ accentColor: 'var(--mdp-accent)' }}
              />
            </div>
          </div>
        </div>
      )}

      {loadingInit ? (
        <div className="glass-card flex items-center justify-center gap-2 p-10 text-sm text-zinc-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>{t.common.loading}</span>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Column 1: Reciters List (MP3Quran) */}
          <div
            className={`glass-card flex flex-col gap-3 p-3.5 lg:col-span-3 ${
              mobilePanel === 'reciters' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <Mic className="h-3.5 w-3.5" />
              <span>{t.quran.recitersTab} ({filteredReciters.length})</span>
            </h3>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={reciterSearch}
                onChange={(e) => setReciterSearch(e.target.value)}
                placeholder={t.quran.searchReciter}
                className="glass-input w-full py-2 ps-8 pe-7 text-xs"
              />
              {reciterSearch && (
                <button
                  type="button"
                  onClick={() => setReciterSearch('')}
                  className="absolute top-1/2 end-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {selectedReciter && selectedReciter.moshaf.length > 1 && (
              <ModernSelect
                compact
                className="w-full"
                ariaLabel={t.quran.recitersTab}
                value={String(selectedMoshaf?.id ?? '')}
                onChange={(val) => setSelectedMoshafId(Number(val))}
                options={selectedReciter.moshaf.map((m) => ({
                  value: String(m.id),
                  label: `${m.name} (${m.surah_total})`,
                }))}
              />
            )}

            <div className="no-scrollbar max-h-[420px] space-y-1 overflow-y-auto">
              {filteredReciters.map((rec) => {
                const active = selectedReciter?.id === rec.id;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      setSelectedReciterId(rec.id);
                      setSelectedMoshafId(rec.moshaf[0]?.id ?? null);
                      setMobilePanel('surahs');
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-xs font-semibold transition ${
                      active
                        ? 'accent-surface shadow-sm'
                        : 'hover:bg-zinc-900/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className="truncate">{rec.name}</span>
                    <span className="shrink-0 text-[10px] opacity-70">
                      {rec.moshaf[0]?.surah_total || 114}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Column 2: 114 Surahs Selector */}
          <div
            className={`glass-card flex flex-col gap-3 p-3.5 lg:col-span-3 ${
              mobilePanel === 'surahs' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <BookOpen className="h-3.5 w-3.5" />
              <span>{t.quran.surahsTab} ({filteredChapters.length})</span>
            </h3>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={surahSearch}
                onChange={(e) => setSurahSearch(e.target.value)}
                placeholder={t.quran.searchSurah}
                className="glass-input w-full py-2 ps-8 pe-7 text-xs"
              />
              {surahSearch && (
                <button
                  type="button"
                  onClick={() => setSurahSearch('')}
                  className="absolute top-1/2 end-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="no-scrollbar max-h-[450px] space-y-1.5 overflow-y-auto">
              {filteredChapters.map((chap) => {
                const selected = selectedChapter?.id === chap.id;
                const surahAvailable = !availableSurahIds || availableSurahIds.has(chap.id);
                const fullSurahUuid =
                  selectedReciter && selectedMoshaf
                    ? `quran-surah-${selectedReciter.id}-${selectedMoshaf.id}-${chap.id}`
                    : '';
                const playingThisSurah = Boolean(currentTrack?.uuid === fullSurahUuid && isPlaying);

                return (
                  <div
                    key={chap.id}
                    className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition ${
                      selected
                        ? 'accent-pill-active ring-1 ring-[var(--mdp-accent)]/40'
                        : 'hover:bg-zinc-900/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChapterId(chap.id);
                        setAyahSearch('');
                        setMobilePanel('reader');
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
                    >
                      <span className="glass-pill flex h-7 w-7 shrink-0 items-center justify-center text-[11px] font-bold tabular-nums">
                        {chap.id}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">
                          {isArabic ? chap.name_arabic : chap.name_simple}
                        </p>
                        <p className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                          {chap.verses_count} {t.quran.ayahsCount}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={!surahAvailable}
                      onClick={() => handlePlayFullSurah(chap)}
                      title={t.quran.listenFullSurah}
                      aria-label={t.quran.listenFullSurah}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
                        !surahAvailable
                          ? 'cursor-not-allowed opacity-30'
                          : playingThisSurah
                            ? 'accent-surface shadow-sm'
                            : 'glass-pill hover:scale-105'
                      }`}
                    >
                      {playingThisSurah ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Column 3: Quran Text & Ayah Streaming Studio */}
          <div
            className={`glass-card flex flex-col gap-4 p-4 lg:col-span-6 ${
              mobilePanel === 'reader' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {selectedChapter && (
              <>
                <div className="glass-subcard flex flex-wrap items-center justify-between gap-3 p-3.5">
                  <div>
                    <h3 className="text-base font-extrabold">
                      {isArabic
                        ? `سورة ${selectedChapter.name_arabic}`
                        : `Surah ${selectedChapter.name_simple} (${selectedChapter.name_arabic})`}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {selectedReciter?.name} · {selectedChapter.verses_count} {t.quran.ayahsCount}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePlayFullSurah(selectedChapter)}
                    className="btn-primary text-xs"
                  >
                    {currentTrack?.uuid ===
                      `quran-surah-${selectedReciter?.id}-${selectedMoshaf?.id}-${selectedChapter.id}` &&
                    isPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>{t.quran.pauseSurah}</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>{t.quran.listenFullSurah}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Ayah Reciter + Verse Filter */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                      {t.quran.ayahReciterLabel}
                    </label>
                    <ModernSelect
                      compact
                      className="w-full"
                      ariaLabel={t.quran.ayahReciterLabel}
                      value={String(ayahReciterId)}
                      onChange={(val) => setAyahReciterId(Number(val))}
                      options={AYAH_RECITER_PRESETS.map((r) => ({
                        value: String(r.id),
                        label: isArabic ? r.nameAr : r.nameEn,
                      }))}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                      {t.quran.findAyahLabel}
                    </label>
                    <input
                      type="text"
                      value={ayahSearch}
                      onChange={(e) => setAyahSearch(e.target.value)}
                      placeholder={t.quran.findAyahPlaceholder}
                      className="glass-input w-full py-2 text-xs"
                    />
                  </div>
                </div>

                {/* Quran Verses Reader */}
                {loadingVerses ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t.common.loading}</span>
                  </div>
                ) : (
                  <div className="no-scrollbar max-h-[540px] space-y-2.5 overflow-y-auto pe-1">
                    {filteredVerses.map((v) => {
                      const active =
                        currentTrack?.provider === 'Quran.com' &&
                        currentTrack?.quality_label === v.verse_key;

                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => handlePlayVerse(v)}
                          className={`glass-subcard flex w-full flex-col gap-2 p-3.5 text-start transition ${
                            active
                              ? 'ring-2 ring-[var(--mdp-accent)]'
                              : 'hover:bg-white/60 dark:hover:bg-white/10'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="glass-pill px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
                              {v.verse_key}
                            </span>
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-full ${
                                active ? 'accent-surface' : 'glass-pill'
                              }`}
                            >
                              {active && isPlaying ? (
                                <Pause className="h-3.5 w-3.5" />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                            </span>
                          </div>
                          <p
                            dir="rtl"
                            className="text-right font-serif text-lg leading-[2.2] tracking-normal text-zinc-900 dark:text-zinc-50 sm:text-xl"
                          >
                            {v.text_uthmani}{' '}
                            <span className="mx-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-current px-1.5 text-xs font-bold opacity-70">
                              {v.verse_number}
                            </span>
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
