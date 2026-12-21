/**
 * What is kept of a robot's row in listings_raw: enough to check a mapping later, without contact
 * data (LGPD) and without what the listing itself already stores (photos, texts). It cuts the
 * payload to a few hundred bytes, so thousands of listings fit the free database plan.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const CONTACT = /phone|telefone|whats|e-?mail|contact|celular|fone|creci|licen[cs]e/i;
const BULKY = /^(photos?|images?|imagens|fotos|medias?|videos?|virtual_?tours?|floor_?plans?|description|descricao|desc|stamps)$/i;
const MAX_TEXT = 200;
const MAX_LIST = 60;

export function trimRaw(v: unknown): unknown {
  if (typeof v === "string") return v.slice(0, MAX_TEXT);
  if (Array.isArray(v)) return v.slice(0, MAX_LIST).map(trimRaw);
  if (!isObj(v)) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => x != null && x !== "" && !(Array.isArray(x) && !x.length) && !CONTACT.test(k) && !BULKY.test(k))
      .map(([k, x]) => [k, trimRaw(x)]),
  );
}
