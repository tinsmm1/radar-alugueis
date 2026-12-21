import { normalizeText } from "./text";

/** Floor stated in a listing's text. Unknown stays null; "andar alto" gives only a band, never a number. */
export type FloorReading = { floor: number | null; band: "alto" | "baixo" | null };

const ORDINALS = ["primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "setimo", "oitavo", "nono", "decimo"];
const NUMBERED = new RegExp(`\\b(\\d{1,2}|${ORDINALS.join("|")})o? andar\\b(?! es\\b)`, "g");
/** The floor of a shared area or of the parking space, not of the apartment. */
const SHARED = /\b(lazer|salao|piscina|garagem|vagas?|academia|playground|a partir do|ate o|festas)\b[a-z ]{0,20}$/;
const GROUND = /\b(apartamento|apto|unidade|imovel|andar|localizad[oa] no) terreo\b/;

export function detectFloor(...texts: Array<string | null | undefined>): FloorReading {
  const text = normalizeText(texts.filter(Boolean).join(" . "));
  const floors = new Set<number>();
  for (const m of text.matchAll(NUMBERED)) {
    if (SHARED.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
    const n = /^\d/.test(m[1]) ? Number(m[1]) : ORDINALS.indexOf(m[1]) + 1;
    if (n >= 1 && n <= 60) floors.add(n);
  }
  if (!floors.size && GROUND.test(text)) floors.add(0);
  const high = /\bandar alto\b/.test(text);
  const low = /\bandar baixo\b/.test(text);
  // Two different floors in the same text: impossible to tell which one is the home.
  return { floor: floors.size === 1 ? [...floors][0] : null, band: high === low ? null : high ? "alto" : "baixo" };
}

/** A floor field from a source; portals send 0 when the advertiser left it blank. */
export function parseFloor(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : null;
}

export const floorLabel = (floor: number) => (floor === 0 ? "Térreo" : `${floor}º andar`);
