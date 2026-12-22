import Link from "next/link";
import { Photo } from "@/components/property/photo";
import { brl, m2 } from "@/domain/money";
import { changeOf, placeName } from "@/domain/price-follow";
import { cn } from "@/lib/utils";
import { followedDrops } from "@/server/follow/queries";
import { UnseenDropBadge } from "./price-line";

/** Home page section "Baixaram de preço": followed homes with a drop in the last 60 days, newest first. */
export async function PriceDrops({ limit = 8, className }: { limit?: number; className?: string }) {
  const drops = await followedDrops(limit);
  if (!drops.length) return null;
  return (
    <section aria-labelledby="price-drops" className={cn("space-y-3", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="price-drops" className="text-base font-semibold">Baixaram de preço</h2>
        <Link href="/meus-imoveis?baixou=1" className="text-sm font-medium text-primary hover:underline">Ver todos</Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {drops.map(({ payload: d, ...h }) => {
          const total = changeOf(d.startCents, d.priceCents);
          return (
            <li key={h.id}>
              <Link href={`/imovel/${h.propertyId}?modo=compra`} className="block overflow-hidden rounded-xl border bg-card shadow-xs hover:border-primary/40">
                <div className="relative">
                  <Photo src={h.photo} alt="" className="aspect-[16/9] w-full" />
                  {h.unseen && <UnseenDropBadge cents={d.oldCents - d.priceCents} className="absolute top-2 left-2" />}
                </div>
                <div className="space-y-1 p-3">
                  <p className="flex flex-wrap items-baseline gap-x-2"><b>{brl(d.priceCents)}</b><s className="text-xs text-muted-foreground">{brl(d.oldCents)}</s></p>
                  <p className="text-xs font-medium text-emerald-700">Baixou {brl(d.oldCents - d.priceCents)}{total && total.cents < 0 && d.startCents !== d.oldCents && `, ${brl(-total.cents)} desde que você acompanha`}</p>
                  <p className="truncate text-sm">{placeName(h)}</p>
                  <p className="text-xs text-muted-foreground">{[h.areaM2 != null && m2(h.areaM2), h.bedrooms != null && `${h.bedrooms} quartos`, d.priceM2Cents != null && `${brl(d.priceM2Cents)}/m²`].filter(Boolean).join(" · ")}</p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
