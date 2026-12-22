import { expect, it } from "vitest";
import type { AnalysisItem } from "./risk";
import { withWalkItems } from "./walk-items";

const item = (key: string, group: AnalysisItem["group"] = "servicos"): AnalysisItem => ({ key, group, title: key, level: "positivo", description: "", distanceM: 1, category: "infraestrutura", source: "OSM", sourceUrl: null, sourceDate: null });
const base = [item("ferrovia", "urbano"), item("hospital"), item("supermercado"), item("farmacia")];

it("the gym comes first and the walking base replaces the straight-line shops", () => {
  const near = (name: string, walkM: number) => ({ name, walkM, walkMin: 4, about: false });
  const out = withWalkItems(base, { academia: near("Smart Fit", 270), supermercado: near("EPA", 900), drogaria: null, rede: null });
  expect(out.map((i) => i.key)).toEqual(["ferrovia", "a_pe:academia", "a_pe:supermercado", "a_pe:drogaria", "hospital"]);
  expect(out[1]).toMatchObject({ level: "positivo", description: "Smart Fit a 270 m a pé (4 min)." });
  expect(out[2].level).toBe("neutro");
  expect(out[3].description).toMatch(/Nenhuma/);
});

it("a home not measured yet keeps the map items and says the gym is missing", () => {
  const out = withWalkItems(base, null);
  expect(out.map((i) => i.key)).toEqual(["ferrovia", "a_pe:academia", "hospital", "supermercado", "farmacia"]);
  expect(out[1].level).toBe("sem_dados");
});
