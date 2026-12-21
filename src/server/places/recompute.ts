import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { refreshOpportunities } from "../collect/opportunities";
import { clearLayerCache } from "../map-layers";
import { withRunLock } from "../run-lock";
import { refreshPlaces } from "./refresh";

/** After an edit of the owner: distances and grades follow in the background; what does not fit continues in the next run. */
export function recomputeLater(): void {
  clearLayerCache();
  after(async () => {
    try {
      await withRunLock("collect", async () => {
        await refreshPlaces(Date.now() + 45_000);
        await refreshOpportunities();
      });
    } catch (err) {
      logger.warn({ msg: (err as Error).message.slice(0, 200) }, "places recompute failed");
    }
  });
}
