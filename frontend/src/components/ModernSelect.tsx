import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, X } from 'lucide-react';

export interface ModernSelectOption {
  value: string;
  label: string;
}

interface ModernSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ModernSelectOption[];
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  compact?: boolean;
  icon?: React.ReactNode;
}

export function ModernSelect({
  value,
  onChange,
  options,
  label,
  ariaLabel,
  disabled = false,
  className = '',
  compact = false,
  icon,
}: ModernSelectProps) {
  const [open, setOpen] = useState(false);

  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || label}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-between gap-2 rounded-2xl border border-zinc-900/10 bg-white/65 text-start font-medium text-zinc-900 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] transition hover:bg-white/85 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-zinc-100 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] dark:hover:bg-white/[0.12] ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm'
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {icon}
          <span className="truncate">{selected?.label ?? value}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setOpen(false)}
                  className="fixed inset-0 bg-black/60 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="relative z-10 w-full max-w-md rounded-t-3xl border border-zinc-900/15 bg-white/85 p-5 backdrop-blur-2xl shadow-[0_24px_64px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.85)] dark:border-white/20 dark:bg-[#0d0d0d]/90 dark:shadow-[0_24px_64px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.15)] sm:rounded-3xl"
                >
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-300 dark:bg-white/20 sm:hidden" />
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-sm font-bold text-zinc-950 dark:text-white">
                      {label || ariaLabel || 'Select'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      className="rounded-xl p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pe-1">
                    {options.map((opt) => {
                      const active = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            onChange(opt.value);
                            setOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-start text-sm font-medium transition ${
                            active
                              ? 'bg-zinc-950 text-white shadow-sm dark:bg-white dark:text-zinc-950'
                              : 'bg-zinc-50 text-zinc-800 hover:bg-zinc-100 dark:bg-white/5 dark:text-zinc-200 dark:hover:bg-white/10'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          {active && <Check className="h-4 w-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
