import type { Profile } from "./profile";
import { maxCashPrice } from "./purchase";

/** Highest price whose total (ITBI, deed and registry included) the money available for a cash purchase covers. */
export const maxPriceFor = (p: Pick<Profile, "savingsCents">): number | null => (p.savingsCents ? maxCashPrice(p.savingsCents) : null);
