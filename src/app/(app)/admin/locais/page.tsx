import Link from "next/link";
import { requireAuth } from "@/auth/session";
import { ActionButton } from "@/components/admin/action-button";
import { AddPlace, GymTierSelect, TestLocation } from "@/components/admin/place-forms";
import { Empty, Pill, ScrollTable, Section } from "@/components/admin/ui";
import { VilaAreas } from "@/components/admin/vila-areas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { gymTier } from "@/domain/gyms";
import { PLACE_KIND_LABEL, PLACE_KINDS } from "@/domain/places";
import { cn } from "@/lib/utils";
import { setPlaceHidden } from "@/server/actions/places";
import { getProfile } from "@/server/profile";
import { listPlaces, vilaAreas } from "@/server/queries/places";

export const metadata = { title: "Locais" };
export const dynamic = "force-dynamic";

const SOURCE: Record<string, string> = { "site-oficial": "Site oficial", totalpass: "TotalPass", wellhub: "Wellhub", osm: "OpenStreetMap", manual: "Adicionado por você" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PlacesPage({ searchParams }: PageProps<"/admin/locais">) {
  await requireAuth();
  const params = await searchParams;
  const kind = PLACE_KINDS.find((k) => k === one(params.tipo)) ?? "academia";
  const q = one(params.q).slice(0, 80);
  const [{ rows, counts, truncated }, vilas, { gymTiers }] = await Promise.all([listPlaces(kind, q), vilaAreas(), getProfile()]);
  return (
    <>
      <Section title="Testar localização" description="Veja a análise de qualquer endereço: academia e comércio a pé, entorno e barulho estimado.">
        <TestLocation />
      </Section>
      <Section title="Adicionar local" description="Faltou uma academia ou um mercado? Adicione aqui. O que você adiciona nunca é apagado pelas atualizações.">
        <AddPlace kind={kind} />
      </Section>
      <Section title="Locais cadastrados" description="Esconda os que fecharam ou estão errados: eles saem das distâncias e não voltam nas próximas atualizações. Nas academias, dá para mudar o peso de cada uma.">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {PLACE_KINDS.map((k) => (
            <Link key={k} href={`/admin/locais?tipo=${k}`} aria-current={k === kind ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-sm", k === kind ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
              {PLACE_KIND_LABEL[k]} <span className="opacity-70">{(counts[k] ?? 0).toLocaleString("pt-BR")}</span>
            </Link>
          ))}
          <form action="/admin/locais" className="flex gap-2 sm:ml-auto">
            <input type="hidden" name="tipo" value={kind} />
            <Input name="q" key={`${kind}|${q}`} defaultValue={q} placeholder="Nome, rede, rua ou bairro" aria-label="Buscar local" className="h-9 w-56" />
            <Button type="submit" variant="outline">Buscar</Button>
          </form>
        </div>
        {rows.length === 0 ? (
          <Empty>{q ? "Nenhum local encontrado nesta busca." : "Nenhum local deste tipo ainda. A próxima coleta carrega a base."}</Empty>
        ) : (
          <ScrollTable>
            <thead>
              <tr><th>Local</th><th>Endereço</th>{kind === "academia" && <th>Peso na nota</th>}<th>Origem</th><th className="text-right">Ações</th></tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className={cn(p.hidden && "opacity-60")}>
                  <td>
                    <p className="font-medium">{p.name}</p>
                    <div className="mt-1 flex flex-wrap gap-1">{p.brand && p.brand !== p.name && <Pill>{p.brand}</Pill>}{p.ref.startsWith("geo:") && <Pill>Posição estimada</Pill>}{p.hidden && <Pill tone="warn">Escondido</Pill>}</div>
                  </td>
                  <td className="text-xs">
                    <a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{p.address ?? "Ver no mapa"}</a>
                    {p.neighborhood && <p className="text-muted-foreground">{p.neighborhood}</p>}
                  </td>
                  {kind === "academia" && <td><GymTierSelect id={p.id} name={p.name} automatic={gymTier({ name: p.name, brand: p.brand })} chosen={gymTiers[p.ref] ?? null} /></td>}
                  <td className="text-xs">{SOURCE[p.source] ?? p.source}</td>
                  <td>
                    <div className="flex justify-end"><ActionButton action={setPlaceHidden.bind(null, p.id, !p.hidden)}>{p.hidden ? "Mostrar" : "Esconder"}</ActionButton></div>
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
        )}
        {truncated && <p className="mt-3 text-xs text-muted-foreground">Mostrando os primeiros {rows.length}. Use a busca para achar os demais.</p>}
      </Section>
      <Section title="Contornos do entorno" description="Vilas e favelas mapeadas pela PBH, usadas só para medir distância. Áreas pequenas pesam menos. Se um contorno não fizer sentido para você, ignore-o.">
        <VilaAreas areas={vilas} />
      </Section>
    </>
  );
}
