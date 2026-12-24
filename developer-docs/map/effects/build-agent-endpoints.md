---
type: effect
cluster: effects
universe: aos-explorer
status: draft
verified: 2026-12-24
verified_against: main @ 496ff9d
entity: scripts/build_agent_endpoints.py
dbset: api/v1/*.json, llms.txt, llms-full.txt
---

# Build agent endpoints

Regenerates the public, agent-facing copies of the catalog from the source files in `data/`. Afterwards the lists in `api/v1/` are whole copies of `data/`, with a new count and timestamp. `llms.txt` and `llms-full.txt` are summaries: they carry selected fields only (for concepts, for example, no `sources` or related ids) (Citation: scripts/build_agent_endpoints.py:55-170).

## Why this shape

The site is static (Firebase Hosting), so the "API" is pre-built JSON files served through URL rewrites. Agents can read the catalog with no server.
Citation: firebase.json:80-85

## Shape

- **Trigger:** run by hand: `python scripts/build_agent_endpoints.py`. No CI job runs it.
- **Reads:** `data/strata.json`, `data/concepts.json`, `data/products.json`. Citation: scripts/build_agent_endpoints.py:18-27
- **Writes:** `llms.txt`, `llms-full.txt`, `api/v1/strata.json`, `concepts.json`, `products.json`, `version.json`, each stamped with the current time and the strata file's version. Citation: scripts/build_agent_endpoints.py:173-231
- **Fails when:** a source file is missing or is not valid JSON. It does no schema checks. It writes the six files one at a time, so a run stopped partway leaves some files new and some old; run it again to finish (Citation: scripts/build_agent_endpoints.py:35-47).

Citation: scripts/build_agent_endpoints.py:233-263

## Connected to

- **Owns:** everything under `api/v1/`, and both `llms*.txt` files. Do not hand-edit them.
- **Owned by:** whoever edits the catalog. Last run: Apr 25, 2026 (`api/v1/version.json`).
- **Joins:** [stratum](../objects/taxonomy/stratum.md), [concept](../objects/taxonomy/concept.md), [product](../objects/taxonomy/product.md).
- **Looks like but is not:** [build-concepts](build-concepts.md) also writes generated files, but only concept pages and the JS shim, not the API.

## If you change this

- **Blast radius:** `aos_core` (its loader reads `api/v1/`, not `data/`, Citation: aos_core/loaders/json_loader.py:21-23); the public `/api/v1/*` URLs; anything that reads `llms.txt`.
- **Invariants:** `count` in each file equals the list length (the Python models reject a mismatch).
- **Before the next run:** products have drifted. A run would add 5 products to the public API (`aosnaming`, `fallow`, `hermes-agent`, `hermes-model`, `routa`) and change at least one field on 3 others. Check the API diff after the run. Concepts now match.

## Surfaces

- **UI:** none directly.
- **API:** `/api/v1/strata`, `/api/v1/concepts`, `/api/v1/products`, `/api/v1/version` (Citation: firebase.json:80-85), plus `/llms.txt` and `/llms-full.txt`.
