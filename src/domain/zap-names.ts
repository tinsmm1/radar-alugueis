import { normalizeText } from "./text";

/** ZAP's own spelling of a bairro, where it differs from the region's name (checked on the site). */
const ZAP_NAMES: Record<string, string> = { "nova suica": "Nova Suíssa" };

export const zapName = (bairro: string): string => ZAP_NAMES[normalizeText(bairro)] ?? bairro;

/** Bairros without a page of their own on the ZAP: asking for them makes a robot search the whole city, at the owner's cost. */
const NO_PAGE = new Set(["boa viagem", "mangabeiras"]);
export const hasZapPage = (bairro: string): boolean => !NO_PAGE.has(normalizeText(bairro));
