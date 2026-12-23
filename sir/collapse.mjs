// Does a hand-checked mapping of old (OIICS 2.01) cave-in reports help the rare 3.x collapse codes?
// Mapping, by definition in the two manuals:
//   2.01 651 "Excavation or trenching cave-in"        -> 3.x 632 "Collapse, engulfment open trench or excavation"
//   2.01 656 "Engulfment in other collapsing material" -> 3.x 633 "Collapse, engulfment loose materials or liquids"
// Other 2.01 collapse codes (655, 650, 659) mix structures and equipment and are left out.
// Same time-forward split as experiment.mjs; everything else in training is unchanged.
import fs from "node:fs";
import { loadSir } from "./load.mjs";
import { tokens, Vocab, Softmax, argmax } from "./model.mjs";

import { COLLAPSE_MAP } from "./collapse-map.mjs";
const FILE = process.argv[2] || "data/sir/January2015toJanuary2026.csv";
const R = JSON.parse(fs.readFileSync("docs/data/sir/autocode.json", "utf8"));
const { val_from, test_from } = R.data.split;
const all = loadSir(FILE);
const v3 = all.filter((r) => r.oiics === "3" && r.event);
const train = v3.filter((r) => r.date < val_from), test = v3.filter((r) => r.date >= test_from);
const extra = all.filter((r) => r.oiics === "2" && COLLAPSE_MAP[r.event]).map((r) => ({ ...r, event: COLLAPSE_MAP[r.event] }));
const doc = (r) => [...tokens(r.text), "naics_" + r.naics.slice(0, 2)];
const vocab = new Vocab(train.map(doc), { minDf: 2 });

const wilson = (k, n) => { if (!n) return [null, null]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [+((c - m) / d).toFixed(2), +((c + m) / d).toFixed(2)]; };

function fit(rows, lift) {
  const labels = [...new Set(train.map((r) => lift(r.event)))].sort();
  const X = [], y = [];
  for (const r of rows) { const k = labels.indexOf(lift(r.event)); if (k >= 0) { X.push(vocab.vec(doc(r))); y.push(k); } }
  const m = new Softmax().fit(X, y, labels, vocab.terms.length);
  return (r) => labels[argmax(m.proba(vocab.vec(doc(r))))];
}
function report(pred, lift, target) {
  const P = test.map((r) => ({ y: lift(r.event), p: pred(r) }));
  const tp = P.filter((x) => x.y === target && x.p === target).length, fn = P.filter((x) => x.y === target && x.p !== target).length, fp = P.filter((x) => x.y !== target && x.p === target).length;
  return { accuracy: +(P.filter((x) => x.y === x.p).length / P.length).toFixed(3), target, n: tp + fn, recall: tp + fn ? +(tp / (tp + fn)).toFixed(2) : null, recall_ci95: wilson(tp, tp + fn), precision: tp + fp ? +(tp / (tp + fp)).toFixed(2) : null, predicted: tp + fp };
}
const out = { mapping: COLLAPSE_MAP, old_reports_added: extra.length, by_code: Object.fromEntries(Object.keys(COLLAPSE_MAP).map((c) => [c, extra.filter((r) => all.find((a) => a.id === r.id).event === c).length])), results: {} };
for (const [name, lift, target] of [["event group (2-digit)", (c) => c.slice(0, 2), "63"], ["event code", (c) => c, "632"]]) {
  const base = report(fit(train, lift), lift, target), plus = report(fit(train.concat(extra), lift), lift, target);
  out.results[name] = { oiics3_only: base, with_mapped_cave_ins: plus };
  console.log(name, "\n  3.x only      ", JSON.stringify(base), "\n  + old cave-ins", JSON.stringify(plus));
}
fs.writeFileSync("docs/data/sir/collapse.json", JSON.stringify(out, null, 1));
