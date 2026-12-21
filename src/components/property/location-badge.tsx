import { Dumbbell } from "lucide-react";
import { distanceText } from "@/domain/distance";
import { LOCATION_LABEL } from "@/domain/location-score";
import { WALK_LIMIT_M, type LocationLabel } from "@/domain/places";
import { cn } from "@/lib/utils";

const TONE: Record<LocationLabel, string> = {
  excelente: "bg-emerald-600 text-white ring-emerald-700/30",
  boa: "bg-teal-50 text-teal-800 ring-teal-300",
  regular: "bg-slate-100 text-slate-700 ring-slate-300",
  fraca: "bg-muted text-muted-foreground ring-border",
};
const pill = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap";

/** Compact walking summary for cards: location label and distance to the nearest gym. */
export function LocationBadge({ label, score, gymWalkM, className }: { label: string | null; score: number | null; gymWalkM: number | null; className?: string }) {
  if (!label && gymWalkM == null) return null;
  const l = label as LocationLabel | null;
  return (
    <>
      {l && <span className={cn(pill, TONE[l], className)} title={score == null ? undefined : `Academia e comércio a pé, entorno, barulho e ônibus: ${score}/100`}>{LOCATION_LABEL[l]}</span>}
      {gymWalkM != null && (
        <span className={cn(pill, gymWalkM <= WALK_LIMIT_M ? "bg-orange-50 text-orange-800 ring-orange-300" : "bg-muted text-muted-foreground ring-border")} title="Academia mais próxima, a pé">
          <Dumbbell className="size-3" aria-hidden />
          {distanceText(gymWalkM)}
        </span>
      )}
    </>
  );
}
