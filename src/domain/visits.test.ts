import { afterEach, describe, expect, it } from "vitest";
import { agendaGroup, dayKey, dayRouteUrl, formatVisit, fullAddress, googleCalendarUrl, localInputValue, mapsQuery, parseLocalDateTime, visitIcs, type PlaceRef } from "./visits";

const at = (s: string) => parseLocalDateTime(s)!;
const place = (over: Partial<PlaceRef> = {}): PlaceRef => ({ street: "Rua Carlos Gomes", number: "100", neighborhood: "Santo Antônio", lat: -19.94, lng: -43.94, geoPrecision: "exata", addressHidden: false, ...over });

describe("São Paulo wall clock", () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
    if (tz === undefined) delete process.env.TZ;
  });

  it.each(["UTC", "America/Sao_Paulo", "Asia/Tokyo", "America/Los_Angeles"])("reads and shows the same time with the machine in %s", (zone) => {
    process.env.TZ = zone;
    expect(at("2026-12-22T14:30").toISOString()).toBe("2026-12-22T17:30:00.000Z");
    expect(localInputValue(new Date("2026-12-22T17:30:00Z"))).toBe("2026-12-22T14:30");
    expect(formatVisit(new Date("2026-12-22T17:30:00Z"))).toBe("ter., 22/12 às 14:30");
  });

  it("keeps the local day late at night, when UTC is already tomorrow", () => {
    const late = at("2026-12-31T22:15");
    expect(late.toISOString()).toBe("2027-01-01T01:15:00.000Z");
    expect(dayKey(late)).toBe("2026-12-31");
    expect(formatVisit(late, at("2027-01-02T10:00"))).toBe("qui., 31/12/2026 às 22:15");
    expect(localInputValue(at("2026-12-22T00:00"))).toBe("2026-12-22T00:00");
  });

  it("uses the offset of the date, not a fixed one (daylight saving existed until 2019)", () => {
    expect(at("2018-12-22T14:30").toISOString()).toBe("2018-12-22T16:30:00.000Z");
  });

  it.each(["", "amanhã", "2026-02-30T10:00", "2026-12-22T25:00", "2026-13-01T10:00", "2026-12-22"])("rejects %j", (v) => expect(parseLocalDateTime(v)).toBeNull());
});

describe("agenda groups", () => {
  const now = at("2026-12-22T21:30"); // already the 23rd in UTC
  it.each([
    ["2026-12-22T09:00", "atrasada"], ["2026-12-22T21:00", "hoje"], ["2026-12-22T23:30", "hoje"], ["2026-12-23T00:10", "semana"],
    ["2026-12-29T23:00", "semana"], ["2026-12-30T08:00", "depois"],
  ])("%s → %s", (v, group) => expect(agendaGroup(at(v), now)).toBe(group));
});

describe("links", () => {
  it("never presents a hidden or missing address as known", () => {
    expect(fullAddress(place())).toBe("Rua Carlos Gomes, 100, Santo Antônio, Belo Horizonte, MG");
    expect(fullAddress(place({ addressHidden: true }))).toBeNull();
    expect(mapsQuery(place({ addressHidden: true }))).toBe("Santo Antônio, Belo Horizonte, MG");
    expect(mapsQuery(place({ street: null }))).toBe("-19.94,-43.94");
    expect(mapsQuery(place({ street: null, geoPrecision: "bairro", neighborhood: null }))).toBeNull();
  });

  it("routes a day in visiting order", () => {
    const url = new URL(dayRouteUrl([place({ number: "1" }), place({ number: "2" }), place({ number: "3" })])!);
    expect(url.searchParams.get("waypoints")!.split("|").map((s) => s.split(", ")[1])).toEqual(["1", "2"]);
    expect(url.searchParams.get("destination")).toContain(", 3, ");
    expect(dayRouteUrl([place()])).toBeNull();
  });

  const visit = { id: 7, at: at("2026-12-22T14:30"), title: "Visita: Apto; 3 quartos, Sion", location: "Rua A, 1", details: "Linha 1\nLinha 2 com texto bastante longo para passar de setenta e cinco octetos, ção ção ção" };
  it("Google Calendar gets the instant in UTC", () => {
    const q = new URL(googleCalendarUrl(visit)).searchParams;
    expect(q.get("action")).toBe("TEMPLATE");
    expect(q.get("dates")).toBe("20261222T173000Z/20261222T183000Z");
  });

  it(".ics has UTC times, escaped text and folded lines", () => {
    const ics = visitIcs(visit, new Date("2026-12-21T12:00:00Z"));
    expect(ics).toContain("DTSTART:20261222T173000Z\r\nDTEND:20261222T183000Z\r\n");
    expect(ics).toContain("SUMMARY:Visita: Apto\\; 3 quartos\\, Sion");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const l of ics.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n /g, "")).toContain("DESCRIPTION:Linha 1\\nLinha 2 com texto");
  });
});
