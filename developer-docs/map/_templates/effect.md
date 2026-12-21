---
type: effect
cluster: effects
universe: <repo or product>
status: draft            # draft | verified | stale
verified: YYYY-MM-DD
verified_against: <branch> @ <short commit>
entity: <path/to/script/or/handler>
dbset: <what it writes, or none>
---

# <Effect name>

One sentence: what runs, and what is different afterwards.

## Why this shape

Why this step exists and why it runs this way (by hand, in CI, on deploy, on a schedule).

## Shape

- **Trigger:** <who or what starts it, and how>
- **Reads:** <inputs, with citations>
- **Writes:** <outputs, with citations>
- **Fails when:** <conditions that stop it, and what the failure looks like>

Citation: <path>:<start>-<end>

## Connected to

- **Owns:** <files or records only this effect writes>
- **Owned by:** <the workflow, person or job that runs it>
- **Joins:** <objects it reads or writes, linked to their map files>
- **Looks like but is not:** <a similar step it is easy to confuse with>

## If you change this

- **Blast radius:** <what breaks or goes stale if this changes or stops running>
- **Invariants:** <what must stay true>
- **Do this too:** <anything to rerun or update>

## Surfaces

- **UI:** <where the result shows>
- **API:** <endpoint or file the result is served as>
