import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { continueRunLater } from "../collect/continue";
import { runProcessing } from "../collect/run";
import { BUSY, withRunLock } from "../run-lock";

const BUDGET_MS = 45_000;

/**
 * After the response: locate, analyse and grade the imported properties, then let the usual chain
 * finish what does not fit. Another run in progress is waited for (it may be past those stages).
 */
export function processLater(): void {
  after(async () => {
    const deadline = Date.now() + BUDGET_MS;
    try {
      for (;;) {
        const left = deadline - Date.now();
        const res = left > 8_000 ? await withRunLock("collect", () => runProcessing(left)) : BUSY;
        if (res !== BUSY) {
          if (res?.more) continueRunLater(1);
          return;
        }
        if (left <= 8_000) return continueRunLater(1);
        await new Promise((r) => setTimeout(r, 4_000));
      }
    } catch (err) {
      logger.warn({ msg: (err as Error).message }, "processing after import failed");
    }
  });
}
