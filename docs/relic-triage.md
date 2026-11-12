# Relic triage policy

Relic triage evaluates five-star equipment. Lower rarities remain visible in
Protected, preserve their current lock/discard state, have no quality grade,
and never produce scanner manager instructions. All currently released HSR
Relic sets have five-star variants; there is no dedicated four-star set branch.
Build filters, recommended loadouts and completion checks also require
five-star Relics. Actual lower-rarity account items and their raw inventory
scores remain intact; they cannot fill a five-star build target.

The implementation is native to this repository. It shares the retention
principles of GenshinTools' triage rather than importing that engine, its game
data, or its identifiers. HSR keeps strict configured set identity and separate
Cavern/Planar demand. A 2+2 card names its two actual sets; it does not silently
substitute other sets with superficially similar two-piece bonuses. There is no
free off-set slot in a 4+2 loadout.

## Account demand

Only enabled builds for owned Characters at their available Eidolon are active.
For each Character/category/set configuration, choose the highest eligible
minimum Eidolon. An E6-only configuration does not become an E0 account's
demand. Unconfigured categories remain Review without manager actions.

A four-piece Cavern card contributes one unit per slot; a 2+2 card contributes
one half per named set and slot; a Planar card contributes one unit per slot.
Alternative main stats divide those contributions. Contributions for the same
Character and equivalent demand pattern are deduplicated by their maximum,
then summed across Characters and rounded up once. This prevents duplicate
cards or shared-set alternatives from inventing extra wearers.

## Combination quality

Combination quality uses stat types and starting-line evidence, separately
from the existing numerical item score. Desired stats have profile weight
at least 0.5; positive lower weights are optional ranking signals. Flat
HP/ATK/DEF may supplement their percentage counterpart after all desired stats
are present. An item's main stat is excluded from its substat pool.

The independent evaluator sums weighted draws without replacement for four
distinct substats. It evaluates desired-hit counts and applicable CRIT-pair,
proven-four-starting-line, and filler conditions. Main-stat probability is part
of the combination estimate. Main and substat probabilities come from the
community-authored Fribbels model, pinned to
[`d60f0375e6649cebbc82dc6f34b34d64fb0869d2`](https://github.com/fribbels/hsr-optimizer/blob/d60f0375e6649cebbc82dc6f34b34d64fb0869d2/src/lib/relics/estTbp/estTbp.ts).
Its [stat-score guide](https://github.com/fribbels/hsr-optimizer/blob/d60f0375e6649cebbc82dc6f34b34d64fb0869d2/docs/guides/en/stat-score.md)
labels the 80%/20% starting-line split as an assumption. This is an approximate
community drop model, not an official/server probability contract or an export
of the generated affix-value tables.

The product's normal rarity calibration uses Prime/Solid/Filler boundaries
of 3%/10%/25% for fixed-main Head/Hands, and 1%/4%/20% for variable-main slots.
These thresholds and the 20% four-line modifier are explicit retention-policy
heuristics, not additional empirical claims. Values outside the reviewed model
are never assigned invented drop weights. They remain Review unless an actual
score, explicit protection, or set reserve already establishes retention.

Four visible substats on an enhanced Relic do not prove four starting lines.
For level 0-2, four visible lines do prove it. Otherwise the evaluator uses a
conservative minimum roll-count bound from the generated affix maxima, allowing
integer flat-stat and one-decimal percentage rounding before subtracting the
enhancement events. Ambiguous evidence does not enable four-line protection.

## Retention and reserves

The existing keep/review score settings still compare actual item scores at
every level. Their persisted units and comparison meaning are unchanged.
Numerical eligibility is considered alongside combination quality and reserves;
a high-scoring matching item is not rejected merely because it has fewer than
three desired stat types. Rare combinations can also retain a low-scoring
unleveled embryo.

Prime combinations are always retained. Other useful candidates share a
capacity of `min(3 × demand, demand + 5)`, with at most two Filler candidates per
demand. One physical Relic occupies at most one demand slot. Alternative matches
can be reassigned to preserve scarce slots instead of consuming the only slot
available to another item.

Proven initial-four-line double-CRIT combinations are retained outside ordinary
quota if needed. Existing equipped/locked protection remains a user-controlled
hard keep. Unknown lock states stay Review. After normal allocation and these
protections, each eligible set/slot has a final minimum of three retained items,
including sets with no current build demand. This is a future-coverage reserve,
not a claim that an off-set item matches a configured build. No such floor runs
for a category without any active build.

Protected lower rarities do not enter demand, quality counts, reserve floors,
lock/discard changes, or score/grade filters. Set and slot filters still apply.

## Numerical score ceiling

The scorer normalizes against the legal best weighted allocation. Enhancements
that first reveal missing substat lines cannot simultaneously improve an
existing line. This matters for lower-rarity scoring elsewhere in the product,
even though lower rarities are excluded from automatic triage decisions.
