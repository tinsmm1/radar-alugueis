import { normalizeText } from "./text";
import type { Condition } from "./tracking";

/**
 * Signs of a new, renovated or to-be-renovated home in the listing text. Conservative: the word
 * must qualify the apartment or its building, a negation cancels it, and doubt means null
 * (unknown, never "conservado").
 */
const HOME = "(apartamento|apto|imovel|unidade|cobertura)";
const BUILDING = "(predio|edificio|empreendimento)";

/** "não precisa de reforma", "sem necessidade de reforma", "não é novo": the statement is removed before reading. */
const NEGATED = /\b(nao|sem|nunca|nem) (\w+ ){0,3}?(reformas?|reformar|reformad[oa]|obras?|nov[oa]|lancamento)\b/g;
const NOT_RENOVATED = /\bnao (foi |esta |e )?reformad[oa]\b/;
const TO_RENOVATE = /\b((precis\w+|necessit\w+|carece\w*) (de |ser )?(uma )?(boa |pequena )?(reform\w+|modernizacao)|(ideal|perfeito|otimo) para (reformar|reforma)|para reformar)\b/;

/** What may follow "novo" when it closes the statement; "novo horizonte" or "nova suica" are names. */
const END = "(?= *$| (com|em|no|na|de|e|a|para|pronto|nunca|entregue|localizad|situad|[0-9]))";
const NEW = [
  new RegExp(`\\b${HOME} (totalmente |todo |super )?nov[oa]\\b${END}`),
  new RegExp(`\\b${BUILDING} (super )?novo\\b${END}`),
  /\b(nunca (foi )?habitad[oa]|primeir[oa] (moradia|morador|ocupacao|habitacao)|recem (construid|entregue)\w*|imovel na planta|apartamento na planta)\b/,
];
const RENOVATED = [
  new RegExp(`\\b${HOME} (todo |toda |totalmente |completamente |recem |lindamente |muito bem |inteiramente ){0,2}reformad[oa]\\b`),
  /\b(todo|toda|totalmente|completamente|inteiramente|recem) reformad[oa]\b/,
  /\breforma (completa|total)\b/,
];
/** "banheiro totalmente reformado", "prédio recém reformado": a room or the building, not the home. */
const PARTIAL = /\b(banheiros?|cozinha|predio|edificio|fachada|portaria|pisos?|hall|lavabo|suites?|condominio|lazer|areas comuns|elevador(es)?)( \w+){0,2} reformad[oa]s?\b/g;

export function detectCondition(...texts: Array<string | null | undefined>): Condition | null {
  // Sentences are read one by one: normalising drops the punctuation that separates statements.
  const parts = texts.flatMap((t) => (t ?? "").split(/[.,;!?\n•|()]+| [-–] /)).map(normalizeText).filter(Boolean);
  const found = new Set<Condition>();
  for (const raw of parts) {
    if (NOT_RENOVATED.test(raw)) continue;
    const text = raw.replace(/\bnunca (foi )?habitad[oa]\b/g, "recem entregue").replace(NEGATED, " # ").replace(PARTIAL, " # ");
    if (TO_RENOVATE.test(text)) found.add("precisa_reforma");
    else if (NEW.some((r) => r.test(text))) found.add("novo");
    else if (RENOVATED.some((r) => r.test(text))) found.add("reformado");
  }
  // Contradicting statements: impossible to tell.
  return found.size === 1 ? [...found][0] : null;
}
