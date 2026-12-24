---
type: object
cluster: community
universe: aos-explorer
status: draft
verified: 2026-12-24
verified_against: main @ 496ff9d
entity: js/firebase-community.js
dbset: Firestore collection tools (also: reviews, user_profiles, votes, user_votes, waitlist, watchlists, activity)
---

# Tool submission (community)

A tool that a signed-in visitor suggests for the catalog. It waits as `pending` until an admin approves it. It is one of several places where outside users write data: the rules also let visitors write reviews, their own profile, votes, their own vote records and watchlists, and let anyone, signed in or not, join the waitlist (Citation: firestore.rules:45-132). Reviews are written by `submitReviewContribution` (Citation: js/firebase-community.js:667-686). Only `tools` has its own map file so far.

## Why this shape

Submissions are moderated, and only tools from an allow-listed set of countries can be submitted or approved. The country check is an allow-list, not a deny-list, so unknown spellings fail closed. The list itself is the regular expression in that rule (US, UK, EU members, Japan, Korea, India and others).
Citation: firestore.rules:13-24

## Shape

Written by the browser as: `name`, `category` (default general), `stratum`, `originCountry`, `description`, `link`, `submittedBy` (user id), `status: "pending"`, `createdAt`.
Citation: js/firebase-community.js:640-665

Server rules: anyone may read approved tools; a signed-in user may create one only as themselves, as pending, with an allowed country; only an admin may update or delete, and cannot approve a non-allowed country.
Citation: firestore.rules:29-44

Admin is `user_profiles/<uid>.role == "admin"`, and the role field is never writable from the browser.
Citation: firestore.rules:6-11, 65-80

## Connected to

- **Owned by:** the Firestore project in `.firebaserc`.
- **Joins:** `user_profiles` (admin check); `stratum` is free text, not checked against the strata file.
- **Looks like but is not:** a submitted tool is not a [product](../taxonomy/product.md). Approval does not add it to `data/products.json`; that step is manual and not in the repo.

## If you change this

- **Blast radius:** firestore.rules, js/firebase-community.js and the browser check `isAllyOrigin` (Citation: js/firebase-community.js:621-638) must agree, or submissions fail.
- **Invariants:** status can only become approved through an admin; the role field stays server-only.
- **Do this too:** deploy rules with Firebase (`firebase.json` points at firestore.rules, Citation: firebase.json:90-91).

## Surfaces

- **UI:** submit and moderation views in the Explorer.
- **API:** Firestore only.
