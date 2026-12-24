---
type: effect
cluster: effects
universe: aos-explorer
status: draft
verified: 2026-12-24
verified_against: main @ 496ff9d
entity: scripts/build_concepts.py
dbset: concepts/<slug>.html, data/concepts.generated.js
---

# Build concepts

Checks the concept list, then writes one HTML page per concept and a JS shim the Explorer loads to look concepts up by slug or alias.

## Why this shape

Concept pages are static HTML so they load without the main app. The shim gives the main page a slug and alias index without fetching JSON.

## Shape

- **Trigger:** run by hand: `python scripts/build_concepts.py`.
- **Reads:** `data/concepts.json`. Citation: scripts/build_concepts.py:14-25
- **Checks:** duplicate slugs, alias collisions; stops with exit 1 on any error. Citation: scripts/build_concepts.py:27-51
- **Writes:** `data/concepts.generated.js` (Citation: scripts/build_concepts.py:53-78) and `concepts/<slug>.html` per concept (Citation: scripts/build_concepts.py:84-235).
- **Fails when:** the checks above find a problem, or the JSON is invalid.

Citation: scripts/build_concepts.py:238-249

## Connected to

- **Owns:** `concepts/*.html`, `data/concepts.generated.js` (marked auto-generated, Citation: data/README.md:28).
- **Joins:** [concept](../objects/taxonomy/concept.md).
- **Looks like but is not:** it never deletes pages. A concept removed from `data/concepts.json` keeps its old page until someone deletes it by hand.

## If you change this

- **Blast radius:** every concept page and the Explorer's concept lookups.
- **Invariants:** page file name = slug.
- **Do this too:** run [build-agent-endpoints](build-agent-endpoints.md) so the API matches.

## Surfaces

- **UI:** `/concepts/<slug>.html`; concept lookups in explorer.html.
- **API:** none.
