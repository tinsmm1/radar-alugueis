import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { draftToListing, extractListing, IMPORT_TYPES, type ListingDraft } from "@/domain/extract-listing";
import { FEATURES, httpUrl } from "@/domain/listing";
import { canonicalUrl, htmlToSnapshot, refusalReason } from "@/domain/page-snapshot";
import { assertPublicUrl, decodeText, FetchError, safeFetch } from "../http";
import { firstRead } from "@/domain/link-reread";
import { dayKey } from "@/domain/visits";
import { rememberRead } from "../follow/link-state";
import { importSource, startTracking, storeImported } from "./store";

export type LinkPreview = { status: "lido"; draft: ListingDraft } | { status: "recusado"; reason: string; url: string };

/** Reads a pasted link once, identified as the Radar. A refusal is reported, never worked around. */
export async function previewUrl(raw: string): Promise<LinkPreview> {
  const url = assertPublicUrl(raw).toString();
  try {
    const res = await safeFetch(url, { maxBytes: 6 * 1024 * 1024, timeoutMs: 25_000, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" });
    if (res.status === 200 && res.contentType && !/html/i.test(res.contentType)) return { status: "recusado", url, reason: "O endereço não é uma página de anúncio." };
    // The charset is often declared only in the document; decodeText falls back to Latin-1.
    const snap = htmlToSnapshot(decodeText(res.body, res.contentType), res.url);
    const reason = refusalReason(res.status, snap);
    return reason ? { status: "recusado", url, reason } : { status: "lido", draft: { ...extractListing(snap), url } };
  } catch (err) {
    if (err instanceof FetchError) return { status: "recusado", url, reason: err.message };
    return { status: "recusado", url, reason: "O site não respondeu a tempo ou recusou a conexão." };
  }
}

const cents = (max: number) => z.int("Use números inteiros.").min(0, "Valor inválido.").max(max, "Valor alto demais.").nullable();
const count = z.int("Use números inteiros.").min(0, "Quantidade inválida.").max(50, "Quantidade alta demais.").nullable();
const words = (max: number) => z.string().trim().max(max).nullable().transform((s) => s || null);

/** The draft as the owner confirmed it. */
export const confirmedSchema = z.object({
  url: httpUrl, title: words(300), description: words(20_000),
  type: z.enum(IMPORT_TYPES, "Escolha apartamento, cobertura ou área privativa."),
  salePriceCents: z.int("Informe o preço de venda.").min(1_000_000, "Preço de venda muito baixo.").max(100_000_000_000, "Preço alto demais."),
  condoCents: cents(50_000_000), iptuCents: cents(100_000_000), iptuPeriod: z.enum(["mensal", "anual"]).nullable(),
  areaM2: z.number("Informe a área em m².").positive("Área inválida.").max(100_000).nullable(),
  bedrooms: count, suites: count, bathrooms: count, parking: count, floor: z.int().min(0).max(100, "Andar inválido.").nullable(),
  features: z.array(z.enum(FEATURES)).max(30), photos: z.array(httpUrl).max(40),
  street: words(200), number: words(20), neighborhood: z.string("Informe o bairro.").trim().min(2, "Informe o bairro.").max(120), city: words(120),
  /** Price read from the page, before the owner's corrections. */
  readPriceCents: cents(100_000_000_000).default(null),
  lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable(), approximate: z.boolean(),
});
export type ConfirmedDraft = z.input<typeof confirmedSchema>;

/** Saves a confirmed draft; the same link again updates the same listing. */
export async function saveLink(d: z.output<typeof confirmedSchema>): Promise<{ propertyId: number | null; created: boolean }> {
  const source = await importSource("link");
  const externalId = `link-${createHash("sha256").update(canonicalUrl(d.url)).digest("hex").slice(0, 32)}`;
  const listing = draftToListing({ ...d, refusal: null, deal: "venda", city: d.city ?? "Belo Horizonte" }, externalId, d.type);
  if (!listing) throw new Error("Confirmed draft did not normalize");
  const stored = await storeImported(source, [listing], { [externalId]: { url: d.url, andar: d.floor } });
  await rememberRead(externalId, firstRead(dayKey(new Date()), d.readPriceCents));
  const propertyId = stored.propertyOf.get(externalId) ?? null;
  if (propertyId != null) await startTracking([{ propertyId, stage: "analise", folder: null }]);
  return { propertyId, created: stored.created > 0 };
}
