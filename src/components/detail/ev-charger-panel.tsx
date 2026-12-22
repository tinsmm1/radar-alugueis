import { Zap } from "lucide-react";

/** Only when the listing states a charger or the preparation for one: silence is not shown. */
export function EvChargerPanel({ features }: { features: readonly string[] }) {
  const charger = features.includes("carregador_eletrico");
  if (!charger && !features.includes("preparo_carregador")) return null;
  return (
    <div className="flex gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-sm text-amber-950 ring-2 ring-amber-400/40 dark:bg-amber-950/30 dark:text-amber-100">
      <Zap className="mt-0.5 size-5 shrink-0 fill-amber-400 text-amber-600" />
      <div className="space-y-1">
        <p className="font-semibold">{charger ? "Tem carregador de carro elétrico" : "Preparado para carregador de carro elétrico"}</p>
        <p>
          {charger
            ? "O anúncio informa carregador de carro elétrico. Confirme com o anunciante se ele fica na vaga do imóvel, a potência e quem paga a energia."
            : "O anúncio informa preparo para carregador de carro elétrico (infraestrutura ou previsão). Confirme o que já está instalado e o que falta."}
        </p>
      </div>
    </div>
  );
}
