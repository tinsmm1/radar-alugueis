import { describe, expect, it } from "vitest";
import { joinNotes, mergeFollowUp, type FollowUp } from "./tracking-merge";

const row = (over: Partial<FollowUp>): FollowUp => ({ stage: "analise", rating: null, condition: null, note: null, discardReason: null, sentToBrokerAt: null, folder: null, createdAt: new Date(5), updatedAt: new Date(5), ...over });

describe("merging two follow-ups of the same home", () => {
  it("keeps both notes without repeating text", () => {
    expect(joinNotes("Sol da manhã", "Ligar para Ana")).toBe("Sol da manhã\n\nLigar para Ana");
    expect(joinNotes("Sol da manhã, 2 vagas", "2 vagas")).toBe("Sol da manhã, 2 vagas");
    expect(joinNotes(" ", "x")).toBe("x");
    expect(joinNotes(null, "")).toBeNull();
  });
  it("keeps the more advanced stage in either direction, whichever is newer", () => {
    for (const [a, b] of [["visitado", "descartado"], ["proposta", "visitado"], ["agendado", "analise"]]) {
      expect(mergeFollowUp(row({ stage: a }), row({ stage: b, updatedAt: new Date(9) })).stage).toBe(a);
      expect(mergeFollowUp(row({ stage: b, updatedAt: new Date(9) }), row({ stage: a })).stage).toBe(a);
    }
  });
  it("a discard that no longer applies leaves its reason in the note", () => {
    expect(mergeFollowUp(row({ stage: "visitado", note: "Boa" }), row({ stage: "descartado", discardReason: "Barulho" }))).toMatchObject({ discardReason: null, note: "Boa\n\nMotivo de um descarte anterior: Barulho" });
    expect(mergeFollowUp(row({ stage: "descartado" }), row({ stage: "descartado", discardReason: "Barulho" }))).toMatchObject({ stage: "descartado", discardReason: "Barulho", note: null });
  });
  it("fills rating and condition from the other, and the survivor wins when both answered", () => {
    expect(mergeFollowUp(row({}), row({ rating: 4, condition: "novo" }))).toMatchObject({ rating: 4, condition: "novo" });
    expect(mergeFollowUp(row({ rating: 2 }), row({ rating: 4 })).rating).toBe(2);
  });
});
