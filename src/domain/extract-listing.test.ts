import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftToListing, extractListing, kindFrom, purchaseVerdict } from "./extract-listing";
import { areaFromText, condoFromText, countFromText, floorFromText, iptuFromText, neighborhoodFromText, salePriceFromText, streetFromText } from "./listing-text";
import { canonicalUrl, htmlToSnapshot, LIMITS, pageSnapshotSchema, refusalReason } from "./page-snapshot";
import { applySync, extractZapItem, readSyncState, stageForFolder, zapItemSchema } from "./zap-favorites";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
const ZAP = "https://www.zapimoveis.com.br/imovel/imovel-id-2928330430/";
const card = {
  id: "2928330430", url: ZAP, tag: "Comprar", price: "R$ 690.000\nCond. R$ 804 • IPTU R$ 175", area: "91 m²", bedrooms: "4", bathrooms: "2", parking: "2",
  location: "Buritis, Belo Horizonte", street: "Buritis, Belo Horizonte\nRua Vitório Magnavacca", photo: "https://resizedimgs.zapimoveis.com.br/card.webp",
};

describe("Portuguese listing text", () => {
  it("reads money next to its label, never a neighbour", () => {
    expect(condoFromText("Condomínio: R$ 1.050,00/mês")).toBe(105_000);
    expect(condoFromText("R$ 690.000 Cond. R$ 804 • IPTU R$ 175")).toBe(80_400);
    expect(condoFromText("Condomínio com 2 piscinas e quadra")).toBeNull();
    expect(condoFromText("Condomínio 24 horas")).toBeNull();
    expect(condoFromText("Condomínio não informado. IPTU R$ 200")).toBeNull();
    expect(iptuFromText("IPTU 2026: R$ 2.940,00 por ano")).toEqual({ cents: 294_000, period: "anual" });
    expect(iptuFromText("IPTU R$ 175/mês")).toEqual({ cents: 17_500, period: "mensal" });
    expect(iptuFromText("IPTU R$ 175")).toEqual({ cents: 17_500, period: null });
    expect(iptuFromText("IPTU 10x de R$ 210")).toEqual({ cents: 210_000, period: "anual" });
    expect(iptuFromText("IPTU anual R$ 1.800")).toEqual({ cents: 180_000, period: "anual" });
  });
  it("finds the sale price and skips other amounts", () => {
    expect(salePriceFromText("Entrada R$ 90.000. Valor: R$ 620 mil")).toBe(62_000_000);
    expect(salePriceFromText("Venda R$ 1,2 milhão")).toBe(120_000_000);
    expect(salePriceFromText("Aluguel R$ 3.500")).toBeNull();
  });
  it("reads area, rooms, floor and address", () => {
    expect(areaFromText("Área total 130 m², área útil: 98,5 m²")).toBe(98.5);
    expect(countFromText("três quartos sendo 1 suíte", "bedrooms")).toBe(3);
    expect(countFromText("Quartos\n3\nBanheiros\n2\n", "bedrooms")).toBe(3);
    expect(countFromText("Área\n91\nQuartos\n3", "bedrooms")).toBeNull();
    expect(countFromText("Vagas: 2", "parking")).toBe(2);
    expect(floorFromText("Apartamento no 7º andar")).toBe(7);
    expect(floorFromText("fica no terceiro andar")).toBe(3);
    expect(floorFromText("Prédio de 5 andares, salão de festas no 2º andar")).toBeNull();
    expect(floorFromText("Apartamento térreo")).toBe(0);
    expect(streetFromText("Rua Turquesa, 455 - Prado")).toEqual({ street: "Rua Turquesa", number: "455" });
    expect(streetFromText("Rua tranquila e arborizada")).toBeNull();
    expect(neighborhoodFromText("Rua Turquesa, 455 - Prado, Belo Horizonte - MG")).toBe("Prado");
    expect(neighborhoodFromText("ótimo ponto do bairro Nova Suíça com comércio")).toBe("Nova Suíça");
    expect(neighborhoodFromText("Imóveis em Belo Horizonte")).toBeNull();
  });
});

describe("extractListing", () => {
  it("schema.org page: structured fields plus text", () => {
    const d = extractListing(htmlToSnapshot(fixture("agency-jsonld.html"), "https://exemplo.com.br/imovel/77"));
    expect(d).toMatchObject({ type: "cobertura", deal: "venda", salePriceCents: 68_900_000, condoCents: 105_000, iptuCents: 294_000, iptuPeriod: "anual", areaM2: 140.5, bedrooms: 3, suites: 1, bathrooms: 2, parking: 2, floor: null, street: "Rua André Cavalcanti", number: "210", neighborhood: "Gutierrez", city: "Belo Horizonte", lat: -19.9365, lng: -43.9581, approximate: false });
    expect(d.photos).toEqual(["https://cdn.exemplo.com.br/77/1.jpg"]);
  });
  it("page with only og tags and text", () => {
    const d = extractListing(htmlToSnapshot(fixture("og-only.html"), "https://site.com.br/vende/1"));
    expect(d).toMatchObject({ type: "area_privativa", deal: "venda", salePriceCents: 62_000_000, condoCents: 48_000, iptuCents: 19_000, iptuPeriod: "mensal", areaM2: 105.5, bedrooms: 3, suites: 1, bathrooms: 2, parking: 2, floor: 0, street: "Rua Turquesa", number: "455", neighborhood: "Prado", lat: null });
    expect(d.photos).toEqual(["https://img.site.com.br/foto.jpg", "https://site.com.br/fotos/sala.jpg"]);
  });
  it("a page that says nothing stays unknown", () => {
    const d = extractListing(htmlToSnapshot("<html><title>Olá</title><body>Bem-vindo</body></html>", "https://site.com.br/x"));
    expect(d).toMatchObject({ type: null, deal: null, salePriceCents: null, condoCents: null, iptuCents: null, areaM2: null, bedrooms: null, floor: null, street: null, neighborhood: null, city: null, lat: null });
    expect(purchaseVerdict(d)).toEqual({ ok: false, reason: "sem preço de venda no anúncio" });
  });
  it("kinds: a measure is not a type, an apartment stays one and the site name does not count", () => {
    expect(kindFrom(null, "Apartamento com 90 m² de área privativa").type).toBe("apartamento");
    expect(kindFrom(null, "Apartamento duplex no Sion").type).toBe("apartamento");
    expect(kindFrom(null, "Ótima oportunidade no Sion | Casa Mineira Imóveis")).toEqual({ type: null, refusal: null });
    expect(kindFrom("APARTMENT", "Residencial Casa Nova, apto 3 quartos").type).toBe("apartamento");
    expect(kindFrom("HOME", "Oportunidade no Buritis").refusal).toBe("tipo não aceito: casa");
  });
  it.each([
    ["Casa com 3 quartos à venda, 200 m² em Buritis", "casa"], ["Lote à venda em Buritis", "comercial ou terreno"], ["Sala comercial à venda no Prado", "comercial ou terreno"],
    ["Loja à venda na Savassi", "comercial ou terreno"], ["Kitnet à venda no Centro", "kitnet, flat ou studio"], ["Loft à venda no Sion", "loft"],
  ])("refuses %s with the reason", (title, kind) => {
    const html = `<title>${title}</title><meta property="og:title" content="${title}"><body>Valor: R$ 500.000</body>`;
    expect(purchaseVerdict(extractListing(htmlToSnapshot(html, "https://site.com.br/imovel/1")))).toEqual({ ok: false, reason: `tipo não aceito: ${kind}` });
    const ld = `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: title })}</script>`;
    expect(purchaseVerdict(extractZapItem(zapItemSchema.parse({ ...card, page: htmlToSnapshot(ld, ZAP) })))).toEqual({ ok: false, reason: `tipo não aceito: ${kind}` });
  });
  it("snapshots respect the caps and refusals are named", () => {
    const big = htmlToSnapshot(`<body>${"palavra ".repeat(20_000)}${'<script>"amenities":{"x":1}</script>'.repeat(50)}</body>`, "https://a.com.br/1");
    expect(pageSnapshotSchema.safeParse(big).success).toBe(true);
    expect(big.text.length).toBeLessThanOrEqual(LIMITS.text);
    expect(refusalReason(403, big)).toContain("403");
    expect(refusalReason(200, htmlToSnapshot("<title>Just a moment...</title>", "https://a.com.br"))).toContain("verificação");
    expect(refusalReason(200, htmlToSnapshot('<div id="root"></div>', "https://a.com.br"))).toContain("vazia");
    expect(refusalReason(200, htmlToSnapshot(fixture("og-only.html"), "https://a.com.br"))).toBeNull();
    expect(canonicalUrl("http://a.com.br/imovel/1/?utm_source=x&b=2&a=1#fotos")).toBe("https://a.com.br/imovel/1?a=1&b=2");
  });
});

describe("ZAP favourites", () => {
  const page = htmlToSnapshot(fixture("zap-listing.html"), ZAP);
  it("joins the card with the listing's own page, ignoring recommended ads", () => {
    const d = extractZapItem(zapItemSchema.parse({ ...card, page }));
    expect(d).toMatchObject({ type: "apartamento", deal: "venda", salePriceCents: 69_000_000, condoCents: 80_400, iptuCents: 17_500, iptuPeriod: null, areaM2: 91, bedrooms: 4, suites: null, bathrooms: 2, parking: 2, floor: 7, street: "Rua Vitório Magnavacca", number: null, neighborhood: "Buritis", city: "Belo Horizonte", lat: -19.97, lng: -43.96, approximate: true });
    expect(d.photos.some((p) => p.includes("outro") || p.includes("youtube"))).toBe(false);
    expect(d.photos[0]).toBe("https://resizedimgs.zapimoveis.com.br/img/vr-listing/a1/foto.webp?action=crop&dimension=870x653");
    expect(d.features).toEqual(expect.arrayContaining(["mobiliado", "piscina", "elevador", "varanda"]));
    expect(d.features).not.toContain("academia");
    expect(d.description).not.toMatch(/99999|fale@/);
    expect(draftToListing(d, card.id, "apartamento")).toMatchObject({ purposes: ["compra"], addressHidden: true });
  });
  it("works with the card alone; rentals are refused with the reason", () => {
    const d = extractZapItem(zapItemSchema.parse(card));
    expect(d).toMatchObject({ salePriceCents: 69_000_000, areaM2: 91, lat: null, description: null, type: null });
    expect(purchaseVerdict(d)).toEqual({ ok: true, type: "apartamento" });
    expect(draftToListing(d, card.id, "apartamento")?.title).toBe("Apartamento, 4 quartos, 91 m², Buritis");
    expect(purchaseVerdict(extractZapItem(zapItemSchema.parse({ ...card, tag: "Alugar", price: "R$ 3.500/mês" })))).toEqual({ ok: false, reason: "é anúncio de aluguel" });
  });
  it("a favourite whose price was withheld is listed, stays a member and is not reported as gone", () => {
    expect(purchaseVerdict(extractZapItem(zapItemSchema.parse({ ...card, price: "Sob consulta" })))).toEqual({ ok: false, reason: "sem preço de venda no anúncio" });
    const f = { folder: { id: "pasta-a", name: "Visitar" }, excluded: [], created: 0, updated: 0, details: 0, complete: true };
    let s = applySync(readSyncState(null), { ...f, at: "1", seen: ["1", "2"], accepted: ["1", "2"] });
    s = applySync(s, { ...f, at: "2", seen: ["1", "2"], accepted: ["1"] });
    expect(s.folders["pasta-a"]).toMatchObject({ ids: ["1", "2"], removed: [] });
    s = applySync(s, { ...f, at: "3", seen: ["1"], accepted: ["1"] });
    expect(s.folders["pasta-a"].removed).toEqual([{ id: "2", at: "3" }]);
  });
  it("folder names decide the stage", () => {
    expect(["Visitar", "visitar (32)", "Casa", "Não visitar"].map(stageForFolder)).toEqual(["quero_visitar", "quero_visitar", "analise", "analise"]);
  });
  it("reports what left the favourites only after a complete reading", () => {
    const base = { excluded: [], created: 0, updated: 0, details: 0 };
    const A = { id: "pasta-a", name: "Visitar" };
    const B = { id: "pasta-b", name: "Casa" };
    let s = applySync(readSyncState(null), { ...base, folder: A, at: "1", seen: ["1", "2", "3"], accepted: ["1", "2", "3"], complete: true });
    s = applySync(s, { ...base, folder: A, at: "2", seen: ["1"], accepted: ["1"], complete: false });
    expect(s.folders["pasta-a"]).toMatchObject({ removed: [], ids: ["1", "2", "3"] });
    s = applySync(s, { ...base, folder: B, at: "3", seen: ["2"], accepted: ["2"], complete: true });
    s = applySync(s, { ...base, folder: A, at: "4", seen: ["1"], accepted: ["1"], complete: true });
    expect(s.folders["pasta-a"].removed).toEqual([{ id: "3", at: "4" }]);
    s = applySync(s, { ...base, folder: B, at: "5", seen: ["2", "3"], accepted: ["2", "3"], complete: true });
    expect(s.folders["pasta-a"].removed).toEqual([]);
    expect(readSyncState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});
