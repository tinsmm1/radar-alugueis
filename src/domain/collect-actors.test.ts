import { describe, expect, it } from "vitest";
import { actorPricing } from "./apify-budget";
import { basePricing, collectActor, MEMORY_NAME, searchedPlace, type ActorJob } from "./collect-actors";

const job: ActorJob = { places: ["Buritis", "Nova Suíça"], segment: "usados", filters: { vendaMin: 450_000, vendaMax: 700_000, areaMin: 70, quartosMin: 2, vagasMin: 2 }, maxItems: 120, onlyNew: true };

describe("collectActor", () => {
  it("is chosen by the robot's name; the others keep the generic request", () => {
    expect(collectActor("omkar-cloud", "zap-imoveis-scraper")?.key).toBe("omkar");
    expect(collectActor("ninja.dev", "zap-imoveis-scraper")?.key).toBe("ninja");
    expect(collectActor("DadoCerto", "zap-imoveis-scraper")?.key).toBe("dadocerto");
    expect(collectActor("fatihtahta", "zap-imoveis-scraper")).toBeNull();
    expect(collectActor(null, undefined)).toBeNull();
  });

  it("omkar: places with the city, no paid details, whole search read", () => {
    const actor = collectActor("omkar-cloud", "zap-imoveis-scraper")!;
    expect(actor.input(job)).toEqual({
      locations: ["Buritis, Belo Horizonte", "Nova Suíça, Belo Horizonte"], business: "sale", listingType: "used", propertyTypes: ["apartment", "penthouse"], sortBy: "newest",
      minPrice: 450_000, maxPrice: 700_000, minBedrooms: 2, minArea: 70, minParking: 2, maxResultsPerSearch: 100_000, splitLargeSearches: true, includeDetails: false, includePriceInsights: false,
      onlyNewListings: true, monitorName: MEMORY_NAME,
    });
    expect(actor.input({ ...job, segment: "lancamentos" }).listingType).toBe("new_development");
  });

  it("ninja: 1 to 4 bedrooms, city with state, no parking field", () => {
    const input = collectActor("ninja.dev", "zap-imoveis-scraper")!.input({ ...job, filters: { ...job.filters, quartosMin: 6 } });
    expect(input).toMatchObject({ city: "Belo Horizonte", state: "MG", business: "SALE", neighborhoods: job.places, listingType: "ALL", sort: "newest", minBedrooms: 4, minPrice: 450_000, maxPrice: 700_000, maxItems: 120 });
    expect(Object.keys(input).join()).not.toMatch(/parking/i);
  });

  it("dadocerto: everything of sale, with the shared memory", () => {
    const input = collectActor("dadocerto", "zap-imoveis-scraper")!.input({ ...job, onlyNew: false });
    expect(input).toMatchObject({ transaction: "sale", listingKind: "all", maxResults: 120, minPrice: 450_000, minParkingSpaces: 2, onlyNewListings: false, stateKey: MEMORY_NAME, enrichDetails: false });
  });
});

describe("basePricing", () => {
  const pricing = (events: Record<string, number>) => [{ pricingModel: "PAY_PER_EVENT", startedAt: "2026-01-01", pricingPerEvent: { actorChargeEvents: Object.fromEntries(Object.entries(events).map(([k, eventPriceUsd]) => [k, { eventPriceUsd }])) } }];
  it("ignores the add-ons never requested", () => {
    expect(actorPricing(basePricing(pricing({ listing: 0.0004, "listing-details": 0.0006 })))).toMatchObject({ perItemUsd: 0.0004 });
    expect(actorPricing(basePricing(pricing({ "apify-actor-start": 0.005, listing: 0.0014, "enriched-listing": 0.0028 })))).toEqual({ model: "per_item", perItemUsd: 0.0014, startFeeUsd: 0.005 });
  });
  it("keeps the price when every event looks like an add-on", () => {
    expect(actorPricing(basePricing(pricing({ "listing-with-details": 0.001 })))).toMatchObject({ perItemUsd: 0.001 });
    expect(basePricing(undefined)).toBeUndefined();
  });
});

it("searchedPlace reads the bairro of the search, not links", () => {
  expect(searchedPlace({ search_input: "Nova Suíça, Belo Horizonte" })).toBe("nova suica");
  expect(searchedPlace({ search_input: "https://www.zapimoveis.com.br/x" })).toBeNull();
  expect(searchedPlace({})).toBeNull();
});
