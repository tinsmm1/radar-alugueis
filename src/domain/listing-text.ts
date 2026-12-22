/**
 * Portuguese listing text → numbers and addresses. Every parser returns null when the text does
 * not state the value (never 0, never a guess): a wrong figure is worse than an empty field.
 */
const NUMBER = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)`;
/** Separators and filler allowed between a label and its amount ("Condomínio (mensal): R$ 804"). */
const GAP = String.raw`[\s:.|\-–(]*(?:(?:mensal|anual|por m[eê]s|por ano|aprox(?:imado|imadamente)?|valor|de|do|em|20\d{2}(?=\D{0,4}R\$))[\s:.|\-–)/]*)*`;
const SCALE = String.raw`(?:\s*(mil\b|milh(?:ão|ao|ões|oes)\b|mi\b))?`;
const NOT_MONEY = String.raw`(?![\d.,]*\s*(?:m²|m2|h\b|hs\b|horas|unidades|quartos|vagas|andares|%))`;

function cents(amount: string, scale: string | undefined): number | null {
  const n = Number(amount.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const factor = !scale ? 1 : /^mil$/i.test(scale) ? 1_000 : 1_000_000;
  return Math.round(n * factor * 100);
}

/** Amount after a label. Without "R$" only values ≥ R$ 50 count ("condomínio com 3 piscinas"). */
function moneyAfter(text: string, label: string): { cents: number; before: string; after: string } | null {
  const re = new RegExp(`(?:${label})${GAP}(?:(\\d{1,2})\\s*x\\s*(?:de\\s*)?)?(R\\$)?\\s*${NOT_MONEY}${NUMBER}${SCALE}`, "gi");
  for (const m of text.matchAll(re)) {
    const value = cents(m[3], m[4]);
    if (value == null || (!m[2] && value < 5_000)) continue;
    // "IPTU 10x de R$ 210": the instalments add up to the yearly amount.
    const times = m[1] ? Number(m[1]) : 0;
    const end = m.index + m[0].length;
    return { cents: times > 1 ? value * times : value, before: times > 1 ? "anual" : m[0], after: text.slice(end, end + 18) };
  }
  return null;
}

export function condoFromText(text: string): number | null {
  const r = moneyAfter(text, String.raw`\b(?:taxa de )?cond(?:om[ií]nio\b|\.|\b)`);
  return r && r.cents <= 5_000_000 ? r.cents : null;
}

/** IPTU and its period; the period stays null when the text does not say it. */
export function iptuFromText(text: string): { cents: number; period: "mensal" | "anual" | null } | null {
  const r = moneyAfter(text, String.raw`\bIPTU\b`);
  if (!r || r.cents > 10_000_000) return null;
  const after = /^\s*(?:\(|\/|por|ao|a\b)?\s*(ano|anual|anuais|m[eê]s|mensal|mensais)/i.exec(r.after)?.[1] ?? "";
  const said = `${after} ${/anual|por ano|mensal|por m[eê]s/i.exec(r.before)?.[0] ?? ""}`;
  return { cents: r.cents, period: /an[ou]/i.test(said) ? "anual" : /m[eê]s|mensal/i.test(said) ? "mensal" : null };
}

const MIN_SALE = 5_000_000;
/** Sale price: a labelled amount first, then the first amount of at least R$ 50 mil. */
export function salePriceFromText(text: string): number | null {
  const labelled = moneyAfter(text, String.raw`\b(?:pre[çc]o(?: de venda)?|valor(?: de venda| do im[óo]vel)?|venda|comprar?)\b`);
  if (labelled && labelled.cents >= MIN_SALE) return labelled.cents;
  for (const m of text.matchAll(new RegExp(String.raw`R\$\s*${NUMBER}${SCALE}`, "gi"))) {
    const value = cents(m[1], m[2]);
    const before = text.slice(Math.max(0, m.index - 25), m.index);
    if (value != null && value >= MIN_SALE && !/cond|iptu|entrada|parcela|renda|fgts/i.test(before)) return value;
  }
  return null;
}

/** Monthly rent stated in the text (used only to recognise a rental listing). */
export function rentFromText(text: string): number | null {
  const r = moneyAfter(text, String.raw`\b(?:aluguel|loca[çc][ãa]o|alugar)\b`);
  return r && r.cents < MIN_SALE ? r.cents : null;
}

export function areaFromText(text: string): number | null {
  const unit = String.raw`\s*(?:m²|m2\b|metros\b)`;
  const value = String.raw`(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?`;
  const tries = [
    String.raw`[áa]rea\s*(?:[úu]til|privativa|interna|constru[íi]da)[\s:]*(?:de\s*)?${value}${unit}`,
    String.raw`${value}${unit}\s*(?:de\s*)?(?:[áa]rea\s*)?(?:[úu]teis|[úu]til|privativ|constru[íi]d)`,
    `${value}${unit}`,
  ];
  for (const t of tries) {
    for (const m of text.matchAll(new RegExp(t, "gi"))) {
      const n = Number(`${m[1].replace(/\./g, "")}.${m[2] ?? 0}`);
      if (n >= 15 && n <= 3_000) return n;
    }
  }
  return null;
}

const WORDS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, "três": 3, tres: 3, quatro: 4, cinco: 5, seis: 6 };
const ROOM = {
  bedrooms: String.raw`(?:quartos?|qtos?|dormit[óo]rios?|dorms?)`,
  suites: String.raw`su[íi]tes?`,
  bathrooms: String.raw`(?:banheiros?|banhos?|wcs?)`,
  parking: String.raw`(?:vagas?|garagens?|garagem)`,
} as const;

/** "3 quartos", "três quartos", "Quartos: 3" and label/value pairs on separate lines. */
export function countFromText(text: string, what: keyof typeof ROOM): number | null {
  const label = ROOM[what];
  const inline = new RegExp(String.raw`(?<![\d.,])(\d{1,2}|${Object.keys(WORDS).join("|")})(?:\s*\([^)]{1,8}\))?[ \t]+(?:amplos |bons |[óo]timos )?${label}(?![\p{L}\d])`, "iu").exec(text);
  const valid = (raw: string | undefined) => {
    const n = raw == null ? NaN : (WORDS[raw.toLowerCase()] ?? Number(raw));
    return Number.isInteger(n) && n >= 0 && n <= 20 ? n : null;
  };
  if (inline) return valid(inline[1]);
  const colon = new RegExp(String.raw`(?<![\p{L}])${label}(?:\s+(?:na|de)\s+garagem)?[ \t]*:[ \t]*(\d{1,2})(?!\d)`, "iu").exec(text);
  if (colon) return valid(colon[1]);
  // Fact tables: the number is on the line above or below the label; both filled is ambiguous.
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => new RegExp(`^${label}$`, "iu").test(l));
  if (i < 0) return null;
  const digits = (l: string | undefined) => (l && /^\d{1,2}$/.test(l) ? l : undefined);
  const [above, below] = [digits(lines[i - 1]), digits(lines[i + 1])];
  return above && below ? null : valid(above ?? below);
}

const ORDINAL: Record<string, number> = { primeiro: 1, segundo: 2, terceiro: 3, quarto: 4, quinto: 5, sexto: 6, "sétimo": 7, setimo: 7, oitavo: 8, nono: 9, "décimo": 10, decimo: 10 };
const SHARED = /(sal[ãa]o|lazer|academia|piscina|terra[çc]o|garagem|vagas?|portaria|festas|playground|lojas?)[^.\n]{0,40}$/i;

/** Floor of the apartment ("7º andar", "terceiro andar", "Andar: 5"); 0 = térreo. */
export function floorFromText(text: string): number | null {
  const res = [
    /(?<![\d.,])(\d{1,2})\s*(?:º|°|ª|o|\.º)\s*andar(?!es)/gi,
    new RegExp(`(?<!\\p{L})(${Object.keys(ORDINAL).join("|")})\\s+andar(?!es)`, "giu"),
    /(?<!\p{L})andar\s*:?\s*(\d{1,2})(?!\d|\s*(?:por|unid|apart))/giu,
    /(?:apartamento|apto\.?|im[óo]vel|unidade|andar|pavimento)\s+(t[ée]rreo)(?!\p{L})/giu,
  ];
  for (const re of res) {
    for (const m of text.matchAll(re)) {
      if (SHARED.test(text.slice(Math.max(0, m.index - 60), m.index))) continue;
      const raw = m[1].toLowerCase();
      const n = /^t[ée]rreo$/.test(raw) ? 0 : (ORDINAL[raw] ?? Number(raw));
      if (Number.isInteger(n) && n >= 0 && n <= 60) return n;
    }
  }
  return null;
}

const STREET = /(?<![\p{L}])(Rua|R\.|Avenida|Av\.?|Alameda|Al\.|Travessa|Tv\.|Pra[çc]a|Rodovia|Estrada)\s+(\p{Lu}[^,\n|•–;()]{1,60}?)(?=\s*(?:[,\n|•–;()]|\s-\s|\.\s|\.?$|\s(?:no|na|em|pr[óo]xim[oa]|bairro|com|entre|n[º°])\s))(?:\s*,?\s*(?:n[º°.]?\s*)?(\d{1,5})(?!\d|\s*(?:m²|m2|quartos)))?/u;

export function streetFromText(text: string): { street: string; number: string | null } | null {
  const m = STREET.exec(text);
  if (!m) return null;
  const inline = /^(.*?)\s+(\d{1,5})$/.exec(m[2]);
  return { street: `${m[1]} ${(inline ? inline[1] : m[2]).trim()}`, number: m[3] ?? (inline ? inline[2] : null) };
}

const STREETISH = /^(rua|r\.|avenida|av\.?|alameda|travessa|pra[çc]a|rodovia|estrada|cep)(\s|$)/i;

/** "Rua X, 10 - Buritis, Belo Horizonte - MG" → Buritis; also "no bairro Buritis". */
export function neighborhoodFromText(text: string): string | null {
  for (const m of text.matchAll(/([^\n|•]{2,120}?)\s*[,\-–/]\s*Belo Horizonte/giu)) {
    const seg = m[1].split(/\s[-–]\s|,|\s(?:em|no|na|bairro)\s/i).pop()?.trim().replace(/^(?:bairro|em|no|na)\s+/i, "") ?? "";
    if (/^\p{Lu}[\p{L}'. ]{2,40}$/u.test(seg) && !STREETISH.test(seg) && seg.split(/\s+/).length <= 5) return seg;
  }
  const named = /\b[Bb]airro:?\s+((?:(?:d[aeo]s?|\p{Lu}[\p{L}']+)(?: (?=\p{Lu}|d[aeo]s? \p{Lu}))?){1,5})/u.exec(text);
  return named ? named[1].trim() : null;
}
