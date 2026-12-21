---
type: object
cluster: evidence
universe: aos-explorer
status: draft
verified: 2026-12-20
verified_against: main @ c7ef4dd
entity: data/schemas/evidence.schema.json
dbset: data/evidence/ev-<productId>-<seq>.json, one file per packet (4 today)
---

# Evidence packet

A dated, replaceable observation that backs a product's placement, such as a repo analysis or a benchmark. Tier C: fast-changing, expires after a TTL (default 90 days) and is replaced, not edited.

## Why this shape

Claims about fast-moving products go stale quickly, so they live in small separate files with an expiry date, apart from the slower product card.
Citation: data/README.md:82-105

## Shape

| Field | Type | Required | Constraint |
| --- | --- | --- | --- |
| `id` | string | yes | `ev-<productId>-<seq>` |
| `productId` | string | yes | must match a product |
| `type` | string | yes | repo-analysis, doc-review, benchmark, user-report, vendor-claim, community-signal |
| `status` | string | yes | active, expired, superseded, stub |
| `sourceType`, `sourceQuality`, `trustLevel` | string | no | enums in the schema |
| `capturedDate`, `expiresDate`, `lastReviewed` | date | no | |
| `claims` | list of {claim, ...} | no | each needs `claim` |
| `title`, `summary`, `sourceUrl`, `confidence`, `tags`, `reviewedBy` | mixed | no | |

Citation: data/schemas/evidence.schema.json:7-80

There is no Python model for evidence in `aos_core`; only the scaffold checker reads it.

## Connected to

- **Owned by:** one product, through `productId`.
- **Joins:** listed in that product's `evidenceIds`.
- **Looks like but is not:** `confidence` here scores one observation; `Product.confidence` scores the placement as a whole.

## If you change this

- **Blast radius:** the parent product's trust signal; the scaffold checker's orphan and reference checks (Citation: scripts/validate_scaffold.py:129-184).
- **Invariants:** every packet is referenced by a product, and every reference has a file.
- **Do this too:** for a stub, add a refresh queue item with reason `stub-evidence`.

## Surfaces

- **UI:** none found in explorer.html by this map. Not published in `api/v1`.
- **API:** none.
