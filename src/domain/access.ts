/** Cookie that remembers when the owner last opened the home page ("<previous>.<current>", epoch ms). */
export const ACCESS_COOKIE = "radar_acesso";
/** Page loads closer than this belong to the same access. */
const GAP_MS = 30 * 60_000;

/** `since`: last page load of the previous access (null on the first one); `value`: what to store now. */
export function readAccess(raw: string | undefined, now: number): { since: number | null; value: string } {
  const m = /^(\d{0,15})\.(\d{1,15})$/.exec(raw ?? "");
  const previous = m?.[1] ? Number(m[1]) : null;
  const current = m ? Number(m[2]) : null;
  if (current == null || current > now) return { since: null, value: `.${now}` };
  const since = now - current > GAP_MS ? current : previous;
  return { since, value: `${since ?? ""}.${now}` };
}
