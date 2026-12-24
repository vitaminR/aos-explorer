---
type: object
cluster: taxonomy
universe: aos-explorer
status: draft
verified: 2026-12-24
verified_against: main @ 496ff9d
entity: aos_core/models/product.py
dbset: data/products.json (source), api/v1/products.json (generated), PRODUCT_DETAILS in explorer.html (UI copy)
---

# Product

A product card: one AI product, framework, tool or agent, placed on a primary (and optional secondary) stratum with a confidence score and a review date. Tier B: medium volatility, reviewed monthly.

## Why this shape

Every placement is scored (0 to 1) and dated so the site can show how much to trust it and when it goes stale. `conceptMappings` says which concepts the product is a good example of, and why.
Citation: data/README.md:57-80

## Shape

| Field | Type | Required (schema) | Constraint |
| --- | --- | --- | --- |
| `id` | string | yes | unique |
| `name` | string | yes | |
| `type` | string | yes | product, framework, tool, agent, workflow, skill, mcp |
| `confidence` | number | yes | 0 to 1 |
| `status` | string | yes | schema: active, deprecated, pending-review, stub; Python model: active, deprecated, review |
| `primary`, `secondary` | string | no (Python: primary yes) | stratum placement |
| `vendor`, `deployment`, `license`, `axisRoles`, `rationale` | string | no (Python: yes) | deployment: Cloud, Local, Hybrid; license: Open Source, Proprietary |
| `conceptMappings` | list | no | each {conceptSlug, role primary/secondary, rank ≥ 1, why} |
| `evidenceIds` | list of string | no | evidence packet ids (for example `ev-bmad-001`), not file names; the file is `{id}.json` |
| `freshnessTier` | string | no | schema: B only; Python: A, B, C |
| `lastReviewed`, `lastVerified`, `updatePriority`, `reviewPolicy`, `changeRisk`, `sourceQuality` | mixed | no (Python: yes) | |

Citation: data/schemas/product.schema.json:7-8; aos_core/models/product.py:9-37

## Connected to

- **Owns:** its concept mappings.
- **Owned by:** `data/products.json` (37 products).
- **Joins:** concepts by `conceptMappings[].conceptSlug`; [evidence packets](../evidence/evidence-packet.md) by `evidenceIds`; [refresh queue items](../evidence/refresh-queue-item.md) by `targetId`.
- **Looks like but is not:**
  1. `PRODUCT_DETAILS` in explorer.html is a second, hand-kept copy that the UI actually renders (Citation: explorer.html:14022-14755). The JSON file is the intended source of truth but has not replaced it yet (Citation: data/README.md:67). Only `type`, `primary` and `secondary` are checked for drift between the two ([catalog-drift-check](../../effects/catalog-drift-check.md)).
  2. `api/v1/products.json` has 32 products, generated Apr 25, 2026. The source has 37: `aosnaming`, `fallow`, `hermes-agent`, `hermes-model` and `routa` are missing from the API.
  3. The two lists use different id styles. explorer.html uses short ids (`claudecode`, `hermesagent`, `mcpfs`); `data/products.json` uses hyphenated ids (`claude-code`, `hermes-agent`). Only 9 ids appear in both of the 51 UI products and 37 JSON products, so the drift check covers only those 9. Concepts point at the UI's ids (see [concept](concept.md)).
  4. A product with `status: "stub"` or `"pending-review"` passes the JSON schema but fails the Python model (`aos_core`), which only allows active, deprecated, review.

## If you change this

- **Blast radius:** Explorer product lens, compare and stack views (if you also edit PRODUCT_DETAILS); the public API; `llms*.txt`; MCP tools `search_products`, `compare_products`, `list_products`, `classify_tool`.
- **Invariants:** `type`, `primary`, `secondary` match PRODUCT_DETAILS for shared ids (enforced in CI on pull requests, and pushes to main, touching either file, Citation: .github/workflows/catalog-drift.yml:3-29); concept and evidence references resolve.
- **Do this too:** edit PRODUCT_DETAILS to match, and `PRODUCT_STRATA_MAP`, which decides which strata the product lens lights up (Citation: explorer.html:32669, 32755-32785); run `python scripts/check-catalog-drift.py`; run `python scripts/build_agent_endpoints.py`.

## Surfaces

- **UI:** explorer.html (from PRODUCT_DETAILS, not from this file).
- **API:** `/api/v1/products`; MCP tools above (Citation: mcp/src/index.ts:81-152, 309-551).
