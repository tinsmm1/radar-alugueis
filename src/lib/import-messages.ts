import { z } from "zod";
import { zapFolderSchema, MAX_FAVORITES, SYNC_BATCH, type ZapItem } from "@/domain/zap-favorites";

const adId = z.string().regex(/^\d{8,12}$/);
/** Street number of an ad of the ZAP, read from its search results. */
export const numberSchema = z.object({ id: adId, number: z.string().regex(/^\d{1,6}$/), street: z.string().trim().max(200) });
export const NUMBERS_BATCH = 150;
export const numbersSchema = z.object({ items: z.array(numberSchema).max(NUMBERS_BATCH), seen: z.array(adId).max(8_000) });
/** Answer of the Radar to the button: read the region's lists first (`lista`) or only these ads. */
export const missingMessage = (ids: string[], lista = false) => ({ radar: "faltam", ids, lista });
/** With more ads than this missing, the lists (30 ads a page) come first. */
export const LISTS_ABOVE = 200;
/** Ads opened one by one per click: the portal slows down whoever reads too fast. */
export const OPEN_PER_CLICK = 80;

/** What the bookmarklet sends to /receber. The contents are validated in full on the server. */
export const messageSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("inicio"), pasta: zapFolderSchema }),
  z.object({ tipo: z.literal("progresso"), texto: z.string().max(200), feitos: z.number(), total: z.number() }),
  z.object({ tipo: z.literal("itens"), pasta: zapFolderSchema, itens: z.array(z.custom<ZapItem>((v) => typeof v === "object" && v !== null)).min(1).max(MAX_FAVORITES), completo: z.boolean(), aviso: z.string().max(300) }),
  z.object({ tipo: z.literal("enderecos") }),
  z.object({ tipo: z.literal("numeros"), itens: z.array(numberSchema).max(5_000), vistos: z.array(adId).max(8_000).default([]), fim: z.boolean().default(true), aviso: z.string().max(300) }),
  z.object({ tipo: z.literal("pagina"), pagina: z.unknown() }),
  z.object({ tipo: z.literal("erro"), texto: z.string().max(300) }),
]);
export type ImportMessage = z.infer<typeof messageSchema>;
export type ItemsMessage = Extract<ImportMessage, { tipo: "itens" }>;
export type NumbersMessage = Extract<ImportMessage, { tipo: "numeros" }>;

/** The hosting accepts requests up to 4.5 MB: batches are cut by count and by size. */
const MAX_BATCH_CHARS = 2_500_000;

export function batches(items: ZapItem[]): ZapItem[][] {
  const out: ZapItem[][] = [];
  let size = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length;
    const last = out[out.length - 1];
    if (last && last.length < SYNC_BATCH && size + n <= MAX_BATCH_CHARS) {
      last.push(item);
      size += n;
    } else {
      out.push([item]);
      size = n;
    }
  }
  return out;
}

/** Only an http(s) origin is accepted as the page that opened the window. */
export function originParam(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) && u.origin === value ? value : null;
  } catch {
    return null;
  }
}
