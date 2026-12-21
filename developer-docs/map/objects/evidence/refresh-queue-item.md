---
type: object
cluster: evidence
universe: aos-explorer
status: draft
verified: 2026-12-20
verified_against: main @ c7ef4dd
entity: data/schemas/queue-item.schema.json
dbset: data/queues/refresh-queue.json
---

# Refresh queue item

A request to re-review one concept, product or evidence packet, with a priority score. Processed by hand today; meant to be consumed by agents later.

## Why this shape

A single scored queue lets review effort go to what is most stale or most important first.
Priority = demand × 0.25 + strategic importance × 0.20 + volatility × 0.25 + confidence decay × 0.15 + (1 − trust) × 0.15. Urgent ≥ 0.8, soon ≥ 0.6, backlog ≥ 0.4.
Citation: data/README.md:107-132; data/policies/refresh-policy.json:1-89

## Shape

| Field | Type | Required | Constraint |
| --- | --- | --- | --- |
| `id` | string | yes | `rq-NNN` |
| `targetType` | string | yes | concept, product, evidence |
| `targetId` | string | yes | must resolve to a real target |
| `reason` | string | yes | scheduled-review, high-volatility-vendor, stub-evidence, confidence-decay, spec-evolution, user-correction, link-rot, manual-request |
| `priority` | number | yes | 0 to 1 |
| `status` | string | yes | pending, in-progress, completed, skipped |
| `detail`, `priorityFactors`, `requestedDate`, `deadline`, `assignedTo`, `completedDate`, `notes` | mixed | no | |

Citation: data/schemas/queue-item.schema.json:7-75

## Connected to

- **Owned by:** `data/queues/refresh-queue.json`.
- **Joins:** a concept, product or evidence packet by `targetType` + `targetId`.
- **Looks like but is not:** `reviewPolicy` on a product or concept is the rule; a queue item is one instance of acting on it.

## If you change this

- **Blast radius:** the scaffold checker (Citation: scripts/validate_scaffold.py:185-223). Nothing else in the repo reads the queue.
- **Invariants:** `targetId` resolves.

## Surfaces

- **UI:** none.
- **API:** none.
