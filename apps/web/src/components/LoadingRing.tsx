export function LoadingRing({ label = 'Syncing your space...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-16">
      <div className="duozen-ring-pulse relative h-14 w-14 rounded-full bg-gradient-to-tr from-[#9d4edd] via-[#c77dff] to-[#ff79c6] p-[3px] shadow-[0_0_28px_rgba(157,78,221,0.45)]">
        <div className="h-full w-full rounded-full bg-[var(--dz-bg)]" />
      </div>
      <p className="text-sm font-medium text-[var(--dz-muted)]">{label}</p>
    </div>
  );
}
