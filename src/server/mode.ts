import "server-only";

/** The Radar only buys. Kept for callers that still pass the old `modo` of the URL, which is ignored. */
export async function currentMode(fromUrl?: unknown): Promise<"compra"> {
  void fromUrl;
  return "compra";
}
