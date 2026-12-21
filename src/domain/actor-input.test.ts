import { describe, expect, it } from "vitest";
import { actorFields, actorInput, newestOption, taskDeal } from "./actor-input";
import { DEFAULT_COLLECT_FILTERS as F } from "./collect-filters";

describe("robot input", () => {
  const core = { unitTypes: ["APARTMENT"], minPrice: 450_000, maxPrice: 700_000, minBedrooms: 2 };
  const build = (properties: Record<string, unknown>) => ({ actorDefinition: { input: { type: "object", properties } } });

  it("sends only the core fields when nothing else is known to exist", () => {
    expect(actorInput(F)).toEqual({ input: core, applied: ["tipo", "preço", "quartos"] });
    expect(actorInput(F, { business: "SALE", location: "Belo Horizonte" }).input).toEqual(core);
    expect(actorInput(F, {}, actorFields(build({ maxPrice: { type: "integer" }, proxy: { type: "object" } }))).input).toEqual(core);
  });

  it("sends area, newest first and bairros when the robot's schema has them", () => {
    const fields = actorFields(build({
      unitTypes: { type: "array", items: { type: "string", enum: ["APARTMENT", "PENTHOUSE", "HOME"] } },
      minArea: { type: "integer" },
      minParkingSpaces: { type: "integer" },
      sortBy: { type: "string", enum: ["RELEVANCE", "LOWEST_PRICE", "MOST_RECENT"] },
      neighborhoods: { type: "array", items: { type: "string" } },
    }));
    const r = actorInput({ ...F, bairros: ["Buritis", "Sion"] }, {}, fields);
    expect(r.input).toEqual({ ...core, unitTypes: ["APARTMENT", "PENTHOUSE"], minArea: 70, minParkingSpaces: 2, sortBy: "MOST_RECENT", neighborhoods: ["Buritis", "Sion"] });
    expect(r.applied).toEqual(["tipo", "preço", "quartos", "área", "vagas", "mais recentes primeiro", "bairros"]);
  });

  it("never invents a value: a free-text sort or a single-text bairro is left to the task", () => {
    const fields = actorFields(build({ sort: { type: "string" }, neighborhoods: { type: "string" } }));
    expect(actorInput(F, {}, fields).input).toEqual(core);
    expect(actorInput(F, { minArea: 50, sort: "newest" }).input).toEqual({ ...core, minArea: 70 });
  });

  it("reads the older schema format and refuses broken ones", () => {
    expect(actorFields({ inputSchema: JSON.stringify({ properties: { orderBy: { type: "string", enum: ["createdAt DESC"] } } }) })?.get("orderBy")).toEqual({ type: "string", options: ["createdAt DESC"] });
    expect([actorFields({ inputSchema: "{" }), actorFields(null), actorFields({})]).toEqual([null, null, null]);
    expect([newestOption(["price", "mostRecent"]), newestOption(["Mais recentes"]), newestOption(["createdAt DESC"]), newestOption(["relevance", "price DESC"])]).toEqual(["mostRecent", "Mais recentes", "createdAt DESC", null]);
  });

  it("tells rent tasks from sale tasks", () => {
    expect(taskDeal({ business: "RENTAL" }, "ZAP venda")).toBe("RENTAL");
    expect(taskDeal({ business: "SALE" })).toBe("SALE");
    expect(taskDeal({ startUrls: [{ url: "https://www.zapimoveis.com.br/aluguel/apartamentos/mg+belo-horizonte/" }] })).toBe("RENTAL");
    expect(taskDeal({ startUrls: [{ url: "https://www.vivareal.com.br/venda/minas-gerais/belo-horizonte/" }] })).toBe("SALE");
    expect(taskDeal({ location: "BH" }, "ZAP aluguel (Apify)")).toBe("RENTAL");
    expect(taskDeal({ location: "BH" }, "ZAP")).toBeNull();
  });
});
