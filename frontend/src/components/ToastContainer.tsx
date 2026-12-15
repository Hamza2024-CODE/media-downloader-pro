import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastContainer() {
  const { toasts, removeToast } = useApp();

  return (
    <div className="pointer-events-none fixed bottom-24 end-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 sm:bottom-6 sm:end-6">
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon =
            toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : Info;
          const borderAccent =
            toast.type === 'success'
              ? 'border-zinc-900/20 dark:border-white/30'
              : toast.type === 'error'
                ? 'border-rose-500/40'
                : 'border-zinc-900/15 dark:border-white/20';

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border bg-white/75 px-4 py-3 text-zinc-950 shadow-[0_14px_38px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:bg-black/60 dark:text-white dark:shadow-[0_16px_44px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.16)] ${borderAccent}`}
            >
              <Icon className="mt-0.5 h-5 w-5 shrink-0" />
              <p dir="auto" className="flex-1 text-sm font-medium">{toast.message}</p>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="rounded-lg p-1 opacity-70 transition hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
