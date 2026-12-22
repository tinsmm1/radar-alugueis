import { normalizeText } from "./text";

/** ZAP's own spelling of a bairro, where it differs from the region's name (checked on the site). */
const ZAP_NAMES: Record<string, string> = { "nova suica": "Nova Suíssa" };

export const zapName = (bairro: string): string => ZAP_NAMES[normalizeText(bairro)] ?? bairro;
