/**
 * Visit times, calendar and map links. A visit is an instant (UTC in the database); everything
 * the owner types or reads is the wall clock of São Paulo, whatever the zone of server or browser.
 */
export const VISIT_TZ = "America/Sao_Paulo";
export const VISIT_MINUTES = 60;
const MIN = 60_000;
const DAY = 86_400_000;

const PARTS = new Intl.DateTimeFormat("en-CA", { timeZone: VISIT_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number };
function wallClock(at: Date): Wall {
  const p = Object.fromEntries(PARTS.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { y: p.year, mo: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Milliseconds that São Paulo is ahead of UTC at an instant (negative: −3 h today). */
function offsetMs(at: number): number {
  const w = wallClock(new Date(at));
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(at / 1000) * 1000;
}

/** "2026-12-22T14:30" typed as São Paulo time → instant; null when it is not a real date and time. */
export function parseLocalDateTime(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let t = wall - offsetMs(wall);
  t = wall - offsetMs(t);
  const out = new Date(t);
  // Rejects 30 February, 25:00 and the like, which Date.UTC would silently roll over.
  return Number.isFinite(t) && localInputValue(out) === value.trim().slice(0, 16) ? out : null;
}

/** Instant → value of an <input type="datetime-local"> in São Paulo time. */
export function localInputValue(at: Date): string {
  const w = wallClock(at);
  return `${pad(w.y, 4)}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`;
}

/** Calendar day in São Paulo, "YYYY-MM-DD". */
export const dayKey = (at: Date): string => localInputValue(at).slice(0, 10);

const WEEKDAY = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];

/** "ter., 22/12 às 14:30" (year added when it is not the current one). Same text on server and browser. */
export function formatVisit(at: Date, now?: Date): string {
  const w = wallClock(at);
  const year = now && wallClock(now).y !== w.y ? `/${w.y}` : "";
  return `${WEEKDAY[new Date(Date.UTC(w.y, w.mo - 1, w.d)).getUTCDay()]}, ${pad(w.d)}/${pad(w.mo)}${year} às ${pad(w.h)}:${pad(w.mi)}`;
}

export type AgendaGroup = "atrasada" | "hoje" | "semana" | "depois";
export const AGENDA_LABEL: Record<AgendaGroup, string> = { atrasada: "Aguardando sua resposta", hoje: "Hoje", semana: "Próximos 7 dias", depois: "Mais adiante" };

export const isOverdue = (at: Date, now: Date): boolean => at.getTime() + VISIT_MINUTES * MIN <= now.getTime();

/** Where a pending visit goes in the agenda. It only becomes overdue after it should have ended. */
export function agendaGroup(at: Date, now: Date): AgendaGroup {
  if (isOverdue(at, now)) return "atrasada";
  const days = (Date.parse(dayKey(at)) - Date.parse(dayKey(now))) / DAY;
  return days <= 0 ? "hoje" : days <= 7 ? "semana" : "depois";
}

export type PlaceRef = {
  street: string | null; number: string | null; neighborhood: string | null;
  lat: number | null; lng: number | null; geoPrecision: string | null;
  /** The source did not publish the address: never shown as if it were known. */
  addressHidden: boolean;
};

/** "Rua X, 100, Santo Antônio, Belo Horizonte, MG", or null when the street is unknown or hidden. */
export function fullAddress(p: PlaceRef): string | null {
  if (!p.street || p.addressHidden) return null;
  return [p.street, p.number, p.neighborhood, "Belo Horizonte", "MG"].filter(Boolean).join(", ");
}

/** What to ask a map for: the address, else an exact point, else the bairro; null = nothing known. */
export function mapsQuery(p: PlaceRef): string | null {
  const address = fullAddress(p);
  if (address) return address;
  if (p.geoPrecision === "exata" && !p.addressHidden && p.lat != null && p.lng != null) return `${p.lat},${p.lng}`;
  return p.neighborhood ? `${p.neighborhood}, Belo Horizonte, MG` : null;
}

export function mapsUrl(p: PlaceRef): string | null {
  const q = mapsQuery(p);
  return q ? `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: q })}` : null;
}

/** Google Maps takes at most 9 stops besides the destination. */
const MAX_STOPS = 10;

/** Driving route through the stops in the given order, from wherever the phone is; needs two stops. */
export function dayRouteUrl(stops: PlaceRef[]): string | null {
  const qs = stops.map(mapsQuery).filter((q): q is string => q != null).slice(0, MAX_STOPS);
  if (qs.length < 2) return null;
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination: qs.at(-1)!, waypoints: qs.slice(0, -1).join("|"), travelmode: "driving" })}`;
}

export type CalendarVisit = { id: number; at: Date; title: string; location: string | null; details: string };

/** 20261222T173000Z */
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const endOf = (at: Date) => new Date(at.getTime() + VISIT_MINUTES * MIN);

export function googleCalendarUrl(v: CalendarVisit): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: v.title, dates: `${utcStamp(v.at)}/${utcStamp(endOf(v.at))}`, ctz: VISIT_TZ, details: v.details });
  if (v.location) q.set("location", v.location);
  return `https://calendar.google.com/calendar/render?${q}`;
}

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n|\r/g, "\\n").replace(/([;,])/g, "\\$1");

/** RFC 5545: lines longer than 75 octets continue on the next one after a space. */
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 74) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  return [...out, cur].join("\r\n ");
}

/** One visit as an .ics file, with a reminder one hour before. */
export function visitIcs(v: CalendarVisit, now: Date): string {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Radar BH//Visitas//PT-BR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:visita-${v.id}@radar-bh`, `DTSTAMP:${utcStamp(now)}`, `DTSTART:${utcStamp(v.at)}`, `DTEND:${utcStamp(endOf(v.at))}`,
    `SUMMARY:${icsText(v.title)}`, v.location ? `LOCATION:${icsText(v.location)}` : null, v.details ? `DESCRIPTION:${icsText(v.details)}` : null,
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT1H", `DESCRIPTION:${icsText(v.title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].filter((l): l is string => l != null).map(fold).join("\r\n");
}
