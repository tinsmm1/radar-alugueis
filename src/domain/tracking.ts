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
