# Radar Apê BH

## Problem and objective

Buying an apartment in Belo Horizonte means opening several portals every day, seeing the same home repeated, and not knowing what a street has on foot, how noisy it is or what the purchase costs beyond the price. New listings and price drops are missed.

Objective: a private hub, updated daily, that finds apartments for sale in the owner's region, grades each one by the owner's criteria and follows the good ones until the visit. **It only buys: rentals are never collected, shown or paid for.**

## Audience

One owner, who is also the administrator. A single password protects everything.

## What the owner is looking for

- **Types:** apartamento, cobertura, área privativa. Anything else is rejected with a counted reason.
- **Preset:** R$ 450.000 to R$ 700.000, 2+ bedrooms, 2+ parking spaces. It applies to search, home, opportunities, guide and alerts. In the search it appears as removable chips and "Limpar tudo" returns to it. A listing that does not state its parking is kept and reachable through "sem vaga informada".
- **Bedrooms:** 3 or more is the target. A 2-bedroom home needs a compensation: clearly cheaper, excellent location, or new/renovated.
- **Region:** the bairros selected by default in `src/data/bairros-regiao.json`.
- **Purchase in cash:** price plus ITBI, deed and registry. No financing.

## Flows

1. **Início (`/`):** new homes in the region since yesterday and in the week (3+ bedrooms first), 2-bedroom homes that compensate, price drops on followed homes, the state of the hunt, add by link.
2. **Buscar (`/buscar`):** list and map in sync, filters, sorts, saved searches with alerts.
3. **Property:** photos, sources, price history, grade with reasons, what is on foot, commute, geographic risk, cash budget, negotiation plan.
4. **Meus imóveis and Agenda:** stages, notes, checklist, visits. Homes the owner imported stay here even outside the preset, flagged ("1 vaga").
5. **Importar:** ZAP favourites, pasted link, CSV, manual entry.
6. **Comparar, Oportunidades, Bairros, Guia:** support for the decision.
7. **Administração:** sources and robot filters, runs, places, layers, profile, notifications, backup.

## Acceptance criteria

1. No rental is shown, imported or notified; a rent robot task never runs nor counts in the credit split.
2. Only the three types enter; every rejection appears with its reason in Execuções.
3. The robot receives the filters its input accepts; the rest is checked on import. The run says what was sent.
4. The preset is active on the first visit, and each criterion can be removed and brought back.
5. The migration to purchase only never deletes a favourite, a tracked home, a visit or a followed sale price.
6. Fewer than 2 spaces, or 2 bedrooms without a compensation, never grade above C. Missing data is neutral and lowers the confidence.
7. The cash budget shows ITBI, deed and registry as editable estimates.
8. Price drops on favourites and followed homes are notified once per price.
9. Every listing shows its source; duplicates are grouped; price history is stored.
10. The daily run (06:00 and 18:00 BRT) survives the failure of one source.
11. Geographic risk is shown beside the grade and never enters it; a missing record is never "no risk".

## Out of scope

Rentals, financing, houses and commercial property, multi-user accounts, official appraisals.
