---
type: object
cluster: <cluster>
universe: <repo or product>
status: draft            # draft | verified | stale
verified: YYYY-MM-DD
verified_against: <branch> @ <short commit>
entity: <path/to/main/definition>
dbset: <file, table or collection where records live, or none>
---

# {Object name}

One sentence: what this is and what it is for.

## Why this shape

Why it is built the way it is. What problem the shape solves, and what was traded away.
If you do not know why, say "reason not recorded" rather than guessing.

## Shape

| Field | Type | Required | Constraint or allowed values |
| --- | --- | --- | --- |
| `<field>` | {type} | yes/no | {range, enum, format} |

Citation: {path}:{start}-{end}

Validation rules that are not visible in the field list (cross-field checks, counts, uniqueness):

- {rule}. Citation: {path}:{start}-{end}

## Connected to

- **Owns:** {things this object contains or creates}
- **Owned by:** {the thing that contains or creates this one}
- **Joins:** {other objects it points at, and by which field}
- **Looks like but is not:** {a similar-looking thing a newcomer will confuse it with, and the difference}

## If you change this

- **Blast radius:** {every file, script, page or service that reads or writes it}
- **Invariants:** {what must stay true, and which check enforces it, if any}
- **Do this too:** {regenerate, re-run, update another copy}

## Surfaces

Where a person or another program sees this object.

- **UI:** {page or screen}
- **API:** {endpoint, tool or export}
