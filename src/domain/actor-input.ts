import type { CollectFilters } from "./collect-filters";
import { normalizeText } from "./text";

/**
 * What the Radar sends to the Apify robot, merged over the task's own input. The CORE fields are
 * the ones the Radar already sends to the robot in use; every other one is sent only when the
 * robot really has it, according to its published input schema (or, when the schema cannot be
 * read, to the task's own input): an unknown field could make the run fail or be ignored.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** One input field of the robot: its type and accepted values, when the schema lists them. */
export type ActorField = { type: string | null; options: string[] };
export type ActorFields = Map<string, ActorField>;

/** Names used by portal robots for each optional filter, in order of preference. */
export const OPTIONAL_FIELDS = {
  area: ["minArea", "minUsableArea", "minUsableAreas", "usableAreasMin", "areaMin", "minSize"],
  vagas: ["minParkingSpaces", "minParking", "parkingSpacesMin", "minGarages", "minGarage", "vagasMin"],
  sort: ["sort", "sortBy", "sortOrder", "orderBy", "order", "sorting"],
  bairros: ["neighborhoods", "neighbourhoods", "bairros", "districts"],
} as const;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Input fields from an Apify build (`actorDefinition.input`, or the older `inputSchema` JSON string); null when absent. */
export function actorFields(build: unknown): ActorFields | null {
  if (!isObj(build)) return null;
  let schema: unknown = isObj(build.actorDefinition) ? build.actorDefinition.input : null;
  if (!isObj(schema) && typeof build.inputSchema === "string") {
    try {
      schema = JSON.parse(build.inputSchema) as unknown;
    } catch {
      return null;
    }
  }
  const props = isObj(schema) && isObj(schema.properties) ? schema.properties : null;
  if (!props) return null;
  return new Map(
    Object.entries(props)
      .filter((e): e is [string, Obj] => isObj(e[1]))
      .map(([name, p]) => [name, { type: typeof p.type === "string" ? p.type : null, options: [...strings(p.enum), ...(isObj(p.items) ? strings(p.items.enum) : [])] }]),
  );
}

/** Without the schema, the fields the owner filled in the task are the only ones known to exist. */
function fieldsOfTask(taskInput: Obj): ActorFields {
  const typeOf = (v: unknown) => (Array.isArray(v) ? "array" : typeof v === "number" ? "integer" : typeof v);
  return new Map(Object.entries(taskInput).map(([k, v]) => [k, { type: typeOf(v), options: [] }]));
}

/** "Most recent" among the accepted values ("MOST_RECENT", "newest", "createdAt DESC", "Mais recentes"). */
export function newestOption(options: string[]): string | null {
  const text = (o: string) => normalizeText(o.replace(/([a-z])([A-Z])/g, "$1 $2"));
  return (
    options.find((o) => /\b(most recent|newest|mais recentes?|recentes?|recent|latest)\b/.test(text(o))) ??
    options.find((o) => /\b(created|updated|published|date|data)\b.*\bdesc\b/.test(text(o))) ??
    null
  );
}

/** `applied`: filters the robot applies by itself (shown with the run). */
export type ActorRequest = { input: Obj; applied: string[] };

export function actorInput(f: CollectFilters, taskInput: Obj = {}, schema: ActorFields | null = null): ActorRequest {
  const fields = schema ?? fieldsOfTask(taskInput);
  const find = (names: readonly string[]) => names.find((n) => fields.has(n));
  const units = fields.get("unitTypes")?.options ?? [];
  const input: Obj = { unitTypes: units.includes("PENTHOUSE") ? ["APARTMENT", "PENTHOUSE"] : ["APARTMENT"] };
  const applied = ["tipo"];
  if (f.vendaMin) input.minPrice = f.vendaMin;
  if (f.vendaMax) input.maxPrice = f.vendaMax;
  if (f.vendaMin || f.vendaMax) applied.push("preço");
  if (f.quartosMin) {
    input.minBedrooms = f.quartosMin;
    applied.push("quartos");
  }
  // Optional: only when the robot has the field and accepts the value.
  const area = find(OPTIONAL_FIELDS.area);
  if (area && f.areaMin) {
    input[area] = fields.get(area)!.type === "string" ? String(f.areaMin) : f.areaMin;
    applied.push("área");
  }
  const vagas = find(OPTIONAL_FIELDS.vagas);
  if (vagas && f.vagasMin) {
    input[vagas] = fields.get(vagas)!.type === "string" ? String(f.vagasMin) : f.vagasMin;
    applied.push("vagas");
  }
  const sort = find(OPTIONAL_FIELDS.sort);
  const newest = sort ? newestOption(fields.get(sort)!.options) : null;
  if (sort && newest) {
    input[sort] = newest;
    applied.push("mais recentes primeiro");
  }
  const bairros = OPTIONAL_FIELDS.bairros.find((n) => fields.get(n)?.type === "array");
  if (bairros) {
    const accepted = fields.get(bairros)!.options;
    const byKey = new Map(accepted.map((o) => [normalizeText(o), o]));
    const names = accepted.length ? f.bairros.map((b) => byKey.get(normalizeText(b))).filter((b): b is string => Boolean(b)) : f.bairros;
    if (names.length) {
      input[bairros] = names;
      applied.push("bairros");
    }
  }
  return { input, applied };
}

export type Deal = "SALE" | "RENTAL" | null;

/** Deal searched by a task, from its input ("business", or the portal links in it) or, failing that, its name. */
export function taskDeal(taskInput: unknown, name = ""): Deal {
  const input = isObj(taskInput) ? taskInput : {};
  const read = (t: string): Deal => {
    const sale = /\b(sale|venda|comprar|buy)\b/.test(t);
    const rent = /\b(rental|rent|aluguel|alugar|locacao)\b/.test(t);
    return sale === rent ? null : sale ? "SALE" : "RENTAL";
  };
  const stated = normalizeText([input.business, input.businessType, input.transactionType, input.operation, input.listingType].filter((v) => typeof v === "string").join(" "));
  if (stated) return read(stated);
  const links = JSON.stringify(input).match(/https?:[^"\s]+/g) ?? [];
  return read(normalizeText(links.join(" "))) ?? read(normalizeText(name));
}
