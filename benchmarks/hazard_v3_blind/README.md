# Hazard v3 blind stress set

`stress.jsonl`: 42 in-domain cases written on 2026-12-12 **before** the classifier was run on any
of them, and committed in a separate commit so the history shows that order.
Labels follow the conventions of `benchmarks/hazard_v2/` (High: grade at or above
15%, instability, an unprotected trench of 5 ft or more, missing egress, an ADA
ramp steeper than 1:12 without landings; Medium: water features, floodplain,
construction stormwater; Low: flat or compliant sites, negations, distractors).

Categories probe what the v2 fixtures do not: units other than percent and feet
(degrees, H:V ratios, metres), numbers written as words, negation that flips toward
danger, conditionals, compound sentences, thresholds, numeric distractors,
abbreviations (SFHA, BFE, SWPPP) and plain-language paraphrases.

`heldout.jsonl`: 20 more cases written after seeing the baseline errors on
`stress.jsonl` but **before** any code change, committed separately, and used
only for the final check. `stress.jsonl` became a development set the moment its
errors were read, so improvements on it are not evidence; `heldout.jsonl` is.

Same author as the v2 fixtures, no independent labeller. The `note` field shows
the unit conversion where one is needed.
