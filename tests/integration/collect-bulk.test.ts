import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { favoriteLists, favorites, listings, listingsRaw, notifications, priceHistory, sourceRuns, sources } from "@/db/schema";
import { stateOf } from "@/server/collect/collect-store";

vi.mock("@/server/http", async (orig) => ({ ...(await orig<typeof import("@/server/http")>()), safeFetch: vi.fn() }));
process.env.APIFY_TOKEN = `apify_api_${"x".repeat(30)}`;
const http = await import("@/server/http");
const { ensureSeeded } = await import("@/server/settings");
const { collectSource } = await import("@/server/collect/source-run");
const { collectOverview } = await import("@/server/queries/collect");

type Row = Record<string, unknown>;
type Run = { id: string; status: string; startedAt: string; input: Row; caps: URLSearchParams };
/** Apify as the client sees it: one task of the omkar robot, its runs and their datasets. */
const apify = { used: 0, rows: [] as Row[], runs: [] as Run[], failAt: -1, pages: [] as string[], direct: [] as string[] };

vi.mocked(http.safeFetch).mockImplementation(async (url, opts) => {
  const u = new URL(url);
  const json = (v: unknown, status = 200) => ({ url, status, contentType: "application/json", body: Buffer.from(JSON.stringify(v)) });
  const view = (r?: Run) => (r ? json({ data: { id: r.id, status: r.status, startedAt: r.startedAt, defaultDatasetId: `d-${r.id}` } }) : json({}, 404));
  if (opts?.method === "POST") {
    const run: Run = { id: `run${apify.runs.length + 1}`, status: "RUNNING", startedAt: new Date().toISOString(), input: JSON.parse(opts.body ?? "{}") as Row, caps: u.searchParams };
    apify.runs.push(run);
    return view(run);
  }
  if (u.pathname.endsWith("/runs/last")) return view(apify.runs.at(-1));
  const byId = /actor-runs\/(\w+)/.exec(u.pathname);
  if (byId) return view(apify.runs.find((r) => r.id === byId[1]));
  if (u.pathname.includes("/actor-tasks/")) return json({ data: { actId: "act1", input: { business: "sale" } } });
  if (u.pathname.includes("/acts/")) apify.direct.push(u.pathname);
  if (u.pathname.includes("/acts/")) return json({ data: { username: "omkar-cloud", name: "zap-imoveis-scraper", pricingInfos: [{ pricingModel: "PAY_PER_EVENT", startedAt: "2026-01-01", pricingPerEvent: { actorChargeEvents: { listing: { eventPriceUsd: 0.0004 }, details: { eventPriceUsd: 0.0006 } } } }] } });
  if (u.pathname.endsWith("/limits")) return json({ data: { monthlyUsageCycle: { startAt: "2026-12-10T00:00:00Z", endAt: "2027-01-10T00:00:00Z" }, limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: apify.used } } });
  if (u.pathname.includes("/datasets/")) {
    const offset = Number(u.searchParams.get("offset"));
    apify.pages.push(u.searchParams.get("offset")!);
    if (offset === apify.failAt) {
      apify.failAt = -1;
      throw new Error("conexão caiu");
    }
    return json(apify.rows.slice(offset, offset + Number(u.searchParams.get("limit"))));
  }
  throw new Error(`unexpected ${url}`);
});

const row = (i: number, over: Row = {}): Row => ({
  id: `9${String(i).padStart(6, "0")}`, link: `https://www.zapimoveis.com.br/imovel/x-id-9${String(i).padStart(6, "0")}/`, title: `Apartamento com 3 quartos, prédio ${i}`, business: "sale", property_type: "apartment", price: 500_000 + i * 100,
  usable_area_m2: 80 + (i % 60), bedrooms: 3, parking_spaces: 2, neighborhood: i % 2 ? "Buritis" : "Nova Suíssa", city: "Belo Horizonte", latitude: -19.97 + i / 100_000, longitude: -43.96 - i / 90_000,
  advertiser_whatsapp: "31999990000", photos: ["https://img/a.jpg"], search_input: `${i % 2 ? "Buritis" : "Nova Suíssa"}, Belo Horizonte`, ...over,
});
const db = () => getDb();
const load = async () => (await db().select().from(sources).where(eq(sources.key, "apify-zap")))[0]!;
const state = async () => stateOf((await load()).assessment);
const collect = async (deadline = Date.now() + 45_000) => collectSource(await load(), null, deadline);
/** The pending run ends with these rows. */
const finish = (rows: Row[], status = "SUCCEEDED") => {
  apify.rows = rows;
  apify.runs.at(-1)!.status = status;
  apify.used += rows.length * 0.0004;
};
/** Rewinds the plan's clocks, so the next collection happens days later. */
async function daysLater(n: number) {
  const s = await state();
  const back = (iso: string) => new Date(Date.parse(iso) - n * 86_400_000).toISOString();
  const w = s.sweep!;
  const next = { ...s, dailyAt: s.dailyAt && back(s.dailyAt), sweep: { ...w, startedAt: back(w.startedAt), finishedAt: w.finishedAt && back(w.finishedAt) } };
  await db().update(sources).set({ assessment: { coleta: next } }).where(eq(sources.key, "apify-zap"));
  await db().execute(sql`update listings set last_seen_at = last_seen_at - make_interval(days => ${n})`);
}

describe("bulk collection", () => {
  const base = Array.from({ length: 450 }, (_, i) => row(i));
  beforeAll(async () => {
    await ensureSeeded();
    await db().insert(sources).values({ key: "apify-zap", adapter: "apify", name: "ZAP (Apify)", url: "dono~zap-venda", status: "ativa" });
  });

  it("starts with one sweep of the whole region, with the owner's filters and caps", async () => {
    expect(await collect()).toEqual({ status: "ok" });
    const [run] = apify.runs;
    expect(run.input).toMatchObject({ business: "sale", listingType: "used", minPrice: 450_000, maxPrice: 700_000, minArea: 70, minBedrooms: 2, minParking: 2, onlyNewListings: true, includeDetails: false });
    expect(run.input.locations).toContain("Nova Suíssa, Belo Horizonte");
    // A name the portal does not know would widen the search to the whole city.
    expect(run.input.locations).not.toContain("Boa Viagem, Belo Horizonte");
    expect(Number(run.caps.get("maxTotalChargeUsd"))).toBeLessThan(4.5);
    // Nothing else starts while it runs.
    expect(await collect()).toEqual({ status: "ok" });
    expect(apify.runs).toHaveLength(1);
  });

  it("stores the dataset over several steps, resuming where it stopped, without news notifications", async () => {
    finish(base);
    apify.failAt = 200;
    expect(await collect()).toEqual({ status: "ok" }); // the retry goes on from row 200
    expect(apify.pages).toEqual(["0", "200", "200", "400"]);
    expect(await db().select().from(listings)).toHaveLength(450);
    expect(await db().select().from(notifications)).toHaveLength(0);
    const raws = JSON.stringify((await db().select().from(listingsRaw).limit(50)).map((r) => r.payload));
    expect(raws).not.toMatch(/31999990000|photos/);
    // Second segment of the same sweep.
    expect(apify.runs.at(-1)!.input).toMatchObject({ listingType: "new_development" });
  });

  it("a step without time left stores nothing and asks to be called again", async () => {
    finish([row(900, { neighborhood: "Sion", search_input: "Sion, Belo Horizonte" })]);
    expect(await collect(Date.now() + 5_000)).toMatchObject({ status: "pending" });
    expect(await collect()).toEqual({ status: "ok" });
    expect((await state()).sweep).toMatchObject({ seed: true, complete: true });
  });

  it("daily run in monitor mode: a changed price becomes an event, absences mean nothing", async () => {
    await daysLater(1);
    if (apify.runs.at(-1)!.status === "RUNNING") finish([]);
    await collect();
    // The search without the parking filter may go first; end whatever is open until the daily run.
    for (let i = 0; i < 4 && (await state()).run?.mode !== "novidades"; i++) {
      finish([]);
      await collect();
    }
    expect(apify.runs.at(-1)!.input).toMatchObject({ onlyNewListings: true, listingType: "used" });
    finish([row(1, { price: 480_000 })]);
    await collect();
    const [l] = await db().select().from(listings).where(eq(listings.externalId, "9000001"));
    expect(l.salePriceCents).toBe(48_000_000);
    expect(await db().select().from(priceHistory).where(eq(priceHistory.listingId, l.id))).toHaveLength(2);
    expect((await state()).priceNews).toBe(1);
    expect((await db().select().from(listings).where(sql`status <> 'ativo'`))).toHaveLength(0);
  });

  it("only a complete later sweep marks absences; a followed home is 'conferir', never unavailable", async () => {
    const [gone] = await db().select().from(listings).where(eq(listings.externalId, "9000004"));
    const [fav] = await db().select().from(listings).where(eq(listings.externalId, "9000005"));
    const [list] = await db().select().from(favoriteLists).limit(1);
    await db().insert(favorites).values({ listId: list.id, propertyId: fav.propertyId! });
    const rest = base.filter((r) => !["9000004", "9000005"].includes(String(r.id)));
    const status = async (id: number) => (await db().select().from(listings).where(eq(listings.id, id)))[0].status;
    for (const expected of ["possivelmente_indisponivel", "indisponivel"]) {
      await daysLater(12);
      apify.used = 0.5;
      const previous = (await state()).sweep!.startedAt;
      for (let i = 0; i < 8; i++) {
        const s = await state();
        if (s.sweep?.marked && s.sweep.startedAt !== previous) break;
        if (apify.runs.at(-1)!.status === "RUNNING") finish(s.run?.mode === "varredura" && s.run.targets[0].segment === "usados" ? rest : [row(900, { neighborhood: "Sion" })]);
        if (s.run?.mode === "varredura" && !s.sweep?.seed) expect(await status(gone.id)).toBe(expected === "indisponivel" ? "possivelmente_indisponivel" : "ativo");
        await collect();
      }
      expect((await state()).sweep).toMatchObject({ seed: false, complete: true, marked: true });
      expect(await status(gone.id)).toBe(expected);
      expect(await status(fav.id)).toBe("possivelmente_indisponivel");
    }
    const told = await db().select().from(notifications).where(eq(notifications.propertyId, fav.propertyId!));
    expect(told.map((n) => n.kind)).toEqual(["conferir"]);
  });

  it("a followed home passes the filters even below the minimum price; the others do not", async () => {
    if (apify.runs.at(-1)!.status !== "RUNNING") {
      await daysLater(1);
      await collect();
    }
    finish([row(5, { price: 430_000 }), row(6, { price: 430_000 })]);
    await collect();
    const price = async (id: string) => (await db().select().from(listings).where(eq(listings.externalId, id)))[0].salePriceCents;
    expect([await price("9000005"), await price("9000006")]).toEqual([43_000_000, 50_060_000]);
  });

  it("card: base by bairro, credit and the next step; runs are logged", async () => {
    const o = await collectOverview();
    expect(o.byBairro.find((b) => b.name === "Buritis")?.active).toBeGreaterThan(0);
    expect(o.byBairro.find((b) => b.name === "Nova Suíça")?.active).toBeGreaterThan(0);
    expect(o.sources[0]).toMatchObject({ credit: { budgetUsd: 4.5 }, next: expect.any(String) });
    expect((await db().select().from(sourceRuns)).some((r) => r.fetched === 450)).toBe(true);
  });

  it("runs the store robot directly and follows each run in the same collection until the plan ends", async () => {
    await db().update(sources).set({ status: "pausada" }).where(eq(sources.key, "apify-zap"));
    const [zap] = await db().insert(sources).values({ key: "zap-robo", adapter: "apify", name: "ZAP Imóveis", url: "robo:omkar-cloud~zap-imoveis-scraper", status: "ativa" }).returning();
    Object.assign(apify, { runs: [], used: 0, rows: [], direct: [] });
    // A state left by another robot does not count for this one.
    const old = await state();
    await db().update(sources).set({ assessment: { coleta: { ...old, credit: { ...old.credit!, actor: "outro/robo" } } } }).where(eq(sources.id, zap.id));
    const step = () => collectSource(zap, null, Date.now() + 18_000, { wait: true });
    expect((await step()).status).toBe("pending"); // started
    expect(apify.direct[0]).toBe("/v2/acts/omkar-cloud~zap-imoveis-scraper");
    expect((await step()).status).toBe("pending"); // still running
    expect(apify.runs).toHaveLength(1);
    const modes: unknown[] = [];
    let status = "pending";
    for (let i = 0; i < 12 && status === "pending"; i++) {
      const run = apify.runs.at(-1)!;
      if (run.status === "RUNNING") {
        modes.push([run.input.listingType, run.input.minParking ?? null]);
        finish(modes.length === 1 ? [row(2_001, { neighborhood: "Sion", search_input: "Sion, Belo Horizonte" })] : [row(2_001 + modes.length)]);
      }
      status = (await step()).status;
    }
    expect(status).toBe("ok");
    expect(modes.slice(0, 3)).toEqual([["used", 2], ["new_development", 2], ["used", null]]);
    expect(modes.length).toBeLessThanOrEqual(4);
    // The account still shows no usage, but what was read already counts against the credit.
    const [stored] = await db().select().from(sources).where(eq(sources.id, zap.id));
    expect(stateOf(stored.assessment).credit!.usedUsd).toBeGreaterThan(0);
  });
});
