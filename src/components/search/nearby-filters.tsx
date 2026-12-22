"use client";
import { ChoiceChips, Field, SwitchRow } from "./fields";
import { useFilterNav } from "./use-filter-nav";

/** Filters of the walking analysis: region, gym on foot, location label, entorno and noise. */
export function NearbyFilters() {
  const { filter: f, update } = useFilterNav();
  return (
    <>
      <SwitchRow id="na-regiao" label="Na minha região" hint="De Lourdes ao Buritis, com os bairros internos e vizinhos." checked={f.naRegiao} onChange={(v) => update({ naRegiao: v })} />
      <Field label="Academia a pé" hint="Distância pelas ruas. Imóveis sem posição confiável ficam de fora.">
        <ChoiceChips value={f.academiaMax} options={[[300, "até 300 m"], [600, "até 600 m"], [900, "até 900 m"]]} onChange={(v) => update({ academiaMax: v })} />
        <div className="mt-2">
          <ChoiceChips value={f.academiaTipo ?? "todas"} options={[["todas", "Todas as academias"], ["rede", "Só de rede"]]} onChange={(v) => update({ academiaTipo: v === "rede" ? "rede" : undefined })} />
        </div>
        {f.academiaTipo === "rede" && <p className="mt-1.5 text-xs text-muted-foreground">Smart Fit, Contorno do Corpo, Pratique, Bluefit, Selfit, Bodytech e redes locais{f.academiaMax == null ? ", a até 600 m a pé" : ""}.</p>}
      </Field>
      <Field label="Localização (mínima)">
        <ChoiceChips value={f.localMin} options={[["excelente", "Excelente"], ["boa", "Boa ou melhor"], ["regular", "Regular ou melhor"]]} onChange={(v) => update({ localMin: v })} />
      </Field>
      <Field label="Distância mínima de vilas e favelas" hint="Em linha reta até o contorno que mais pesa, por proximidade e tamanho. Critério seu, não estatística de segurança.">
        <ChoiceChips value={f.vilaMin} options={[[200, "200 m"], [400, "400 m"], [700, "700 m"], [1000, "1 km"]]} onChange={(v) => update({ vilaMin: v })} />
      </Field>
      <SwitchRow id="sem-barulho" label="Esconder barulho alto" hint="Estimativa por tipo de via e andar. Sem dado, o imóvel continua na lista." checked={f.semBarulho} onChange={(v) => update({ semBarulho: v })} />
    </>
  );
}
