import { describe, expect, it } from "vitest";
import { apifyTaskId, parseApifyItems } from "./apify";

const glue = {
  listing: {
    id: "2712345678",
    title: "Apartamento com 3 quartos para alugar, 90 m² - Savassi",
    description: "Lindo apartamento com varanda e elevador. Ligue (31) 99999-0000",
    unitTypes: ["APARTMENT"],
    usableAreas: ["90"],
    bedrooms: [3],
    suites: [1],
    bathrooms: [2],
    parkingSpaces: [2],
    amenities: ["POOL", "GYM"],
    pricingInfos: [
      { businessType: "RENTAL", price: "3500", monthlyCondoFee: "800", yearlyIptu: "1200" },
      { businessType: "SALE", price: "950000" },
    ],
    address: { city: "Belo Horizonte", neighborhood: "Savassi", street: "Rua Pernambuco", point: { lat: -19.935, lon: -43.935 } },
    phones: ["31999990000"],
  },
  medias: [{ url: "https://resizedimgs.zapimoveis.com.br/{action}/{width}x{height}/foto.jpg" }],
  link: { href: "https://www.zapimoveis.com.br/imovel/2712345678/" },
  account: { name: "Imobiliária Exemplo" },
};

describe("parseApifyItems", () => {
  it("reads the ZAP/Viva Real glue shape and keeps only the sale side", () => {
    const { listings, raws } = parseApifyItems([glue]);
    expect(listings).toHaveLength(1);
    const l = listings[0];
    expect(l.purposes).toEqual(["compra"]);
    expect(l.rentCents).toBeNull();
    expect(l.salePriceCents).toBe(95_000_000);
    expect(l.condoCents).toBe(80_000);
    expect(l).toMatchObject({ iptuCents: 120_000, iptuPeriod: "anual", areaM2: 90, bedrooms: 3, parking: 2, neighborhood: "Savassi", lat: -19.935, lng: -43.935 });
    expect(l.features).toEqual(expect.arrayContaining(["varanda", "elevador", "suite", "piscina", "academia"]));
    expect(l.photos[0]).toBe("https://resizedimgs.zapimoveis.com.br/crop/870x653/foto.jpg");
    expect(l.description).not.toContain("99999");
    expect(JSON.stringify(raws)).not.toContain("31999990000");
  });

  it("reads flat shapes; rent-only listings and other types are counted by reason", () => {
    const { listings, skipped } = parseApifyItems([
      { id: 1, title: "Apartamento 2 quartos", price: "R$ 1.800", neighborhood: "Prado", city: "Belo Horizonte" },
      { id: 2, title: "Apartamento", price: 450000, transactionType: "venda", bairro: "Buritis" },
      { id: 3, title: "Casa de vila", price: 450000, businessType: "SALE", bairro: "Prado" },
      { id: 4, title: "Studio novo", price: 450000, unitTypes: ["APARTMENT"], bairro: "Lourdes" },
    ]);
    expect(listings.map((l) => [l.externalId, l.type, l.purposes, l.salePriceCents])).toEqual([["2", "apartamento", ["compra"], 45_000_000]]);
    expect(skipped).toEqual({ "só para aluguel": 1, "tipo não aceito: casa": 1, "tipo não aceito: kitnet, flat ou studio": 1 });
  });

  it("skips listings without price or outside BH", () => {
    const { listings, skipped } = parseApifyItems([{ id: "a", title: "x" }, { id: "b", price: 300000, city: "Contagem" }]);
    expect(listings).toHaveLength(0);
    expect(skipped).toEqual({ "sem preço": 1, "fora de Belo Horizonte": 1 });
  });
});

describe("apifyTaskId", () => {
  it("accepts ids and links", () => {
    expect(apifyTaskId("joao~zap-bh")).toBe("joao~zap-bh");
    expect(apifyTaskId("https://console.apify.com/actors/tasks/AbC123xyz/input")).toBe("AbC123xyz");
    expect(apifyTaskId("../../etc")).toBeNull();
  });
});

describe("floor", () => {
  const withFloor = (unitFloor: unknown, description = "Apartamento amplo") => parseApifyItems([{ ...glue, listing: { ...glue.listing, unitFloor, description } }]).listings[0].floor;
  it("reads unitFloor, takes 0 as unknown and falls back to the text", () => {
    expect(withFloor(8)).toBe(8);
    expect(withFloor(0)).toBeNull();
    expect(withFloor(0, "Apartamento no 5º andar")).toBe(5);
  });
});

describe("bulk robots", () => {
  const omkar = {
    id: "2745612345", link: "https://www.zapimoveis.com.br/imovel/venda-apartamento-3-quartos-buritis-id-2745612345/", title: "Apartamento com 3 quartos à venda, 95m²", business: "sale", property_type: "apartment",
    price: 620000, condo_fee_monthly: 650, iptu: 2400, iptu_period: "yearly", usable_area_m2: 95, bedrooms: 3, bathrooms: 2, suites: 1, parking_spaces: 2, amenities: ["POOL", "GYM"], street: "Rua Exemplo", number: "83",
    neighborhood: "Buritis", city: "Belo Horizonte", state: "MG", zip_code: "30575000", latitude: -19.976, longitude: -43.969, photo: "https://img/1.jpg", advertiser_name: "Imobiliária Exemplo", advertiser_license_number: "7357-J",
    advertiser_whatsapp: "31999990000", advertiser_phones: ["3133330000"], floor: 4, building_floors: 12, created_at: "2026-06-05T05:51:48Z", updated_at: "2026-12-02T17:36:38Z", search_input: "Buritis, Belo Horizonte",
  };
  it("omkar: flat snake_case fields; the payload keeps dates and floors, never contacts or CRECI", () => {
    const { listings, raws, skipped } = parseApifyItems([omkar]);
    expect(skipped).toEqual({});
    expect(listings[0]).toMatchObject({
      externalId: "2745612345", url: omkar.link, type: "apartamento", salePriceCents: 62_000_000, condoCents: 65_000, iptuCents: 240_000, iptuPeriod: "anual", areaM2: 95, bedrooms: 3, suites: 1, bathrooms: 2, parking: 2,
      neighborhood: "Buritis", city: "Belo Horizonte", street: "Rua Exemplo", lat: -19.976, lng: -43.969, addressHidden: false, photos: ["https://img/1.jpg"], advertiserName: "Imobiliária Exemplo",
    });
    expect(raws["2745612345"]).toMatchObject({ floor: 4, building_floors: 12, created_at: omkar.created_at, updated_at: omkar.updated_at });
    expect(JSON.stringify([listings, raws])).not.toMatch(/7357|31999990000|3133330000/);
  });
  it("omkar: address_ prefixed coordinates", () => {
    const { latitude: lat, longitude: lng, ...rest } = omkar;
    expect(parseApifyItems([{ ...rest, address_latitude: lat, address_longitude: lng }]).listings[0]).toMatchObject({ lat, lng });
  });
  it("dadocerto: camelCase, monthly IPTU and approximate location", () => {
    const { listings } = parseApifyItems([
      { listingId: "99", url: "https://www.zapimoveis.com.br/imovel/99/", transaction: "sale", propertyType: "penthouse", price: 690000, condoFee: 500, iptu: 180, areaM2: 120, bedrooms: 3, parkingSpaces: 2, neighbourhood: "Sion", city: "Belo Horizonte", latitude: -19.95, longitude: -43.93, locationApproximate: true, images: ["https://img/9.jpg"], advertiserCreci: "J-1" },
    ]);
    expect(listings[0]).toMatchObject({ externalId: "99", type: "cobertura", condoCents: 50_000, iptuCents: 18_000, iptuPeriod: "mensal", areaM2: 120, neighborhood: "Sion", addressHidden: true, photos: ["https://img/9.jpg"] });
  });
  it("ninja: without an id field, the id in the link is the key", () => {
    const { listings } = parseApifyItems([{ title: "Apartamento 3 quartos", url: "https://www.zapimoveis.com.br/imovel/venda-apartamento-id-2700000001/", business: "SALE", price: 500000, monthlyCondoFee: 400, yearlyIptu: 1200, usableArea: 80, bedrooms: 3, parkingSpaces: 2, propertyType: "APARTMENT", neighborhood: "Prado", city: "Belo Horizonte", advertiser: "Imob" }]);
    expect(listings[0]).toMatchObject({ externalId: "2700000001", iptuCents: 120_000, iptuPeriod: "anual", advertiserName: "Imob" });
  });
});
