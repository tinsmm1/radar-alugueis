import { Dumbbell, MapPin, Pill, ShoppingCart, type LucideIcon } from "lucide-react";
import { distanceText } from "@/domain/distance";
import { PLACE_KIND_LABEL, WALK_LIMIT_M } from "@/domain/places";
import { NEAREST_KINDS, type Nearest, type NearestKind } from "@/domain/places-extras";
import { cn } from "@/lib/utils";

const ICON: Record<NearestKind, LucideIcon> = { academia: Dumbbell, supermercado: ShoppingCart, drogaria: Pill };
const NONE: Record<NearestKind, string> = { academia: "Nenhuma a até 3 km", supermercado: "Nenhum a até 3 km", drogaria: "Nenhuma a até 3 km" };

/** First lines of every card: the address, then the nearest gym, supermarket and drugstore by name with the metres on foot. */
export function AddressLine({ street, number, neighborhood, className }: { street: string | null | false; number: string | null; neighborhood: string | null; className?: string }) {
  const address = street ? [street, number].filter(Boolean).join(", ") : null;
  return (
    <p className={cn("flex items-start gap-1.5 text-sm font-medium", className)}>
      <MapPin className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0">{[address ?? "Rua não informada", neighborhood].filter(Boolean).join(" · ")}</span>
    </p>
  );
}

export function NearestPlaces({ nearest, large, className }: { nearest: Nearest | null; large?: boolean; className?: string }) {
  if (!nearest) return <p className={cn("text-xs text-muted-foreground", className)}>Distâncias a pé ainda não calculadas.</p>;
  return (
    <ul className={cn(large ? "grid gap-2 sm:grid-cols-3" : "space-y-1", className)} aria-label="Mais perto a pé">
      {NEAREST_KINDS.map((kind) => {
        const Icon = ICON[kind];
        const x = nearest[kind];
        const metres = x && `${x.about ? "cerca de " : ""}${distanceText(x.walkM)}`;
        const tone = x && x.walkM <= WALK_LIMIT_M ? "text-emerald-700" : "text-muted-foreground";
        if (large)
          return (
            <li key={kind} className="flex gap-2.5 rounded-xl border bg-card p-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{PLACE_KIND_LABEL[kind]}</p>
                <p className="text-sm font-semibold break-words">{x?.name ?? NONE[kind]}</p>
                {x && <p className={cn("text-sm font-semibold tabular-nums", tone)}>{metres} <span className="font-normal text-muted-foreground">({x.walkMin} min a pé)</span></p>}
                {kind === "academia" && nearest.rede && <p className="mt-1 text-xs text-muted-foreground">De rede: <b className="font-medium text-foreground">{nearest.rede.name}</b>, {nearest.rede.about ? "cerca de " : ""}{distanceText(nearest.rede.walkM)}</p>}
              </div>
            </li>
          );
        return (
          <li key={kind} className={cn("flex items-center gap-1.5 text-xs", kind === "academia" && nearest.rede && "flex-wrap")}>
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="sr-only">{PLACE_KIND_LABEL[kind]}: </span>
            <span className={cn("min-w-0 flex-1 truncate", !x && "text-muted-foreground")} title={x ? `${PLACE_KIND_LABEL[kind]}: ${x.name}` : undefined}>{x?.name ?? `${PLACE_KIND_LABEL[kind]}: ${NONE[kind].toLowerCase()}`}</span>
            {x && <span className={cn("shrink-0 font-semibold tabular-nums", tone)}>{metres}</span>}
            {kind === "academia" && nearest.rede && <span className="flex w-full items-center gap-1.5 pl-5 text-muted-foreground"><span className="min-w-0 flex-1 truncate" title={`Academia de rede: ${nearest.rede.name}`}>Rede: {nearest.rede.name}</span><span className="shrink-0 font-medium tabular-nums">{nearest.rede.about ? "cerca de " : ""}{distanceText(nearest.rede.walkM)}</span></span>}
          </li>
        );
      })}
    </ul>
  );
}
