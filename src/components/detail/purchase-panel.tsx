import { brl } from "@/domain/money";
import { cashPurchase } from "@/domain/purchase";

/** Sidebar of the property page: asking price, price per m², monthly costs and the total to buy in cash. */
export function PurchasePanel({ priceCents, priceM2Cents, condoCents, iptuMonthlyCents }: { priceCents: number | null; priceM2Cents: number | null; condoCents: number | null; iptuMonthlyCents: number | null }) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Preço de venda</p>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">{priceCents == null ? "Não está à venda" : brl(priceCents)}</p>
        {priceM2Cents != null && <p className="text-sm text-muted-foreground">{brl(priceM2Cents)}/m²</p>}
      </div>
      <dl className="divide-y rounded-xl border text-sm">
        <div className="flex justify-between gap-3 px-3 py-2"><dt className="text-muted-foreground">Condomínio</dt><dd className="tabular-nums">{condoCents == null ? "Não informado" : `${brl(condoCents)}/mês`}</dd></div>
        <div className="flex justify-between gap-3 px-3 py-2"><dt className="text-muted-foreground">IPTU (mensal)</dt><dd className="tabular-nums">{iptuMonthlyCents == null ? "Não informado" : `${brl(iptuMonthlyCents)}/mês`}</dd></div>
        {priceCents != null && (
          <div className="flex justify-between gap-3 px-3 py-2 font-medium">
            <dt>
              Total à vista (estimativa)
              <a href="#custos" className="block text-[11px] font-normal text-primary hover:underline">com ITBI, escritura e registro</a>
            </dt>
            <dd className="tabular-nums">{brl(cashPurchase(priceCents).totalCents)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
