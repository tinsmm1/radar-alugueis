import { isStage, type TrackStage } from "./tracking";

export type FollowUp = {
  stage: string; rating: number | null; condition: string | null; note: string | null; discardReason: string | null;
  sentToBrokerAt: Date | null; folder: string | null; createdAt: Date; updatedAt: Date;
};

/** How far each stage is. "descartado" is not progress: a duplicate ad discarded early must not hide a visited home. */
const PROGRESS: Record<TrackStage, number> = { descartado: 0, analise: 1, quero_visitar: 2, agendado: 3, visitado: 4, proposta: 5 };
const progress = (s: string) => (isStage(s) ? PROGRESS[s] : -1);

/** Both texts, unless one already contains the other. */
export function joinNotes(a: string | null, b: string | null): string | null {
  const x = a?.trim() ?? "";
  const y = b?.trim() ?? "";
  if (!x || !y) return x || y || null;
  return x.includes(y) ? x : y.includes(x) ? y : `${x}\n\n${y}`;
}

/** Follow-up of one home that was tracked twice; `mine` is the surviving property and wins when both answered. */
export function mergeFollowUp(mine: FollowUp, theirs: FollowUp): FollowUp {
  const [ahead, behind] = progress(theirs.stage) > progress(mine.stage) ? [theirs, mine] : [mine, theirs];
  const discarded = ahead.stage === "descartado";
  // The reason of a discard that no longer applies is still something the owner wrote.
  const oldReason = !discarded && behind.stage === "descartado" && behind.discardReason ? `Motivo de um descarte anterior: ${behind.discardReason}` : null;
  return {
    stage: ahead.stage,
    discardReason: discarded ? joinNotes(mine.discardReason, theirs.discardReason) : null,
    note: joinNotes(joinNotes(mine.note, theirs.note), oldReason),
    rating: mine.rating ?? theirs.rating,
    condition: mine.condition ?? theirs.condition,
    sentToBrokerAt: mine.sentToBrokerAt ?? theirs.sentToBrokerAt,
    folder: mine.folder ?? theirs.folder,
    createdAt: mine.createdAt < theirs.createdAt ? mine.createdAt : theirs.createdAt,
    updatedAt: mine.updatedAt > theirs.updatedAt ? mine.updatedAt : theirs.updatedAt,
  };
}
