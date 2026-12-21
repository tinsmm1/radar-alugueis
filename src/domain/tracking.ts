import { z } from "zod";

/** The purchase funnel. Shared contract of import, board, agenda and comparison. */
export const STAGES = ["analise", "quero_visitar", "agendado", "visitado", "proposta", "descartado"] as const;
export type TrackStage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<TrackStage, string> = {
  analise: "Em análise",
  quero_visitar: "Quero visitar",
  agendado: "Visita agendada",
  visitado: "Já visitei",
  proposta: "Proposta",
  descartado: "Descartado",
};

/** State of the apartment, judged by the owner from photos or at the visit (portals rarely state it). */
export const CONDITIONS = ["novo", "reformado", "conservado", "precisa_reforma"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABEL: Record<Condition, string> = { novo: "Novo", reformado: "Reformado", conservado: "Conservado", precisa_reforma: "Precisa de reforma" };

/** "Apartamento grande" for the owner: above this many m². */
export const LARGE_AREA_M2 = 90;

/** Room for two merged notes. */
export const NOTE_MAX = 5_000;

export const isStage = (v: unknown): v is TrackStage => STAGES.includes(v as TrackStage);
export const isCondition = (v: unknown): v is Condition => CONDITIONS.includes(v as Condition);
export const isLargeArea = (m2: number | null | undefined): boolean => m2 != null && m2 > LARGE_AREA_M2;

export type VisitStatus = "agendada" | "realizada" | "cancelada";

/**
 * Stage after a visit is cancelled. Only "agendado" depends on a pending visit: without another
 * one the property goes back to "já visitei" (when it was visited before) or "quero visitar".
 */
export function stageAfterCancel(stage: TrackStage, left: { pending: number; done: number }): TrackStage {
  if (stage !== "agendado" || left.pending > 0) return stage;
  return left.done > 0 ? "visitado" : "quero_visitar";
}

/** What to check at a visit, in the order the owner walks through it. */
export const CHECKLIST = [
  { key: "carregador", label: "Carregador de carro elétrico na garagem", hint: "Já existe tomada? Há viabilidade de instalar (quadro, distância até a vaga, regra do condomínio)?", important: true },
  { key: "vaga", label: "Vaga de garagem", hint: "Tamanho, cobertura, livre ou presa, manobra" },
  { key: "sol", label: "Sol e ventilação", hint: "Posição do sol, janelas, circulação de ar" },
  { key: "barulho_aberta", label: "Barulho com as janelas abertas", hint: "Rua, vizinhos, bares, obras" },
  { key: "barulho_fechada", label: "Barulho com as janelas fechadas", hint: "Feche tudo e escute nos quartos" },
  { key: "elevador", label: "Elevador", hint: "Quantidade, estado, capacidade" },
  { key: "infiltracao", label: "Infiltração e umidade", hint: "Tetos, banheiros, rodapés, armários" },
  { key: "agua", label: "Pressão da água", hint: "Abra torneiras e chuveiros ao mesmo tempo" },
  { key: "eletrica", label: "Elétrica e quadro de luz", hint: "Disjuntores, fiação, quantidade de tomadas" },
  { key: "reforma", label: "Reforma necessária", hint: "O que precisa mudar e quanto deve custar" },
  { key: "areas_comuns", label: "Áreas comuns", hint: "Estado de conservação, portaria, fachada" },
  { key: "taxa_extra", label: "Taxa extra ou obra aprovada", hint: "Pergunte ao síndico e peça as últimas atas" },
  { key: "documentacao", label: "Documentação e matrícula", hint: "Matrícula atualizada, ônus, débitos, inventário" },
  { key: "entorno", label: "Rua e entorno (dia e noite)", hint: "Movimento, iluminação e sensação ao caminhar nos dois horários" },
  { key: "vizinhanca", label: "Vizinhança a pé", hint: "Subidas, calçadas, comércio por perto" },
  { key: "academia", label: "Academia", hint: "Caminhe até ela e confira horário e preço" },
  { key: "mercado", label: "Mercado", hint: "Distância real e variedade" },
] as const satisfies ReadonlyArray<{ key: string; label: string; hint: string; important?: boolean }>;
export type ChecklistKey = (typeof CHECKLIST)[number]["key"];

export const CHECK_STATUS = ["bom", "atencao", "ruim"] as const;
export type CheckStatus = (typeof CHECK_STATUS)[number];
export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = { bom: "Bom", atencao: "Atenção", ruim: "Ruim" };

const checkItem = z.object({
  status: z.enum(CHECK_STATUS).optional(),
  note: z.string().trim().max(500, "Observação longa demais (máximo de 500 caracteres).").optional(),
});
const CHECK_KEYS = CHECKLIST.map((c) => c.key) as [ChecklistKey, ...ChecklistKey[]];
export const checklistSchema = z.object({
  items: z.partialRecord(z.enum(CHECK_KEYS), checkItem).default({}),
  /** Estimated cost of the renovation, integer cents; absent = not estimated. */
  renovationCents: z.int().min(0).max(1_000_000_000, "Custo de reforma alto demais.").nullable().default(null),
});
export type Checklist = z.infer<typeof checklistSchema>;

/** Stored answers; anything unreadable is treated as "no checklist" instead of breaking the page. */
export function parseChecklist(raw: unknown): Checklist | null {
  const r = checklistSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** Drops unanswered items; null when nothing was filled in. */
export function compactChecklist(c: Checklist): Checklist | null {
  const items: Checklist["items"] = {};
  for (const { key } of CHECKLIST) {
    const it = c.items[key];
    if (it?.status || it?.note) items[key] = { ...(it.status && { status: it.status }), ...(it.note && { note: it.note }) };
  }
  return Object.keys(items).length || c.renovationCents != null ? { items, renovationCents: c.renovationCents } : null;
}
