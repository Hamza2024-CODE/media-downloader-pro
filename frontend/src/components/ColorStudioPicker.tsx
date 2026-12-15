import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import { ACCENT_PRESETS, PaletteSlot, TRIO_PRESETS, useApp } from '../context/AppContext';

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { h: 190, s: 85, v: 83 };
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : Math.round((d / max) * 100);
  const v = Math.round(max * 100);
  return { h, s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const vn = Math.max(0, Math.min(100, v)) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = vn - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const STUDIO_SWATCHES = [
  ...ACCENT_PRESETS,
  { id: 'indigo', label: 'Indigo', hex: '#6366f1', swatch: '#6366f1' },
  { id: 'teal', label: 'Teal', hex: '#14b8a6', swatch: '#14b8a6' },
  { id: 'obsidian', label: 'Obsidian', hex: '#0c1836', swatch: '#0c1836' },
  { id: 'plum', label: 'Plum', hex: '#230b2e', swatch: '#230b2e' },
  { id: 'forest', label: 'Forest', hex: '#06261d', swatch: '#06261d' },
];

export function ColorStudioPicker({ compact = false }: { compact?: boolean }) {
  const { t, theme, palette, setPaletteColor, applyTrioPreset, resetAccentColor } = useApp();
  const svBoxRef = useRef<HTMLDivElement | null>(null);
  const [activeSlot, setActiveSlot] = useState<PaletteSlot>('primary');

  const slotToken = palette[activeSlot];
  const fallbackSlotHex =
    activeSlot === 'primary' ? '#06b6d4' : activeSlot === 'secondary' ? '#8b5cf6' : '#0c1836';
  const resolvedSlotHex = slotToken === 'mono' ? fallbackSlotHex : slotToken;

  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() => hexToHsv(resolvedSlotHex));
  const [hexDraft, setHexDraft] = useState<string>(resolvedSlotHex.toUpperCase());

  useEffect(() => {
    if (slotToken !== 'mono') {
      setHsv(hexToHsv(slotToken));
      setHexDraft(slotToken.toUpperCase());
    } else {
      setHexDraft('MONO');
    }
  }, [activeSlot, slotToken]);

  const hueHex = useMemo(() => hsvToHex(hsv.h, 100, 100), [hsv.h]);

  const slotDotColor = (slot: PaletteSlot): string => {
    const v = palette[slot];
    if (v !== 'mono') return v;
    if (slot === 'primary') return theme === 'dark' ? '#ffffff' : '#09090b';
    if (slot === 'secondary') return '#71717a';
    return '#141418';
  };

  const updateFromHsv = useCallback(
    (nextHsv: { h: number; s: number; v: number }) => {
      setHsv(nextHsv);
      const hex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
      setHexDraft(hex.toUpperCase());
      setPaletteColor(activeSlot, hex);
    },
    [activeSlot, setPaletteColor],
  );

  const handleSvPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = svBoxRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const s = Math.round(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * 100);
      const v = Math.round((1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))) * 100);
      updateFromHsv({ h: hsv.h, s, v });
    },
    [hsv.h, updateFromHsv],
  );

  const slots: Array<{ id: PaletteSlot; label: string }> = [
    { id: 'primary', label: t.settings.colorSlotPrimary },
    { id: 'secondary', label: t.settings.colorSlotSecondary },
    { id: 'surface', label: t.settings.colorSlotSurface },
  ];

  return (
    <div className="space-y-3.5">
      {/* 3-Color Trio Combos */}
      <div>
        <p className="mb-1.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">{t.settings.colorTrios}</p>
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
          {TRIO_PRESETS.map((trio) => {
            const isMatch =
              palette.primary.toLowerCase() === trio.palette.primary.toLowerCase() &&
              palette.secondary.toLowerCase() === trio.palette.secondary.toLowerCase() &&
              palette.surface.toLowerCase() === trio.palette.surface.toLowerCase();
            return (
              <button
                key={trio.id}
                type="button"
                onClick={() => applyTrioPreset(trio.palette)}
                title={trio.label}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  isMatch
                    ? 'border-zinc-950 bg-zinc-950/10 dark:border-white dark:bg-white/15'
                    : 'border-zinc-900/10 bg-white/40 hover:bg-white/70 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <span className="flex -space-x-1 rtl:space-x-reverse">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/70"
                    style={{ backgroundColor: trio.palette.primary === 'mono' ? '#ffffff' : trio.palette.primary }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/70"
                    style={{ backgroundColor: trio.palette.secondary === 'mono' ? '#71717a' : trio.palette.secondary }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/70"
                    style={{ backgroundColor: trio.palette.surface === 'mono' ? '#121216' : trio.palette.surface }}
                  />
                </span>
                <span>{trio.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-Color Slot Selector */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-zinc-900/10 bg-zinc-100/80 p-1 dark:border-white/10 dark:bg-white/5">
        {slots.map((s) => {
          const active = activeSlot === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveSlot(s.id)}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold transition ${
                active
                  ? 'bg-white text-zinc-950 shadow-sm dark:bg-white/15 dark:text-white'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
              }`}
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full border border-black/20 dark:border-white/40"
                style={{ backgroundColor: slotDotColor(s.id) }}
              />
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </div>

      {/* 2D Saturation / Brightness Spectrum Area */}
      <div
        ref={svBoxRef}
        dir="ltr"
        role="slider"
        aria-label="Color Saturation and Brightness"
        aria-valuetext={hexDraft}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          handleSvPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1 || e.pointerType === 'touch') {
            handleSvPointer(e.clientX, e.clientY);
          }
        }}
        className={`relative w-full cursor-crosshair touch-none overflow-hidden rounded-2xl border border-zinc-900/15 shadow-inner dark:border-white/15 ${
          compact ? 'h-32' : 'h-40'
        }`}
        style={{ backgroundColor: hueHex }}
      >
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to right, #ffffff, rgba(255,255,255,0))' }}
        />
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to top, #000000, rgba(0,0,0,0))' }}
        />
        <span
          className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.45),0_4px_10px_rgba(0,0,0,0.4)]"
          style={{
            left: `${hsv.s}%`,
            top: `${100 - hsv.v}%`,
            backgroundColor: hsvToHex(hsv.h, hsv.s, hsv.v),
          }}
        />
      </div>

      {/* Rainbow Hue Bar */}
      <div dir="ltr">
        <input
          type="range"
          min={0}
          max={359}
          value={hsv.h}
          aria-label="Hue"
          onChange={(e) => updateFromHsv({ ...hsv, h: Number(e.target.value) })}
          className="hue-slider h-3.5 w-full cursor-pointer appearance-none rounded-full border border-zinc-900/15 dark:border-white/20"
          style={{
            background:
              'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
          }}
        />
      </div>

      {/* Live Hex Code Input + Reset */}
      <div className="flex items-center gap-2">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-900/15 shadow-sm dark:border-white/20"
          style={{ backgroundColor: slotDotColor(activeSlot) }}
        >
          <Palette className="h-4 w-4 text-white mix-blend-difference" />
        </div>
        <input
          type="text"
          dir="ltr"
          maxLength={7}
          value={hexDraft}
          onChange={(e) => {
            const raw = e.target.value.trim();
            setHexDraft(raw.toUpperCase());
            const normalized = raw.startsWith('#') ? raw : `#${raw}`;
            if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
              setHsv(hexToHsv(normalized));
              setPaletteColor(activeSlot, normalized.toLowerCase());
            }
          }}
          aria-label="Hex color code"
          className="glass-input min-w-0 flex-1 py-1.5 font-mono text-xs font-bold uppercase tracking-wider"
        />
        <button type="button" onClick={resetAccentColor} className="btn-secondary shrink-0 px-3 py-1.5 text-xs">
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{t.settings.colorReset}</span>
        </button>
      </div>

      {/* Swatches for Active Slot */}
      <div className="grid grid-cols-6 gap-2">
        {STUDIO_SWATCHES.map((preset) => {
          const selected = palette[activeSlot].toLowerCase() === preset.hex.toLowerCase();
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => setPaletteColor(activeSlot, preset.hex)}
              title={preset.hex === 'mono' ? t.settings.colorMono : preset.label}
              className={`relative flex h-8 w-full items-center justify-center rounded-xl border transition hover:scale-105 ${
                selected
                  ? 'border-zinc-950 ring-2 ring-zinc-950/30 dark:border-white dark:ring-white/40'
                  : 'border-zinc-900/15 dark:border-white/15'
              }`}
              style={
                preset.hex === 'mono'
                  ? { background: 'linear-gradient(135deg, #09090b 50%, #ffffff 50%)' }
                  : { backgroundColor: preset.swatch }
              }
            >
              {selected && (
                <Check
                  className="h-3.5 w-3.5 drop-shadow"
                  style={{ color: preset.hex === 'mono' ? '#06b6d4' : '#ffffff' }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Mini Hero Card Live 3-Color Preview */}
      <div
        className="space-y-2 rounded-2xl border p-3.5 transition-all"
        style={{
          background:
            'linear-gradient(135deg, var(--mdp-hero), color-mix(in srgb, var(--mdp-secondary) 24%, var(--mdp-hero)))',
          color: 'var(--mdp-hero-fg)',
          borderColor: 'var(--mdp-hero-border)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
            style={{ backgroundColor: 'var(--mdp-hero-pill)', color: 'var(--mdp-hero-fg)' }}
          >
            Studio Preview
          </span>
          <span
            className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
            style={{ backgroundColor: 'var(--mdp-secondary)', color: 'var(--mdp-secondary-fg)' }}
          >
            {t.settings.colorSlotSecondary}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full w-3/4 rounded-full"
              style={{ background: 'linear-gradient(90deg, var(--mdp-accent), var(--mdp-secondary))' }}
            />
          </div>
          <span className="accent-surface rounded-xl px-3 py-1 text-[11px] font-bold shadow-sm">
            {t.settings.colorSlotPrimary}
          </span>
        </div>
      </div>
    </div>
  );
}
