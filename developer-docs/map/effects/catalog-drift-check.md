---
type: effect
cluster: effects
universe: aos-explorer
status: draft
verified: 2026-12-24
verified_against: main @ 496ff9d
entity: scripts/check-catalog-drift.py
dbset: none
---

# Catalog drift check

Compares the two product lists, `data/products.json` and `PRODUCT_DETAILS` in explorer.html, and fails if a product in both disagrees on `type`, `primary` or `secondary`.

## Why this shape

The UI still renders products from a hand-kept object in explorer.html, while `data/products.json` is the structured source. Until one replaces the other, this check keeps their placements from silently splitting.
Citation: scripts/check-catalog-drift.py:1-7

## Shape

- **Trigger:** GitHub Actions on pull requests (and pushes to main) that touch `data/products.json`, `explorer.html` or the script. Citation: .github/workflows/catalog-drift.yml:3-29. Also runnable by hand.
- **Reads:** `data/products.json`; explorer.html between the line `const PRODUCT_DETAILS = {` and the next line that is exactly six spaces and `};`. Citation: scripts/check-catalog-drift.py:10-45
- **Writes:** nothing. Prints counts and any drift.
- **Fails when:** a shared id differs on the three fields (exit 1), or the script cannot find the start or end line (exit with an error). Citation: scripts/check-catalog-drift.py:47-62

## Connected to

- **Joins:** [product](../objects/taxonomy/product.md).
- **Looks like but is not:** it is not a full sync check. Products present in only one list, and every other field (confidence, vendor, status), are not compared. Because the two lists use different id styles, only 9 products are compared today (see [product](../objects/taxonomy/product.md)).

## If you change this

- **Blast radius:** moving or renaming the start or end line fails CI with an error. Re-indenting the product keys is worse: the parser only sees keys indented by exactly 8 spaces, so it finds 0 shared ids, reports no drift and passes (Citation: scripts/check-catalog-drift.py:26-62).
- **Invariants:** the start and end marker lines in explorer.html keep their exact text and indentation.

## Surfaces

- **UI:** none.
- **API:** CI status on pull requests.
