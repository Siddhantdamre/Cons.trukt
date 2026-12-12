# Hazard evaluation v3: blind stress test

The v2 fixtures report 1.000 accuracy on accepted cases. They were written by the
same author as the rules, so they mostly contain phrasings the rules were built
for. This test asks what happens on phrasings nobody tuned for.

## Protocol

1. `benchmarks/hazard_v3_blind/stress.jsonl` (42 cases) written and committed
   before the predictor was run on it (commit e99119b).
2. Baseline measured; per-case errors read. From here on `stress.jsonl` is a
   development set.
3. `heldout.jsonl` (20 cases) written and committed before any code change
   (commit 53d5f89). Baseline summary recorded without reading its cases' errors.
4. Fix implemented using only what `stress.jsonl` showed; both sets re-scored once.
5. One held-out label was wrong by the set's own rule (6H:1V is a 16.7% grade,
   High at >= 15%); corrected in its own commit. Scores with the original label are
   given too.

Model: the same `artifacts/hazard_nb_v2.json` trained on `hazard_v2/train.jsonl`.
OOD set: `hazard_v2/ood_v3.jsonl` (rejection stayed 1.000 throughout).

## Results

| Set | Rules | Coverage | Accuracy when accepted | High-risk detection | Unsafe High-to-Low |
| --- | --- | ---: | ---: | ---: | ---: |
| v2 test (36) | before | 0.889 | 1.000 | 1.000 | 0.000 |
| v2 test (36) | after | 0.889 | 1.000 | 1.000 | 0.000 |
| v3 stress, dev (42) | before | 0.595 | 0.640 [0.45, 0.80] | 0.632 | 0.105 |
| v3 stress, dev (42) | after | 0.667 | 0.750 [0.57, 0.87] | 0.789 | 0.000 |
| v3 held-out (20) | before | 0.750 | 0.667 [0.42, 0.85] | 0.545 | 0.091 |
| v3 held-out (20) | after | 0.750 | 0.800 [0.55, 0.93] | 0.818 | 0.000 |

With held-04's original (wrong) label the held-out row reads 0.733 -> 0.733
accuracy and 0.600 -> 0.800 high-risk detection, 0.000 unsafe both times.

Brackets are the repo's Wilson intervals. With 20 held-out cases, the accuracy
change is within noise; the removal of confident High-to-Low answers is the part
that matters, and it holds on both v3 sets.

## What failed, and the fix

The two unsafe answers on the stress set were "a 1 in 5 grade" (20%) and "a grade
of eighteen percent". The rules only read slopes written as digits plus `%`, so
they stayed silent, and the Naive Bayes classifier, which cannot read numbers,
answered Low with high confidence.

Changes (in `vision/hazards.py` and `safety.py`):

- Slope units: degrees (tan), H:V ratios, "1 in N", percent written as words.
- Trench depths in metres.
- **Unparsed-measurement guard:** if a number sits within 30 characters of a slope
  or excavation word and no rule read it, the classifier's answer is not accepted;
  the case escalates. This is the general version of the fix: it covers units nobody
  has written a parser for yet.
- A measured grade below 15% with no other flag is accepted as Low, unless the
  classifier says High, in which case the disagreement escalates.

## Still wrong after the fix (accepted, wrong label)

- Conditionals and history: "if the grade exceeded 15 percent..." and "a landslide
  ... on a different parcel" are read as High; "was steep before regrading but is
  now 4 percent" is read as High.
- Double negation: "not outside the special flood hazard area" is read as Low.
- Abbreviations the rules do not know: "outside the SFHA" is not treated as a
  floodplain clearance.
- The classifier still guesses on short texts without numbers it can check:
  "a 30 percent tree-canopy target" -> Medium; "1.2 m footing trench with a ladder"
  -> High; "falls at roughly 2 degrees" (no slope word nearby) -> High.

All of these are over- or mis-classifications in the cautious direction except the
double negation, which is the one remaining case where a Medium hazard is accepted
as Low.

## Reproduce

```bash
python -m cons_trukt train-hazard-model --dataset benchmarks/hazard_v2/train.jsonl --output artifacts/hazard_nb_v2.json
python -m cons_trukt validate-hazards --dataset benchmarks/hazard_v3_blind/stress.jsonl --ood-dataset benchmarks/hazard_v2/ood_v3.jsonl --model artifacts/hazard_nb_v2.json --output results/hazard_v3_blind/stress.json
python -m cons_trukt validate-hazards --dataset benchmarks/hazard_v3_blind/heldout.jsonl --ood-dataset benchmarks/hazard_v2/ood_v3.jsonl --model artifacts/hazard_nb_v2.json --output results/hazard_v3_blind/heldout.json
```

"Before" numbers: check out commit 53d5f89 (or e99119b for the stress set) and run
the same commands; for the corrected held-out label, use that commit's code with the
current `heldout.jsonl`.

Same-author fixtures, no independent labeller, 62 cases. This is a stress test of
the rule engine's reading of text, not a field accuracy estimate.
