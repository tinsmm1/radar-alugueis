"use server";
import { z } from "zod";
import { whatsappNumber } from "@/domain/broker";
import { checklistSchema, compactChecklist, CONDITIONS, NOTE_MAX, STAGES } from "@/domain/tracking";
import { parseLocalDateTime } from "@/domain/visits";
import { addVisit, dropVisit, ensureTracked, finishVisit, markSentToBroker, moveStage, moveVisit, patchTracking, trackAllFavorites } from "../tracking/mutations";
import { recomputeLater } from "../places/recompute";
import { ActionError, parse, runAction } from "./run-action";

const id = z.int().positive();
const text = (max: number) => z.string().trim().max(max, `Texto longo demais (máximo de ${max.toLocaleString("pt-BR")} caracteres).`).transform((s) => s || null);
const rating = z.int().min(1, "A nota vai de 1 a 5.").max(5, "A nota vai de 1 a 5.").nullable();

/** Adds the property to "Meus imóveis" (stage "analise"). */
export async function startTracking(propertyId: number) {
  return runAction("startTracking", async () => ensureTracked(parse(id, propertyId)));
}

export async function setStage(propertyId: number, stage: (typeof STAGES)[number], discardReason?: string) {
  return runAction("setStage", () => moveStage(parse(id, propertyId), parse(z.enum(STAGES), stage), parse(text(500), discardReason ?? "")));
}

export async function setRating(propertyId: number, value: number | null) {
  return runAction("setRating", () => patchTracking(parse(id, propertyId), { rating: parse(rating, value) }));
}

export async function setCondition(propertyId: number, value: (typeof CONDITIONS)[number] | null) {
  return runAction("setCondition", async () => {
    await patchTracking(parse(id, propertyId), { condition: parse(z.enum(CONDITIONS).nullable(), value) });
    recomputeLater();
  });
}

/** Floor confirmed by the owner (0 = ground floor); wins over the listing's in the noise estimate. */
export async function setFloor(propertyId: number, value: number | null) {
  return runAction("setFloor", async () => {
    await patchTracking(parse(id, propertyId), { floor: parse(z.int("Andar inválido.").min(0, "Andar inválido.").max(100, "Andar inválido.").nullable(), value) });
    recomputeLater();
  });
}

export async function setNote(propertyId: number, note: string) {
  return runAction("setNote", () => patchTracking(parse(id, propertyId), { note: parse(text(NOTE_MAX), note) }));
}

/** Only after the owner confirms that the message was really sent. */
export async function confirmSentToBroker(propertyIds: number[]) {
  return runAction("confirmSentToBroker", () => markSentToBroker(parse(z.array(id).min(1, "Selecione ao menos um imóvel.").max(100, "Selecione até 100 imóveis."), propertyIds)));
}

export async function trackFavorites() {
  return runAction("trackFavorites", trackAllFavorites);
}

const visitSchema = z.object({
  /** Value of the datetime-local input: São Paulo wall clock, no zone. */
  at: z.string().max(30),
  brokerName: text(120),
  brokerPhone: z.string().trim().max(30, "Telefone longo demais.").transform((s) => s || null),
});
export type VisitForm = z.input<typeof visitSchema>;

function visitInput(raw: VisitForm) {
  const v = parse(visitSchema, raw);
  const at = parseLocalDateTime(v.at);
  if (!at) throw new ActionError("Informe uma data e um horário válidos.");
  if (Math.abs(at.getTime() - Date.now()) > 366 * 86_400_000) throw new ActionError("Confira o ano da visita.");
  if (v.brokerPhone && !whatsappNumber(v.brokerPhone)) throw new ActionError("Telefone do corretor inválido. Use DDD e número, por exemplo (31) 99999-9999.");
  return { at, brokerName: v.brokerName, brokerPhone: v.brokerPhone };
}

export async function scheduleVisit(propertyId: number, visit: VisitForm) {
  return runAction("scheduleVisit", () => addVisit(parse(id, propertyId), visitInput(visit)));
}

export async function rescheduleVisit(visitId: number, visit: VisitForm) {
  return runAction("rescheduleVisit", () => moveVisit(parse(id, visitId), visitInput(visit)));
}

export async function cancelVisit(visitId: number) {
  return runAction("cancelVisit", () => dropVisit(parse(id, visitId)));
}

const doneSchema = z.object({ comment: text(4000), rating, checklist: checklistSchema });
export async function completeVisit(visitId: number, report: z.input<typeof doneSchema>) {
  return runAction("completeVisit", () => {
    const r = parse(doneSchema, report);
    return finishVisit(parse(id, visitId), { comment: r.comment, rating: r.rating, checklist: compactChecklist(r.checklist) });
  });
}
