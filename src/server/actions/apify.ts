"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { apifyTaskId, parseApifyItems } from "@/domain/apify";
import { collectFiltersSchema, DEFAULT_COLLECT_FILTERS, keepListing, describeFilters, isDefaultFilters } from "@/domain/collect-filters";
import { basePricing, collectActor } from "@/domain/collect-actors";
import { actorPricing } from "@/domain/apify-budget";
import { optionalEnv } from "@/lib/env";
import { apifyTaskDeal, ApifySkip, fetchApifyItems, planApifyRun, RENT_TASK, startDailyApifyRun } from "../sources/apify-client";
import { taskActor } from "../sources/apify-api";
import { collectBulk } from "../collect/apify-bulk";
import { storeListings } from "../collect/source-run";
import { feedKey } from "../sources/registry";
import { getCollectFilters, saveCollectFilters } from "../collect-filters";
import { ActionError, parse, runAction } from "./run-action";

const taskSchema = z.string().trim().min(3, "Informe a tarefa do Apify.").max(300).refine((t) => apifyTaskId(t) != null, "Tarefa inválida: use o ID (ex.: usuario~zap-bh) ou o link da tarefa.");

const apifySchema = z.object({
  name: z.string().trim().min(3, "Dê um nome à fonte (ex.: ZAP via Apify).").max(80),
  task: taskSchema,
  confirm: z.literal(true, "Confirme que entende os riscos da coleta automática."),
});

async function load(task: string) {
  if (!optionalEnv("APIFY_TOKEN")) throw new ActionError("Defina a variável APIFY_TOKEN (token do Apify) antes de testar.");
  try {
    const [items, plan] = await Promise.all([fetchApifyItems(task), planApifyRun(task)]);
    const robot = await taskActor(task);
    const pricing = actorPricing(basePricing(robot.pricingInfos));
    const bulk = collectActor(robot.username, robot.name) && pricing.model === "per_item" ? `Robô reconhecido: o Radar monta a busca sozinho, com varredura da região inteira e novidades diárias, a US$ ${(pricing.perItemUsd * 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} por mil anúncios.` : null;
    const planNote = (await apifyTaskDeal(task)) === "RENTAL" ? RENT_TASK : bulk ? bulk : plan.run ? `Limite automático por execução: até ${plan.maxItems} anúncios e US$ ${plan.maxChargeUsd.toFixed(2)}, uma vez por dia.` : plan.reason;
    return { ...parseApifyItems(items), planNote };
  } catch (err) {
    if (err instanceof ApifySkip || err instanceof Error) throw new ActionError(err.message);
    throw err;
  }
}

/** Reads the last run of the task and shows what would be imported (nothing is stored). */
export async function testApifyTask(task: string) {
  return runAction("testApifyTask", async () => {
    const res = await load(parse(taskSchema, task));
    const filters = await getCollectFilters();
    const kept = res.listings.filter((l) => keepListing(l, filters));
    const dropped = res.listings.length - kept.length;
    return {
      provider: "Apify",
      count: kept.length,
      planNote: res.planNote,
      skipped: dropped ? { ...res.skipped, "fora dos filtros": dropped } : res.skipped,
      sample: kept.slice(0, 3).map((l) => ({ title: l.title, neighborhood: l.neighborhood, priceCents: l.salePriceCents })),
    };
  });
}

export async function addApifySource(input: z.input<typeof apifySchema>) {
  return runAction("addApifySource", async () => {
    const f = parse(apifySchema, input);
    const key = feedKey(f.name, "apify");
    const db = getDb();
    const [exists] = await db.select({ id: sources.id }).from(sources).where(eq(sources.key, key)).limit(1);
    if (exists) throw new ActionError("Já existe uma fonte com esse nome.");
    const task = apifyTaskId(f.task)!;
    if (optionalEnv("APIFY_TOKEN") && (await apifyTaskDeal(task, f.name)) === "RENTAL") throw new ActionError("Esta tarefa busca aluguel. Cadastre uma tarefa de venda.");
    const [source] = await db.insert(sources).values({ key, adapter: "apify", name: f.name, url: task, status: "ativa", authorization: "Coleta via Apify por decisão do dono (termos do portal não autorizam)." }).returning();
    // First run right away (with the automatic caps), so the next collection already has listings.
    if (!optionalEnv("APIFY_TOKEN")) return { key, note: null };
    let bulk: Awaited<ReturnType<typeof collectBulk>> = null;
    try {
      bulk = await collectBulk(source, Date.now() + 40_000, (b, quiet) => storeListings(source, b.listings, b.raws, { fullSnapshot: false, quiet }));
    } catch (err) {
      return { key, note: `Fonte cadastrada. A primeira execução fica para a próxima coleta: ${(err as Error).message}` };
    }
    return { key, note: bulk?.note ?? (await startDailyApifyRun(task, f.name)) };
  }, "/admin");
}

/** Saves the collection filters (null = back to the default). Used from the next robot run. */
export async function saveApifyFilters(input: z.input<typeof collectFiltersSchema> | null) {
  return runAction("saveApifyFilters", async () => {
    const f = input == null ? null : parse(collectFiltersSchema, input);
    if (f && f.vendaMin != null && f.vendaMax != null && f.vendaMax > 0 && f.vendaMin > f.vendaMax) throw new ActionError("O preço de venda mínimo é maior que o máximo.");
    await saveCollectFilters(f && !isDefaultFilters(f) ? f : null);
    return { summary: describeFilters(f ?? DEFAULT_COLLECT_FILTERS) };
  }, "/admin");
}
