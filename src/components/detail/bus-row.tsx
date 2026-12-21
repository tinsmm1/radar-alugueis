import { Bus } from "lucide-react";
import { busReading, type BusNear } from "@/domain/bus";
import { cn } from "@/lib/utils";

/** One line about bus stops for the nearby panel. `near` null = no data. */
export function BusRow({ near, className }: { near: BusNear | null; className?: string }) {
  const reading = busReading(near?.distanceM, near?.count600);
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border bg-card p-3", className)}>
      <Bus className={cn("mt-0.5 size-5 shrink-0", reading.within ? "text-positive" : "text-muted-foreground")} aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-medium">{reading.text}</p>
        {near && (
          <p className="text-xs text-muted-foreground">
            {near.name ? `Linhas no mais próximo: ${near.name}. ` : ""}Estimativa: linha reta mais 30%, não é rota medida. Fonte: Prefeitura de Belo Horizonte.
          </p>
        )}
      </div>
    </div>
  );
}
