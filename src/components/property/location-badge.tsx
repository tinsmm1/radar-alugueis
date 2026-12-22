import { LOCATION_LABEL } from "@/domain/location-score";
import type { LocationLabel } from "@/domain/places";
import { cn } from "@/lib/utils";

const TONE: Record<LocationLabel, string> = {
  excelente: "bg-emerald-600 text-white ring-emerald-700/30",
  boa: "bg-teal-50 text-teal-800 ring-teal-300",
  regular: "bg-slate-100 text-slate-700 ring-slate-300",
  fraca: "bg-muted text-muted-foreground ring-border",
};
const pill = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap";

/** Label of the walking analysis. */
export function LocationBadge({ label, score, className }: { label: string | null; score: number | null; className?: string }) {
  if (!label) return null;
  const l = label as LocationLabel;
  return <span className={cn(pill, TONE[l], className)} title={score == null ? undefined : `Academia e comércio a pé, entorno, barulho e ônibus: ${score}/100`}>{LOCATION_LABEL[l]}</span>;
}
