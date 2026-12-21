"use client";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Editable 1 to 5 stars; tapping the current value clears it. */
export function RatingInput({ value, onChange, disabled, label = "Nota" }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean; label?: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={disabled} onClick={() => onChange(value === n ? null : n)} aria-pressed={value === n} aria-label={`${n} de 5`} className="rounded p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          <Star className={cn("size-5 text-muted-foreground/50", value != null && n <= value && "fill-amber-400 text-amber-500")} />
        </button>
      ))}
    </div>
  );
}

export function RatingBadge({ value, className }: { value: number | null; className?: string }) {
  if (value == null) return null;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", className)} title="Sua nota">
      <Star className="size-3.5 fill-amber-400 text-amber-500" aria-hidden />
      {value}<span className="sr-only"> de 5</span>
    </span>
  );
}
