import Link from "next/link";
import { TrendingDown } from "lucide-react";
import { dropsTitle, dropTitle } from "@/domain/price-follow";
import { followedDrops } from "@/server/follow/queries";
import { DismissBanner } from "./dismiss-banner";

/** Top of the home page while there are price drops of followed homes he has not seen. */
export async function PriceDropBanner() {
  const drops = (await followedDrops(500)).filter((d) => d.unseen && !d.payload.dismissed);
  if (!drops.length) return null;
  return (
    <section aria-label="Quedas de preço" className="flex items-start gap-3 rounded-xl border border-emerald-600/40 bg-emerald-50 p-3 text-sm text-emerald-950">
      <TrendingDown className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">{dropsTitle(drops.length)}</p>
        <ul className="space-y-0.5">
          {drops.slice(0, 3).map((d) => <li key={d.id}><Link href={`/imovel/${d.propertyId}?modo=compra`} className="hover:underline">{dropTitle(d.payload, d)}</Link></li>)}
        </ul>
        <Link href="/meus-imoveis?baixou=1" className="inline-block font-medium text-emerald-800 hover:underline">Ver todos que baixaram</Link>
      </div>
      <DismissBanner ids={drops.map((d) => d.id)} />
    </section>
  );
}
