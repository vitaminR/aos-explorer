# aos-explorer code map

Checked against `main @ c7ef4dd` on 2026-12-20. Rules: one file per entity, every claim about the code cited as `path:start-end`, and every file stamped with the commit it was checked against. Blank templates are in `../_templates/`; the acceptance test is `../walk-test.md`.

## What this repo is

A static website (Firebase Hosting) that presents the aOS seven-layer reference model for AI systems and places 37 AI products on it (per `data/products.json`). It has three parts:

1. **Catalog data** in `data/`: strata, concepts, products, evidence packets and a refresh queue, each with a JSON schema in `data/schemas/`.
2. **Readers of that data:** the Explorer pages (`index.html`, `explorer.html`, `concepts/*.html`), a static JSON API in `api/v1/`, `llms.txt`, a Python package `aos_core` (Pydantic models and a loader), and an MCP server in `mcp/` (tools such as `get_stratum`, `search_products`).
3. **Community features** on Firestore: tool submissions, reviews, votes, a waitlist, gated by `firestore.rules`.

There is no backend server. Anything "built" is a Python script run by hand, except one CI check.

## Who reads which copy (read this first)

The same catalog exists in several copies, and they have drifted.

| Reader | Reads | Products | Concepts |
| --- | --- | --- | --- |
| Source files | `data/products.json`, `data/concepts.json` | 37 | 24 |
| Public API, `aos_core` | `api/v1/*.json` (generated Apr 25, 2026) | 32 | 24 |
| MCP server | `data/*.json` directly (Citation: mcp/src/data/loader.ts:6) | 37 | 24 |
| Explorer UI product views | `PRODUCT_DETAILS` in explorer.html (Citation: explorer.html:14022-14755) | own list, not counted by this map | n/a |

## Index

| File | What it is | Status |
| --- | --- | --- |
| [objects/taxonomy/stratum.md](../objects/taxonomy/stratum.md) | One of the seven layers; holds substrate, construct, primitive names | draft |
| [objects/taxonomy/concept.md](../objects/taxonomy/concept.md) | A named idea in the model; gets its own page | draft |
| [objects/taxonomy/product.md](../objects/taxonomy/product.md) | A product placed on a stratum with a confidence score; has a second copy in explorer.html | draft |
| [objects/evidence/evidence-packet.md](../objects/evidence/evidence-packet.md) | A dated, expiring observation backing a product | draft |
| [objects/evidence/refresh-queue-item.md](../objects/evidence/refresh-queue-item.md) | A scored request to re-review something | draft |
| [objects/community/tool-submission.md](../objects/community/tool-submission.md) | A visitor's tool suggestion, moderated, allow-listed by country | draft |
| [effects/build-agent-endpoints.md](../effects/build-agent-endpoints.md) | Regenerates `api/v1/` and `llms*.txt` from `data/` | draft |
| [effects/build-concepts.md](../effects/build-concepts.md) | Writes concept pages and the JS lookup shim | draft |
| [effects/catalog-drift-check.md](../effects/catalog-drift-check.md) | CI check: products.json vs PRODUCT_DETAILS | draft |

## Not mapped yet

- `scripts/validate_scaffold.py` is cited as the checker for several invariants (Citation: scripts/validate_scaffold.py:43-250) but has no map file of its own.

- Firestore collections other than `tools` (reviews, votes, user_votes, waitlist, watchlists, activity, user_profiles). Rules: firestore.rules:45-143.
- The Playwright tests in `tests/` and the scripts `scripts/build_infographic_batches.py`, `scripts/export_infographic_prompts.py`, root `validate.py`.
- `docs/` (195 files) and `graphify-out/`.

## Found while mapping

- Field-level drift: of the products in both copies, 3 differ in at least one field between `data/` and `api/v1/`; all 24 concepts are identical in both.
- Fixed with this map: `README.md` had unresolved merge markers; the public version was kept and the old stashed draft dropped.
- Fixed with this map: `heartbeat`, `skill` and `workflow` were missing from `data/concepts.json` though live in the API and as pages. They are restored from `api/v1/concepts.json`, so the next build keeps them.
- Still open: the Explorer UI and `data/products.json` use different product id styles (`claudecode` vs `claude-code`); only 9 ids match. Unifying them is a larger change across explorer.html and the data files.
- `developer-docs/` is kept out of the Firebase deploy (hosting ignore list), so the map stays in the repo and is not served on the site.
- Still open: products have drifted between `data/` and `api/v1/` (table above). See [build-agent-endpoints](../effects/build-agent-endpoints.md) before the next run.
- The JSON schemas and the `aos_core` Python models disagree on allowed `status` values for products and concepts.
