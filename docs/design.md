# Design

## Direction

A modern SaaS search product rather than an admin dashboard: light background, white cards with subtle borders, one product colour (green-teal), generous map area, and dense but calm information. Search and comparison come first; administration stays behind the gear icon.

## Tokens (`src/app/globals.css`)

| Token | Use |
|---|---|
| `--primary` (blue, oklch 0.546 0.215 263 ≈ #2563eb) | actions, selection, clusters, links |
| `--primary`, `--ring`, `--accent`, `--chart-1` under `[data-mode="compra"]` (green-teal, hue 168: primary oklch 0.53 0.13 168) | the accent actually used (the app is always `compra`); only the hue changes, the rest of the system is shared |
| `--background` (cool off-white) / `--card` (white) | page / surfaces |
| `--muted`, `--accent`, `--border` | secondary text, hover/selected nav, hairlines |
| `--risk-low`, `--risk-moderate`, `--risk-attention`, `--risk-high` | location risk index and analysis items (green → amber → orange → red) |
| `--positive`, `--opportunity` | services nearby, price drops, opportunity signals |
| `--demo` (violet) | the "Demonstração" badge and banners: demo data is always visibly different |

Typography: Geist (sans) via `next/font`. Radius 0.75 rem. shadcn/ui (radix, "nova" preset) provides the primitives in `src/components/ui/`.

## Purchase only

One product colour (green-teal). Navigation: Início, Meus imóveis, Agenda, Buscar, Comparar, Importar, then "Mais". Cards show the asking price, price per m², condo and IPTU, and the badges of grade, location, parking ("1 vaga", "vaga não informada"), opportunity and demo. The owner's preset appears in the search as removable chips. Estimates (cash budget, noise, distances) always say so.

## Shared components

- `components/shell/`: logo (radar rings around a house), top navigation (desktop) and bottom bar (phone), bell with unread count, admin gear.
- `components/property/`: `PropertyCardView` (photo, price block, title, neighbourhood and regional, area/rooms/bathrooms/parking, features, badges, sources, last check), badges (`RiskBadge`, `DemoBadge`, `ParkingBadge`, `LocationBadge`, `DropBadge`, `OpportunityBadges`, `PrecisionBadge`, `SourceBadges`), `FavoriteButton`, `CompareButton`.
- `components/search/`, `components/map/`: filter panel (5 groups, URL state), stats bar, list/split/map views, MapLibre map.
- `components/detail/` (including `purchase-panel.tsx`, `cash-budget.tsx` and `nearby-panel.tsx`), `compare/`, `neighborhoods/`, `charts/`, `admin/`, `personal/`: page-specific pieces.

## Map

- Base: OpenFreeMap "positron" (light, low-contrast streets so data stands out), OSM attribution always visible.
- Properties: GeoJSON source with clustering; price pills drawn on canvas (asking price). The pill border is the risk level, a dashed border marks an approximate location, a violet fill marks demo data.
- Overlays: susceptibility by class (darker = higher; the low classes, which cover most of the city, are nearly transparent so the medium and high classes read clearly), waterways (open solid, canalized dashed), main roads, railway, metro/BRT, services, parks, regional outlines, bairro points (select mode). A legend explains each active layer and its source.
- List and map are synced: hover highlights, click selects and scrolls.

## Phone

Bottom bar with five destinations; filters in a bottom sheet; a floating "Mapa" button; the map takes the full width; wide tables scroll inside their own container. No page scrolls sideways at 390 px (checked by E2E).

## Accessibility

Buttons and toggles carry labels (`aria-label`, `aria-pressed`), focus rings come from the shadcn primitives, colour is never the only signal (risk badges carry the level name; demo badges carry text; the current page is marked with `aria-current`), and the analysis items include text descriptions and distances.

## Language

Interface in Brazilian Portuguese, with R$ and m² formatted by `src/domain/money.ts` (`Intl` pt-BR).
