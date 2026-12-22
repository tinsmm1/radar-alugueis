import { distanceText } from "./distance";
import { streetKey } from "./dedup";
import { floorLabel } from "./floor";
import type { Noise, NoiseLevel } from "./places";

/** Street noise estimated from OpenStreetMap road types and the floor. Never a measurement. */
export const ROAD_CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary"] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];
export type NoiseInput = { road: string | null; roadClass: RoadClass; distanceM: number; onIt: boolean; floor: number | null; band?: "alto" | "baixo" | null };

export const NOISE_NOTE = "Estimativa pelo tipo de via no OpenStreetMap e pelo andar informado, não uma medição de ruído. Confira na visita, em horário de pico.";
export const NOISE_LABEL: Record<NoiseLevel, string> = { baixo: "Barulho baixo", moderado: "Barulho moderado", alto: "Barulho alto" };

/** Off the busy road, but close enough to hear it. */
const EARSHOT_M: Record<RoadClass, number> = { motorway: 120, trunk: 100, primary: 40, secondary: 40, tertiary: 0 };
/** "A quiet block near the shops of the avenue": the owner's ideal case. */
const NEAR_AVENUE_M = 400;

type Height = "baixo" | "medio" | "alto" | null;
const heightOf = (floor: number | null, band: NoiseInput["band"]): Height => (floor != null ? (floor <= 3 ? "baixo" : floor <= 6 ? "medio" : "alto") : (band ?? null));

export function noiseReading(i: NoiseInput): Noise {
  const name = i.road ?? "via movimentada";
  const height = heightOf(i.floor, i.band);
  const where = i.floor != null ? floorLabel(i.floor) : height === "alto" ? "andar alto" : height === "baixo" ? "andar baixo" : "";
  const result = (level: NoiseLevel, score: number, reason: string): Noise => ({ level, road: i.road, distanceM: i.distanceM, reason, score });
  if (i.onIt) {
    const street = i.roadClass === "tertiary" ? `Na ${name}, de movimento médio` : `Na ${name}, movimentada`;
    if (i.roadClass === "tertiary") {
      if (height === null) return result("moderado", 60, `${street}; confira o andar`);
      return height === "baixo" ? result("moderado", 50, `${street}; ${where} recebe mais barulho`) : result("baixo", 80, `${street}; ${where} ameniza`);
    }
    if (height === null) return result("moderado", 40, `${street}; confira o andar`);
    if (height === "baixo") return result("alto", 0, `${street}; ${where} recebe mais barulho`);
    return height === "medio" ? result("moderado", 45, `${street}; ${where} ameniza em parte`) : result("baixo", 75, `${street}; ${where} ameniza`);
  }
  const off = `A ${distanceText(i.distanceM)} da ${name}`;
  if (i.distanceM < EARSHOT_M[i.roadClass]) return height === "alto" ? result("baixo", 80, `${off}, muito próxima; ${where} ameniza`) : result("moderado", 55, `${off}, muito próxima: o barulho pode chegar`);
  if (i.distanceM <= NEAR_AVENUE_M) return result("baixo", 100, `${off}, em rua tranquila: perto do comércio, fora do barulho`);
  return result("baixo", 100, `${off}, longe do trânsito pesado`);
}

/** The reading that matters among the roads around: the noisiest one; on a tie the nearest busy road, tertiary ones last. */
export function worstNoise(inputs: readonly NoiseInput[]): Noise | null {
  const sorted = [...inputs].sort((a, b) => Number(a.roadClass === "tertiary") - Number(b.roadClass === "tertiary") || a.distanceM - b.distanceM);
  let worst: Noise | null = null;
  for (const r of sorted.map(noiseReading)) if (!worst || r.score < worst.score) worst = r;
  return worst;
}

const TITLES = /\b(rua|avenida|alameda|praca|travessa|rodovia|via|professora?|prof|profa|doutora?|dr|dra|engenheir[oa]|eng|desembargador|des|general|gal|coronel|cel|major|padre|pe|dom|presidente|pres|governador|gov|deputado|dep|senador|sen|prefeito|pref|ministro|de|da|do|dos|das)\b/g;
const roadKey = (street: string | null) => streetKey(street).replace(TITLES, "").replace(/\s+/g, " ").trim();

/** A point this close to the centre line is taken as being on the road when the street is unknown. */
const ON_ROAD_M = 25;

/** Whether the property is on this road: its street name decides when known, else the distance. */
export function isOnRoad(street: string | null, road: string | null, distanceM: number): boolean {
  const own = roadKey(street);
  if (own && road) return own === roadKey(road) && distanceM <= 300;
  return distanceM <= ON_ROAD_M;
}
