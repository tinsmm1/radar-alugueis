"use client";
import Link from "next/link";
import { CalendarClock, CalendarPlus, Dumbbell, MapPin, Send } from "lucide-react";
import { useState } from "react";
import { PriceLine, UnseenDropBadge } from "@/components/follow/price-line";
import { DemoBadge, GradeBadge, ParkingBadge } from "@/components/property/badges";
import { Photo } from "@/components/property/photo";
import { Button } from "@/components/ui/button";
import type { BoardItem } from "@/domain/board";
import { STATUS_LABEL, type ListingStatus } from "@/domain/lifecycle";
import { brl, m2, meters } from "@/domain/money";
import { WALK_LIMIT_M } from "@/domain/places";
import { CONDITION_LABEL, isLargeArea } from "@/domain/tracking";
import { formatVisit, isOverdue } from "@/domain/visits";
import { cn } from "@/lib/utils";
import { RatingBadge } from "./rating-stars";
import { ScheduleDialog } from "./schedule-dialog";
import { StageMenu } from "./stage-menu";

const chip = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ring-border";

export function BoardCard({ item: i, selected, onSelect, now }: { item: BoardItem; selected: boolean; onSelect: (on: boolean) => void; now: Date }) {
  const [scheduling, setScheduling] = useState(false);
  const late = i.nextVisit != null && isOverdue(i.nextVisit.at, now);
  return (
    <article className={cn("relative overflow-hidden rounded-xl border bg-card shadow-xs", selected && "border-primary ring-2 ring-primary/30")}>
      <div className="relative">
        <Link href={`/imovel/${i.id}`} aria-label={i.title} tabIndex={-1}><Photo src={i.photo} alt="" className="aspect-[16/9] w-full" /></Link>
        <label className="absolute top-2 left-2 inline-flex size-9 cursor-pointer items-center justify-center rounded-lg bg-white/95 shadow-sm">
          <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={`Selecionar ${i.title}`} className="size-5 accent-primary" />
        </label>
        <UnseenDropBadge cents={i.follow?.unseenDropCents} className="absolute bottom-2 left-2" />
        {i.isDemo && <DemoBadge className="absolute right-2 bottom-2 bg-white/95" />}
        {i.status !== "ativo" && <span className="absolute top-2 right-2 rounded-full bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-white">{STATUS_LABEL[i.status as ListingStatus] ?? i.status}</span>}
      </div>
      <div className="space-y-2 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-base font-semibold">{i.salePriceCents == null ? "Preço não informado" : brl(i.salePriceCents)}</p>
          {i.salePriceM2Cents != null && <span className="text-xs text-muted-foreground">{brl(i.salePriceM2Cents)}/m²</span>}
        </div>
        {i.follow && <PriceLine follow={i.follow} now={now} />}
        <Link href={`/imovel/${i.id}`} className="line-clamp-2 block text-sm font-medium hover:text-primary">{i.title}</Link>
        <p className="text-xs text-muted-foreground">{[!i.addressHidden && i.street, i.neighborhood, i.regional && `Regional ${i.regional}`].filter(Boolean).join(" · ") || "Bairro não informado"}</p>
        <div className="flex flex-wrap gap-1">
          <GradeBadge score={i.evalScore} />
          {i.areaM2 != null && <span className={cn(chip, isLargeArea(i.areaM2) && "bg-emerald-600 text-white ring-emerald-700/30")}>{m2(i.areaM2)}{isLargeArea(i.areaM2) && " · grande"}</span>}
          {i.bedrooms != null && <span className={cn(chip, i.bedrooms >= 3 && "bg-emerald-50 text-emerald-800 ring-emerald-200")}>{i.bedrooms} {i.bedrooms === 1 ? "quarto" : "quartos"}</span>}
          {i.gymWalkM != null && (
            <span className={cn(chip, i.gymWalkM <= WALK_LIMIT_M && "bg-emerald-50 text-emerald-800 ring-emerald-200")} title={`${i.gymName ?? "Academia mais próxima"}${i.approximate ? " (posição aproximada)" : ""}`}>
              <Dumbbell className="size-3" aria-hidden />{i.approximate ? "cerca de " : ""}{meters(i.gymWalkM)}<span className="sr-only"> a pé até a academia</span>
            </span>
          )}
          {i.locationLabel && <span className={chip}><MapPin className="size-3" aria-hidden />Localização {i.locationLabel}</span>}
          <ParkingBadge parking={i.parking} />
          {i.condition && <span className={cn(chip, i.condition === "precisa_reforma" && "bg-amber-50 text-amber-800 ring-amber-200")}>{CONDITION_LABEL[i.condition]}</span>}
          {i.sentToBrokerAt && <span className={chip} title={`Enviado ao corretor em ${formatVisit(i.sentToBrokerAt, now)}`}><Send className="size-3" aria-hidden />Enviado</span>}
          <RatingBadge value={i.rating} className="px-1" />
        </div>
        {i.nextVisit && <p className={cn("flex items-center gap-1 text-xs font-medium", late ? "text-amber-700" : "text-primary")}><CalendarClock className="size-3.5 shrink-0" aria-hidden />{late ? "Você foi? " : ""}{formatVisit(i.nextVisit.at, now)}</p>}
        {i.stage === "descartado" && i.discardReason && <p className="line-clamp-2 text-xs text-muted-foreground">Motivo: {i.discardReason}</p>}
        {i.note && <p className="line-clamp-2 text-xs text-muted-foreground">{i.note}</p>}
        <div className="flex items-center gap-1.5 border-t pt-2">
          <StageMenu propertyId={i.id} title={i.title} stage={i.stage} hasVisit={i.nextVisit != null} className="h-8 flex-1 justify-between" />
          {late ? (
            <Button asChild variant="outline" size="sm" className="h-8"><Link href="/agenda">Responder</Link></Button>
          ) : (
            <Button type="button" variant="outline" size="icon" onClick={() => setScheduling(true)} aria-label="Agendar ou remarcar visita" title={i.nextVisit ? "Remarcar visita" : "Agendar visita"}><CalendarPlus /></Button>
          )}
        </div>
      </div>
      <ScheduleDialog open={scheduling} onOpenChange={setScheduling} propertyId={i.id} title={i.title} visit={i.nextVisit ?? undefined} />
    </article>
  );
}
