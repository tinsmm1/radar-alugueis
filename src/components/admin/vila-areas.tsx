import { ActionButton } from "@/components/admin/action-button";
import { Empty, Pill, ScrollTable } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { setAreaIgnored } from "@/server/actions/places";
import type { VilaArea } from "@/server/places/around";

const hectares = (m2: number) => `${(m2 / 10_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ha`;

/** Outlines used by the entorno, with a switch to leave one out. */
export function VilaAreas({ areas }: { areas: VilaArea[] }) {
  if (!areas.length) return <Empty>Os contornos são carregados na próxima coleta.</Empty>;
  return (
    <div className="max-h-[28rem] overflow-y-auto">
      <ScrollTable>
        <thead>
          <tr><th>Área</th><th>Tamanho</th><th className="text-right">Ações</th></tr>
        </thead>
        <tbody>
          {areas.map((a) => (
            <tr key={a.id} className={cn(a.ignored && "opacity-60")}>
              <td>
                <p className="font-medium">{a.name}</p>
                {a.group && <p className="text-xs text-muted-foreground">{a.group}</p>}
                {a.ignored && <Pill tone="warn" className="mt-1">Ignorada</Pill>}
              </td>
              <td className="text-xs">{a.size}, {hectares(a.areaM2)}{a.group && " no conjunto"}</td>
              <td><div className="flex justify-end"><ActionButton action={setAreaIgnored.bind(null, a.id, !a.ignored)}>{a.ignored ? "Voltar a contar" : "Ignorar"}</ActionButton></div></td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
    </div>
  );
}
