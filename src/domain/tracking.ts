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
