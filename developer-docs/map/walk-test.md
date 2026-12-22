# Walk test: the map's acceptance test

The map passes when someone who has never seen the repo can answer the questions below
from the map alone, and the answers hold up against the code.

## How to run it

1. Start a fresh agent (or a person new to the repo). Give it the `developer-docs/map/` folder only.
   It must not open any other file in the repo.
2. Ask it the questions below. It answers each one and names the map file it used.
3. A second reader who can see the code checks each answer against the cited lines.
4. Record the result in the table at the bottom, with the date and the commit.

## Questions (the same five every time, plus up to three repo-specific ones)

1. **Orient:** In two sentences, what does this repo do and what are its main parts?
2. **Locate:** Where is the definition of {a named object}, and which fields are required?
3. **Trace:** If I change {a named field}, which other files, scripts or pages must change too?
4. **Run:** What do I run after editing {a named source file}, and what does it write?
5. **Trap:** Name one thing in this repo that looks like another thing but is not, and the difference.
6. to 8. Repo-specific questions picked by the mapper.

### Questions for aos-explorer (filled in)

1. Orient: what does aos-explorer do, and what are its main parts?
2. Locate: where is a product defined, and which fields does the JSON schema require?
3. Trace: if I change a product's `primary` stratum in `data/products.json`, what else must change?
4. Run: after editing `data/concepts.json`, what do I run, and what does each script write?
5. Trap: name something that looks like the product list but is not, and the difference.
6. If I ran the endpoint build today with no other changes, what would change in the public API?
7. Who can approve a submitted tool, and what stops a non-allowed country being approved?
8. Which copy of the catalog does the MCP server read, and which does `aos_core` read?

## Pass rules

- **Pass:** every answer is correct against the code, and each names the right map file.
- **Pass with gaps:** at most one answer is incomplete, and nothing is wrong. Fix the map, then re-run.
- **Fail:** any answer is wrong, or the reader had to say "the map doesn't say" on a core question (1 to 4).
  Fix the map, then re-run with a new fresh reader.

## Checklist for the mapper before running

- [ ] Every object and effect in the index has a file.
- [ ] Every file has `verified` and `verified_against` filled in.
- [ ] Every "Shape" section has at least one `Citation: path:start-end`.
- [ ] Every "If you change this" section names at least one other file.
- [ ] Every "Looks like but is not" line is filled in or says "none found".
- [ ] The index in `_meta/README.md` lists every file.

## Results

| Date | Commit | Reader | Result | Gaps found |
| --- | --- | --- | --- | --- |
| 2026-12-20 | main @ c7ef4dd | fresh agent, map folder only | pass with gaps | Q6 field-level drift and Q7 country list not in map; 4 small inconsistencies. All 8 answers checked against the code and correct. Gaps fixed in the map the same day. |
