import { normalizeText } from "./text";

/** The only homes the Radar deals with: apartments, penthouses and garden apartments, always for sale. */
export const PROPERTY_TYPES = ["apartamento", "cobertura", "area_privativa"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const TYPE_LABEL: Record<PropertyType, string> = { apartamento: "Apartamento", cobertura: "Cobertura", area_privativa: "Área privativa" };

/** Labels of types that are no longer collected: a favourite kept from before may still have one. */
const OLD_LABEL: Record<string, string> = { casa: "Casa", loft: "Loft", kitnet: "Kitnet/studio", duplex: "Duplex", casa_condominio: "Casa em condomínio" };

export function typeLabel(type: string | null | undefined, fallback = "Imóvel"): string {
  return type ? (TYPE_LABEL[type as PropertyType] ?? OLD_LABEL[type] ?? fallback) : fallback;
}

/** `reason` is the counted motive shown with the run ("tipo não aceito: casa"). */
export type TypeVerdict = { ok: true; type: PropertyType | null } | { ok: false; reason: string };

type Kind = PropertyType | "casa" | "kitnet, flat ou studio" | "loft" | "comercial ou terreno";
const isAllowed = (k: Kind): k is PropertyType => (PROPERTY_TYPES as readonly string[]).includes(k);

/** Unit types of ZAP/Viva Real and VRSync ("Residential / Village House"), which are not free text. */
const UNIT: Array<[RegExp, Kind]> = [
  [/\bpenthouse\b/, "cobertura"],
  [/\b(kitnet|studio|flat)\b/, "kitnet, flat ou studio"],
  [/\bloft\b/, "loft"],
  [/\b(home|house|sobrado|condominium|condo|two story house|village house)\b/, "casa"],
  [/\b(apartment|apartamento)\b/, "apartamento"],
  [/\b(commercial|comercial|office|business|store|warehouse|shed|deposit|land|lot|allotment|farm|ranch|building|hotel|parking|industrial|agricultural)\b/, "comercial ou terreno"],
];

/** "casa de máquinas" is part of a building; "120 m² de área privativa" is a measure, not a type. */
const NOISE = /\bcasa de (maquinas?|gas|bombas?)\b|\b\d+ (m|m2|mts|metros)( quadrados)?( de)? area privativa\b|\barea privativa( total)?( de)? \d+\b/g;
const APARTMENT = /\b(apartamentos?|apto|aptos|apt|ap)\b/;
const COMPACT = /\b(kitnets?|kitinetes?|quitinetes?|studios?|estudios?|conjugados?|flats?)\b/;
/** The compact type qualifies the apartment itself ("apartamento tipo studio"), not a landmark nearby. */
const COMPACT_APARTMENT = /\b(apartamento|apto|apt|ap)( (tipo|estilo|em estilo|modelo))? (kitnet|kitinete|quitinete|studio|estudio|conjugado|flat|loft)\b/;

/** Position of the first match, or Infinity. */
const at = (text: string, re: RegExp) => re.exec(text)?.index ?? Infinity;

function fromText(raw: string | null | undefined): Kind | null {
  const t = normalizeText(raw).replace(NOISE, " ");
  if (!t.trim()) return null;
  const compact = COMPACT_APARTMENT.exec(t);
  if (compact) return compact[4] === "loft" ? "loft" : "kitnet, flat ou studio";
  // The word that comes first names the home; the others describe it ("casa com cobertura").
  const words: Array<[number, Kind]> = [
    [at(t, APARTMENT), "apartamento"],
    [at(t, /\b(cobertura|penthouse)\b/), "cobertura"],
    [at(t, /\b(area privativa|garden)\b/), "area_privativa"],
    [at(t, /\b(casas?|sobrados?|residencia|home|house|chacara|sitio)\b/), "casa"],
    [at(t, COMPACT), "kitnet, flat ou studio"],
    [at(t, /\blofts?\b/), "loft"],
    [at(t, /^(box|vagas?)( (coberta|descoberta|individual|dupla|livre))?( (de|para|na))? (garagem|estacionamento|carro|moto)s?\b/), "comercial ou terreno"],
    [at(t, /\b(duplex|triplex)\b/), "apartamento"],
    [at(t, /\b(lotes?|terrenos?|lojas?|galpao|galpoes|salas? comercia(l|is)|conjunto comercial|ponto comercial|predio comercial|andar corrido|escritorio|consultorio|fazenda)\b/), "comercial ou terreno"],
  ];
  const found = words.filter(([i]) => i !== Infinity).sort((a, b) => a[0] - b[0]);
  if (!found.length) return null;
  const first = found[0][1];
  if (first !== "apartamento") return first;
  // "Apartamento cobertura", "apartamento duplex com área privativa": the refinement wins.
  return found.find(([, k]) => k === "cobertura" || k === "area_privativa")?.[1] ?? first;
}

function fromUnit(raw: string | null | undefined): Kind | null {
  const t = normalizeText((raw ?? "").replace(/_/g, " "));
  return UNIT.find(([re]) => re.test(t))?.[1] ?? null;
}

/**
 * Decides the type from the title and the portal's own unit type. Houses, lofts, kitnets, flats
 * and commercial property are refused with a reason; `type: null` means nothing says what it is.
 */
export function classifyType(input: { title?: string | null; unit?: string | null }): TypeVerdict {
  const title = fromText(input.title);
  const unit = fromUnit(input.unit) ?? fromText(input.unit);
  let kind = title ?? unit;
  // The portal says apartment and so does the title: a "casa" in it is a name ("Residencial Casa Nova, apto 3 quartos").
  if (title === "casa" && unit === "apartamento" && APARTMENT.test(normalizeText(input.title))) kind = "apartamento";
  if (kind == null) return { ok: true, type: null };
  return isAllowed(kind) ? { ok: true, type: kind } : { ok: false, reason: `tipo não aceito: ${kind}` };
}

/** Free text → allowed type; null when it is another kind of property or nothing says what it is. */
export function normalizeType(...hints: Array<string | null | undefined>): PropertyType | null {
  const v = classifyType({ title: hints.filter(Boolean).join(" ") });
  return v.ok ? v.type : null;
}
