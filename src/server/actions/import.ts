"use server";
import { z } from "zod";
import { extractListing, type ListingDraft } from "@/domain/extract-listing";
import { pageSnapshotSchema } from "@/domain/page-snapshot";
import { FetchError } from "../http";
import { batchSchema, finishFavorites, finishSchema, folderStageSchema, importFavorites, setFolderStage } from "../import/favorites";
import { confirmedSchema, previewUrl, saveLink, type ConfirmedDraft, type LinkPreview } from "../import/link";
import { numbersSchema } from "@/lib/import-messages";
import { completeNumbers, pendingNumbers } from "../import/numbers";
import { processLater } from "../import/process";
import { hit } from "../rate-limit";
import { ActionError, parse, runAction } from "./run-action";

/** Pasted link → draft for the owner to check (nothing is stored). */
export async function previewLink(url: string) {
  return runAction("previewLink", async (): Promise<LinkPreview> => {
    const raw = parse(z.string().trim().min(4, "Cole o link do anúncio.").max(2000, "Link longo demais."), url);
    if (!(await hit("import:link", 60, 3600))) throw new ActionError("Muitos links em pouco tempo. Aguarde alguns minutos.");
    try {
      return await previewUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch (err) {
      if (err instanceof FetchError) throw new ActionError(err.message);
      throw err;
    }
  }, "/importar");
}

/** Page sent by the button in the bookmarks bar → draft (nothing is stored). */
export async function previewPage(snapshot: unknown) {
  return runAction("previewPage", async (): Promise<ListingDraft> => {
    const res = pageSnapshotSchema.safeParse(snapshot);
    if (!res.success) throw new ActionError("Os dados recebidos da página não estão no formato esperado. Atualize o botão na página Importar.");
    return extractListing(res.data);
  }, "/importar");
}

export async function saveImported(input: ConfirmedDraft) {
  return runAction("saveImported", async () => {
    const saved = await saveLink(parse(confirmedSchema, input));
    processLater();
    return saved;
  }, "/");
}

/** One batch of a favourites folder of the ZAP (called several times, then finishFavoritesSync). */
export async function importFavoritesBatch(input: unknown) {
  return runAction("importFavoritesBatch", async () => {
    const res = batchSchema.safeParse(input);
    if (!res.success) throw new ActionError("Os dados recebidos do ZAP não estão no formato esperado. Atualize o botão na página Importar.");
    return importFavorites(res.data);
  }, "/");
}

export async function finishFavoritesSync(input: unknown) {
  return runAction("finishFavoritesSync", async () => {
    const res = finishSchema.safeParse(input);
    if (!res.success) throw new ActionError("Não foi possível registrar a sincronização.");
    const done = await finishFavorites(res.data);
    processLater();
    return done;
  }, "/");
}

/** What a favourites folder means: "quero visitar" or "em análise". */
export async function chooseFolderStage(input: z.input<typeof folderStageSchema>) {
  return runAction("chooseFolderStage", async () => ({ moved: await setFolderStage(parse(folderStageSchema, input)) }), "/");
}

/** Street numbers read by the button on a search page of the ZAP (several batches). */
export async function saveNumbers(input: unknown) {
  return runAction("saveNumbers", async () => {
    const res = numbersSchema.safeParse(input);
    if (!res.success) throw new ActionError("Os dados recebidos do ZAP não estão no formato esperado. Atualize o botão na página Importar.");
    return { completed: await completeNumbers(res.data) };
  }, "/");
}

/** Ads whose own page the button should read, because the search results did not bring their number. */
export async function listPendingNumbers() {
  return runAction("listPendingNumbers", () => pendingNumbers(), "/importar");
}
