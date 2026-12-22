import Link from "next/link";
import { CalendarDays, ListChecks } from "lucide-react";
import { requireAuth } from "@/auth/session";
import { CheckReminder } from "@/components/follow/check-reminder";
import { Board } from "@/components/tracking/board";
import { TrackFavorites } from "@/components/tracking/track-favorites";
import { Button } from "@/components/ui/button";
import { SEARCH_PATH } from "@/domain/filters";
import { isStage } from "@/domain/tracking";
import { boardItems, untrackedFavorites } from "@/server/tracking/queries";

export const metadata = { title: "Meus imóveis" };
export const dynamic = "force-dynamic";

export default async function MyPropertiesPage({ searchParams }: PageProps<"/meus-imoveis">) {
  await requireAuth();
  const [{ etapa, baixou }, items, waiting] = await Promise.all([searchParams, boardItems(), untrackedFavorites()]);
  const stage = isStage(etapa) ? etapa : null;
  return (
    <div className="mx-auto max-w-[1700px] space-y-4 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Meus imóveis</h1>
          <p className="text-sm text-muted-foreground">Do primeiro olhar à proposta. Marque vários para comparar ou mandar para o corretor.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <TrackFavorites count={waiting} />
          <Button asChild variant="outline" className="h-9"><Link href="/agenda"><CalendarDays /> Agenda de visitas</Link></Button>
        </div>
      </div>
      <CheckReminder />
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-16 text-center">
          <ListChecks className="size-10 text-muted-foreground" />
          <h2 className="font-semibold">Nenhum imóvel acompanhado ainda</h2>
          <p className="max-w-md text-sm text-muted-foreground">Toque no coração de um imóvel na busca ou escolha uma etapa na página dele: ele aparece aqui em &ldquo;Em análise&rdquo;.</p>
          <Button asChild><Link href={SEARCH_PATH}>Ir para a busca</Link></Button>
        </div>
      ) : (
        // A new stage in the URL opens its tab even when the page is already mounted.
        <Board key={`${stage ?? ""}${baixou ?? ""}`} items={items} now={new Date()} initialStage={stage} dropped={baixou === "1"} />
      )}
    </div>
  );
}
