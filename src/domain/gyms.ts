import type { NearbyPlace } from "./places";

/** How much each gym counts in the location score (owner's rule). One place for tiers, chains and wording. */
export const GYM_TIERS = ["rede", "rede_local", "independente"] as const;
export type GymTier = (typeof GYM_TIERS)[number];
export const GYM_TIER: Record<GymTier, { factor: number; label: string; brands: readonly string[] }> = {
  rede: { factor: 1, label: "Rede", brands: ["Smart Fit", "Contorno do Corpo", "Pratique", "Bluefit", "Selfit", "Bodytech"] },
  /** Local chains with more than one unit in the base. */
  rede_local: { factor: 0.75, label: "Rede local", brands: ["Fox Fit", "Body Energy", "Body Action", "Connect Time", "Vem Malhar"] },
  independente: { factor: 0.6, label: "Independente", brands: [] },
};
export const GYM_NOTE = "Na nota, academia de rede conta inteira, rede local conta 75% e independente, 60%. Vale a melhor combinação de rede e distância.";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const KNOWN = GYM_TIERS.flatMap((tier) => GYM_TIER[tier].brands.map((brand) => ({ tier, brand, key: norm(brand) })));
const chainOf = (p: { name: string; brand: string | null }) => KNOWN.find((k) => norm(p.brand ?? "").includes(k.key) || norm(p.name).includes(k.key)) ?? null;

/** Brand of a known chain recognised in the name, for records that came without it. */
export const gymBrand = (p: { name: string; brand: string | null }): string | null => p.brand ?? chainOf(p)?.brand ?? null;

/** The owner's own choice (stored in `tier`) wins over the chain list. */
export const gymTier = (p: Pick<NearbyPlace, "name" | "brand" | "tier">): GymTier => p.tier ?? chainOf(p)?.tier ?? "independente";
