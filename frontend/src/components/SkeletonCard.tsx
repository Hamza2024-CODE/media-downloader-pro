export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <div className="glass-card animate-pulse p-5">
      <div className="mb-4 h-5 w-1/3 rounded-lg bg-zinc-900/10 dark:bg-white/10" />
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-4 w-full rounded-lg bg-zinc-900/10 dark:bg-white/10" />
        ))}
      </div>
    </div>
  );
}
