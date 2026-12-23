# Cons.trukt - Construction Intelligence OS

[![Live Demo](https://img.shields.io/badge/Live_Demo-open-2DA44E?style=for-the-badge&logo=githubpages)](https://siddhantdamre.github.io/Cons.trukt/)
[![Portfolio Guide](https://img.shields.io/badge/Portfolio-context-0969DA?style=for-the-badge&logo=github)](https://github.com/Siddhantdamre/Siddhantdamre/blob/main/PORTFOLIO.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Cons.trukt is a construction decision-support project with three connected surfaces:

- the [injury report coder](https://siddhantdamre.github.io/Cons.trukt/coder.html), which codes injury narratives to OIICS 3 in the browser, trained and re-checked monthly on OSHA's severe-injury reports (see below)

- the [live trench pre-plan](https://siddhantdamre.github.io/Cons.trukt/), a zero-key browser tool for OSHA soil-condition downgrades, protective-system planning geometry, entry hold points, official citations, and printable field records
- a typed Python document-intelligence pipeline for PDF extraction, OCR fallback, hazard analysis, regulatory retrieval, structured task generation, and optional PostgreSQL persistence

The repository has been hardened from a flat-script prototype into a modular Python package. Legacy script names are still present as compatibility wrappers, but production logic now lives under `src/cons_trukt/` with typed configuration, batch ingestion, structured logging, and testable adapters.

## Injury report coder

**Live:** [injury report coder](https://siddhantdamre.github.io/Cons.trukt/coder.html) · **Data:** [`docs/data/sir/`](docs/data/sir/)

Every serious workplace injury in the US gets coded by hand into the BLS OIICS system (event,
nature, body part, source) by OSHA staff, insurers and safety teams. This page does it in the
browser. Paste a narrative and it suggests OIICS 3 codes. It marks a code **auto** only when its
confidence passed a threshold that kept accepted codes at least 95% correct on later reports.
It also checks OSHA's 8-hour and 24-hour reporting deadlines (29 CFR 1904.39) and shows the most
similar real construction reports. A monthly GitHub Actions job downloads OSHA's newest file,
retrains, and publishes only if the newest months are coded at least as well as before.

**Data:** OSHA Severe Injury Reports, 107,683 reports from January 2015 to January 2026, of which
19,321 are from construction employers. Federal OSHA jurisdiction only.

**Finding 1: the codes changed meaning in 2024.** OSHA switched these reports from OIICS 2.01 to
3.x for events from 2024. 116 event codes appear in both versions, and **113 of them mean
something different**. Code 6213 was "struck by swinging part of powered vehicle" and is now
"non-venomous animal bites". 21,911 reports carry one of these reused codes, so counting a code
across 2015 to 2025 without its version silently mixes unrelated injuries. The version is not
in the file. `sir/load.mjs` infers it per field from the (code, title) pairs seen before and
after the switch.

**Finding 2: the old data does not help a new coder, and naive pooling ruins it.** Results on the
5,568 newest reports (July 2025 to January 2026; trained on events before April 2025):

| Event group (33 classes) | Accuracy | Coded automatically at the 95% threshold (accuracy of those) |
|---|---|---|
| Most common class | 21.7% | - |
| Naive Bayes | 77.5% | 47.8% (95.1%) |
| **Logistic regression, OIICS 3 only** | **79.5%** | **53.5% (95.6%)** |
| + 88,250 older reports, codes taken as-is | 25.6% | 2.9% (89.0%) |
| + older reports mapped by identical title | 79.1% | 51.9% (95.9%) |
| + older reports mapped by a crosswalk learned from the model | 78.9% | 57.5% (94.7%) |

**A local LLM does worse.** On 100 of the same test reports, qwen2.5 7B (Ollama, zero-shot, given the 33 group names with examples) chose the right event group 42% of the time. The 2.6 MB browser model got 76% on the same 100. The LLM took about 30 s per report on CPU ([`sir/llm-baseline.mjs`](sir/llm-baseline.mjs), [`llm-baseline.json`](docs/data/sir/llm-baseline.json)). One prompt, one model, 100 reports: a fine-tuned or larger LLM may do better.

**Finding 3: the exception is a rare, well-defined code.** The 3.x training data has only 23
trench cave-ins, and the 3.x-only model **never** predicted the collapse group on the test
months (0 of 16). Adding the 97 older cave-in reports, mapped by definition (2.01 651
"Excavation or trenching cave-in" to 3.x 632), raised recall to 8 of 16 (95% CI 0.28 to 0.72,
precision 0.8). Overall accuracy was unchanged. The deployed model includes this mapping
([`sir/collapse.mjs`](sir/collapse.mjs)).

**Deployed browser model** (2.6 MB, pruned; accuracy on the same test months / share coded
automatically / accuracy of those): event code (217 classes) 55.9% / 12% / 97%; event group
80.3% / 56% / 95%; nature group 89.3% / 86% / 95%; body part group 79.0% / 66% / 95%; source
group 68.5% / 34% / 95%. Human coders also disagree at the full-code level. A 2020 study of
agricultural injury narratives found coders agreed on only 40% of 4-digit event codes.

**Cave-ins in the data:** 113 reports from 2015 to 2025, 15 of them in 2025 (up from 7 in 2024).
81% led to an OSHA inspection, against 38% of construction reports overall.

**Prior work:** BLS has autocoded SOII narratives since 2014. It started with logistic
regression, later moved to neural networks ([Measure 2017](https://www.bls.gov/iif/automated-coding/deep-neural-networks.pdf)),
and published an archived training repository. NIOSH ran an OIICS autocoding challenge, and
papers report about 89% event accuracy with BERT on OSHA narratives. All of these target OIICS
2.01 or earlier, or are not open. This coder targets OIICS 3, abstains instead of guessing, is
tested forward in time, and runs offline in a browser.

**Limits:** These months were looked at while fixing a tokenizer bug and while adding the
cave-in mapping, so they are not a pristine hold-out. Each monthly retrain is scored on newer
reports. Labels are OSHA's codes, which contain coder error. Severe injuries only, federal
jurisdiction only. The coder suggests codes; it does not replace a trained coder.

```bash
node sir/fetch.mjs                 # download OSHA's latest SIR file (~16 MB zip)
node sir/experiment.mjs            # time-forward evaluation, writes docs/data/sir/autocode.json
node sir/collapse.mjs              # cave-in mapping test
node sir/deploy.mjs                # browser model, docs/data/sir/model.json
node sir/insights.mjs              # construction findings
node --test sir/sir.test.mjs       # tests (no download needed)
```

## Headline: the 1.000 scores did not survive a blind test

The v2 hazard benchmark reports 1.000 accuracy on accepted cases. On 42 new cases
written before the predictor ever saw them (other units, number words, negation,
conditionals, abbreviations) it scored **0.640**, and 2 of 19 high-risk cases were
confidently called Low: "a 1 in 5 grade" and "a grade of eighteen percent". The
rules could not read those numbers, and the lexical classifier that answered instead
cannot read numbers at all.

The fix reads more slope and depth units, and adds a guard: when a measurement sits
next to a slope or trench word and no rule read it, the classifier is not allowed to
answer; the case escalates. On a separate 20-case held-out set written before the
fix, unsafe High-to-Low answers went from 1 to 0, high-risk detection from 0.545 to
0.818 and accuracy when accepted from 0.667 to 0.800 (coverage 0.750, unchanged). v2
results are unchanged. Small, same-author sets: protocol, remaining failures and
commands in [`docs/evaluation/hazard_v3_blind.md`](docs/evaluation/hazard_v3_blind.md).

## Recruiter Quick Look

| What to check | Why it matters |
| --- | --- |
| [Live trench pre-plan](https://siddhantdamre.github.io/Cons.trukt/) | Runs immediately in the browser and produces a printable, clause-cited field worksheet. |
| `src/cons_trukt/pipeline/runner.py` | Shows orchestration instead of one-off script execution. |
| `src/cons_trukt/processing/` and `src/cons_trukt/vision/` | Separates OCR and topographical risk logic. |
| `src/cons_trukt/intent.py` and `safety.py` | Rejects non-hazard commands before severity classification. |
| `src/cons_trukt/retrieval/` | Chroma retrieval plus a fitted, serializable offline TF-IDF index. |
| `tests/` | Lets reviewers validate behavior without local Chroma, Ollama, OCR, or Postgres services. |
| `benchmarks/hazard_v2/` | Authoritative edge cases, selective prediction, and OOD rejection. |
| `benchmarks/retrieval_v2/` | Official OSHA/FEMA/EPA/ADA sources plus abstention tests. |

## Problem

Construction teams often make decisions from disconnected PDFs, scans, spreadsheets, permit records, and project-management updates. Cons.trukt explores how to turn that fragmented input into a decision-support workflow that is easier to inspect, test, and review.

For direct field use, the public app intentionally narrows that broad problem to
one high-consequence task: planning cave-in protection before a trench is
entered. It applies the federal OSHA Subpart P tables conservatively, requires
competent-person confirmation, treats freely seeping water as Type C, keeps the
under-5-ft exception conditional, and places excavations deeper than 20 ft on an
RPE-design hold. The calculator is not a soil classifier or shoring design.

## Core Workflow

The production pipeline is centered around `src/cons_trukt/pipeline/runner.py` and the CLI:

1. `PDFTextExtractor`
   Reads text from a PDF with `pdfplumber`; if the PDF has no text layer, it uses `pdf2image` and `pytesseract` for OCR.

2. `HazardAnalyzer`
   Detects site conditions such as steep slopes, contour/topographical signals, water buffers, wetlands, and drainage hazards.

3. Precedent retrieval
   `ChromaPrecedentStore` supports the production memory path. The
   dependency-free `TfidfPrecedentStore` provides a fitted, serializable
   offline path for tests, demos, and benchmark evaluation.

4. `OllamaTaskBackend`
   Prompts an Ollama-served local model (`llama3.2`) for a strict JSON task list. Gemini remains an optional backend when explicitly configured.

5. `PostgresTaskRepository` and result export
   Persists generated tasks when `CONS_TRUKT_DB_URL` is configured and always exports timestamped JSON results.

## Architecture

```mermaid
flowchart LR
    A[Blueprint PDF] --> B[PDF text extractor]
    B --> C[OCR fallback]
    B --> D[Hazard analyzer]
    C --> D
    D --> E[Chroma precedent retrieval]
    E --> F[Model backend]
    D --> F
    F --> G[Validated task schema]
    G --> H[PostgreSQL repository]
    G --> I[Timestamped JSON results]
```

## Repository Structure

```text
.
|-- README.md
|-- pyproject.toml
|-- config/
|   `-- default.yaml
|-- src/
|   `-- cons_trukt/
|       |-- cli.py
|       |-- config.py
|       |-- audit.py
|       |-- processing/
|       |-- vision/
|       |-- retrieval/
|       |-- models/
|       |-- pipeline/
|       |-- storage/
|       `-- utils/
|-- tests/
|-- main.py
|-- train_all_data.py
|-- query_os.py
|-- validate_accuracy.py
|-- training_data/
`-- c_os_memory/
```

## Dependencies

The repository ships with a `pyproject.toml` that separates production dependencies from optional Gemini and development tooling.

```bash
pip install -e .
pip install -e ".[dev]"
pip install -e ".[gemini]"  # optional
```

External runtime tools and services:

- Ollama
- Tesseract OCR
- Poppler
- PostgreSQL, only if persistence/audits are required
- Git LFS for large datasets and binary artifacts

Pull the local model:

```bash
ollama pull llama3.2
```

If cloning fresh, pull large assets:

```bash
git lfs install
git lfs pull
```

## Configuration

Runtime behavior is controlled by `config/default.yaml` plus environment overrides:

- `CONS_TRUKT_DB_URL` for PostgreSQL persistence and audits
- `CONS_TRUKT_CHROMA_PATH` for Chroma memory location
- `CONS_TRUKT_OLLAMA_MODEL` for local model selection
- `CONS_TRUKT_BACKEND` for backend selection (`ollama` or `gemini`)
- `CONS_TRUKT_POPPLER_PATH` and `CONS_TRUKT_TESSERACT_CMD` for local OCR tools
- `GOOGLE_API_KEY` only when the optional Gemini backend is explicitly selected

## How To Run

Generate synthetic seed data:

```bash
python -m cons_trukt generate-seed-data --config config/default.yaml --output-dir training_data/generated
```

Build or refresh Chroma memory:

```bash
python -m cons_trukt ingest --config config/default.yaml --data-dir training_data
```

Query historical memory:

```bash
python -m cons_trukt query --config config/default.yaml "common reasons for plan review rejection on steep slopes"
```

Run the blueprint pipeline:

```bash
python -m cons_trukt run --config config/default.yaml --input plan.pdf
```

Validate recent task output:

```bash
python -m cons_trukt audit --config config/default.yaml
```

Train and evaluate the offline hazard baseline:

```bash
python scripts/build_v2_benchmarks.py
python -m cons_trukt train-hazard-model \
  --dataset benchmarks/hazard_v2/train.jsonl \
  --output artifacts/hazard_nb_v2.json
python -m cons_trukt validate-hazards
python -m cons_trukt assess-hazard \
  "An eight-foot trench in unstable soil lacks a protective system."
```

Fit, evaluate, and query the offline precedent index:

```bash
python -m cons_trukt fit-precedent-index \
  --corpus benchmarks/retrieval_v2/corpus.jsonl \
  --output artifacts/precedent_tfidf_v2.json
python -m cons_trukt evaluate-retrieval \
  --queries benchmarks/retrieval_v2/queries.jsonl \
  --model artifacts/precedent_tfidf_v2.json \
  --output results/retrieval_v2/evaluation.json
python -m cons_trukt query-offline \
  "ladder egress in a trench four feet deep" \
  --model artifacts/precedent_tfidf_v2.json
```

Run tests:

```bash
make verify
```

Equivalent commands are `python -m ruff check src scripts tests`,
`python -m mypy src`, and `python -m pytest -q`. Run `make evaluate` to
regenerate the v2 retrieval and hard-OOD hazard reports.

## Hazard Benchmark v2

Version 2 combines the original slope/water cases with OSHA excavation
protection and egress, FEMA floodplain elevation review, EPA construction
stormwater controls, ADA ramp screening, threshold distractors, and 12
unrelated requests. The production-facing predictor can accept or escalate;
it does not force every input into `Low`, `Medium`, or `High`.

| Metric | Score |
| --- | ---: |
| Accuracy on accepted cases | 1.000 |
| In-domain coverage | 0.889 |
| High-risk detection | 1.000 |
| Unsafe High-to-Low rate | 0.000 |
| Out-of-domain rejection | 1.000 |

Four of 36 in-domain cases were escalated because confidence did not clear the
acceptance threshold. That is intentional: selective accuracy is safer than
claiming universal coverage. See `docs/evaluation/hazard_v2.md`.

## Regulatory Retrieval Benchmark v2

The v2 index contains nine frozen source summaries derived from official OSHA,
FEMA, EPA, and U.S. Department of Justice pages. Its 15-query suite includes
paraphrases, neighboring-rule distractors, and four unrelated questions.

| Metric | Score |
| --- | ---: |
| Recall@1 | 1.000 |
| Recall@3 | 1.000 |
| Accuracy when accepted | 1.000 |
| Out-of-domain rejection | 1.000 |
| False acceptance | 0.000 |

These are regression results on a compact curated corpus, not proof that the
system covers every jurisdiction or current code edition.

## Hazard Benchmark v1

The repository includes a compact synthetic benchmark for three-way site-risk
classification (`Low`, `Medium`, `High`). The split contains 36 training
examples and 18 frozen held-out examples covering numeric slope thresholds,
instability language, water-only constraints, negation, and out-of-scope notes.

| System | Held-out accuracy | Macro F1 | Errors |
| --- | ---: | ---: | ---: |
| Deterministic rules | 1.000 | 1.000 | 0 / 18 |
| Trained Naive Bayes baseline | 0.778 | 0.763 | 4 / 18 |
| Conservative hybrid | 1.000 | 1.000 | 0 / 18 |

These results are regression evidence on a small synthetic dataset, not a claim
of field-ready geotechnical accuracy. The full protocol and failure analysis are
in `docs/evaluation/hazard_v1.md`.

## Precedent Retrieval Benchmark v1

The offline retrieval benchmark contains 12 synthetic construction-guidance
documents and 13 paraphrased queries. It includes a regression case that maps
domain variants such as `steep hillside` to `slope` rather than over-ranking
generic documents that merely contain `review` or `construction`.

| Metric | Score |
| --- | ---: |
| Recall@1 | 1.000 |
| Recall@3 | 1.000 |
| Mean reciprocal rank | 1.000 |

The score demonstrates deterministic ranking on a compact synthetic fixture,
not semantic search quality on real permit archives.

## Current Demo State

The GitHub Pages surface gives a recruiter-friendly product overview. The local package is now structured so reviewers can inspect package boundaries, run unit tests, and see how OCR, retrieval, LLM reasoning, and persistence are separated.

## Known Gaps

- Full pipeline execution still requires local runtime dependencies and services.
- There is no lockfile or Docker Compose path yet.
- The v2 benchmark is curated from public requirements but is not yet
  independently labeled by licensed engineers or code officials.
- Regulatory coverage is federal and narrow; state, local, and project-specific
  requirements must be added before deployment.
- The lexical precedent benchmark is small and does not replace dense retrieval,
  reranking, source freshness checks, or jurisdiction filters.
- Real construction, permitting, geotechnical, and environmental decisions require qualified human review.

## Roadmap

- Add sample fixtures under `examples/`.
- Add a Docker Compose path for one-command local review.
- Add richer OCR/vision regression tests.
- Expand Hazard Benchmark v1 with expert-reviewed, de-identified plan excerpts.
- Compare the offline lexical index with dense and hybrid retrieval on de-identified records.
- Add screenshots or a hosted interactive demo with safe synthetic data.

## License

MIT

## Disclaimer

This is a decision-support prototype, not a replacement for licensed engineering review.
