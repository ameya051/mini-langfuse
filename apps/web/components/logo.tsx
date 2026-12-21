import { cn } from "@/lib/utils";

/** Wordmark: a small trace tree glyph plus the name. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
        <rect x="3" y="4" width="12" height="3" rx="1.5" fill="var(--type-span)" />
        <rect x="7" y="10.5" width="14" height="3" rx="1.5" fill="var(--type-generation)" />
        <rect x="7" y="17" width="7" height="3" rx="1.5" fill="var(--type-event)" />
      </svg>
      mini-langfuse
    </span>
  );
}
