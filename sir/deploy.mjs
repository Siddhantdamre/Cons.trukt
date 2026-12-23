// Train the browser models on all OIICS 3 rows before the test window, prune small weights,
// and record how the pruned models score on the test window. Run after experiment.mjs (it reads its
// thresholds and split from docs/data/sir/autocode.json).
import fs from "node:fs";
import { loadSir } from "./load.mjs";
import { tokens, Vocab, Softmax, predictExported } from "./model.mjs";
import { unpack } from "../docs/oiics.mjs";
import { COLLAPSE_MAP } from "./collapse-map.mjs";

const FILE = process.argv[2] || "data/sir/January2015toJanuary2026.csv";
const OUT = "docs/data/sir";
const R = JSON.parse(fs.readFileSync(`${OUT}/autocode.json`, "utf8"));
const { test_from } = R.data.split;
const all = loadSir(FILE);
const f3 = (k, n) => (r) => (r["v_" + k] === "3" && r[k] ? (n ? r[k].slice(0, n) : r[k]) : null);
const TASKS = { event: f3("event"), event2: f3("event", 2), nature2: f3("nature", 2), part2: f3("part", 2), source2: f3("source", 2) };
const KEEP = { event: Number(process.env.KEEP_EVENT || 0.5), other: Number(process.env.KEEP || 0.25) };
const doc = (r) => [...tokens(r.text), "naics_" + r.naics.slice(0, 2)];
const full = all.filter((r) => r.oiics === "3" && r.date < test_from), test = all.filter((r) => r.oiics === "3" && r.date >= test_from);
// old cave-in reports relabelled to their 3.x codes (event tasks only; see collapse.mjs for the evidence)
const caveIns = all.filter((r) => r.oiics === "2" && COLLAPSE_MAP[r.event]).map((r) => ({ ...r, event: COLLAPSE_MAP[r.event], v_event: "3" }));
const vocab = new Vocab(full.map(doc), { minDf: 3 });
const tasks = {}, exported = {}, used = new Map(); // term -> shared index
const ref = (t) => (used.has(t) ? used.get(t) : (used.set(t, used.size), used.size - 1));
for (const [task, f] of Object.entries(TASKS)) {
  const labels = [...new Set(full.map(f).filter(Boolean))].sort();
  const rows = task.startsWith("event") ? full.concat(caveIns) : full;
  const X = [], y = [];
  for (const r of rows) { const k = labels.indexOf(f(r)); if (k >= 0) { X.push(vocab.vec(doc(r))); y.push(k); } }
  const m = new Softmax().fit(X, y, labels, vocab.terms.length);
  const ex = (exported[task] = m.export(vocab, { keep: task === "event" ? KEEP.event : KEEP.other }));
  const packed = { labels: ex.labels, bias: ex.bias, w: Object.fromEntries(Object.entries(ex.w).map(([t, row]) => [ref(t), row])) };
  const ok = test.filter((r) => f(r));
  const preds = ok.map((r) => ({ y: f(r), top: predictExported(ex, r.text, ["naics_" + r.naics.slice(0, 2)])[0] }));
  const hit = preds.filter((p) => p.top.label === p.y).length;
  const t95 = R.tasks[task].methods.logreg.at95.threshold, acc95 = preds.filter((p) => p.top.p >= t95);
  R.tasks[task].deployed = {
    accuracy_on_test: +(hit / ok.length).toFixed(3),
    auto_at_95: { coverage: +(acc95.length / preds.length).toFixed(3), accuracy: acc95.length ? +(acc95.filter((p) => p.top.label === p.y).length / acc95.length).toFixed(3) : null },
    terms: Object.keys(ex.w).length, trained_on: `OIICS 3 rows before ${test_from}${task.startsWith("event") ? ` + ${caveIns.length} mapped 2.01 cave-ins` : ""}`,
  };
  console.log(`${task}: pruned model ${R.tasks[task].deployed.accuracy_on_test} auto ${JSON.stringify(R.tasks[task].deployed.auto_at_95)} (${Object.keys(ex.w).length} terms; unpruned logreg ${R.tasks[task].methods.logreg.accuracy})`);
  tasks[task] = { ...packed, threshold_95: t95, threshold_90: R.tasks[task].methods.logreg.at90.threshold };
}
const titles = {};
for (const r of all) for (const k of ["event", "nature", "part", "source"]) if (r[k] && r["v_" + k] === "3") (titles[k] ??= {})[r[k]] = r[k + "_title"];
// readable names for 2-digit groups: the "unspecified" (xx0) code title, else the commonest title in the group
const groups = {};
for (const k of ["event", "nature", "part", "source"]) {
  const cnt = {};
  for (const r of full) if (r[k] && r["v_" + k] === "3") { const g = r[k].slice(0, 2); (cnt[g] ??= {})[r[k + "_title"]] = (cnt[g][r[k + "_title"]] || 0) + 1; }
  groups[k] = Object.fromEntries(Object.entries(cnt).map(([g, t]) => {
    const u = titles[k][g + "0"];
    return [g, u ? u.replace(/\s*unspecified$/i, "") : Object.entries(t).sort((a, b) => b[1] - a[1])[0][0].replace(/\s*n\.e\.c\.$/i, "")];
  }));
}
const terms = [...used.keys()];
const file = { terms, idf: terms.map((t) => Math.round(vocab.idf[vocab.index.get(t)] * 1000) / 1000), tasks, titles, groups, cave_ins_added: caveIns.length };
// the packed file must predict the same codes as the in-memory export
const u = unpack(file);
for (const task of Object.keys(TASKS)) for (const r of test.slice(0, 300)) {
  const x = ["naics_" + r.naics.slice(0, 2)];
  if (predictExported(u[task], r.text, x)[0].label !== predictExported(exported[task], r.text, x)[0].label) throw new Error(`packed model differs on ${task} ${r.id}`);
}
fs.writeFileSync(`${OUT}/model.json`, JSON.stringify(file));
fs.writeFileSync(`${OUT}/autocode.json`, JSON.stringify(R, null, 1));
console.log(`model.json ${(fs.statSync(`${OUT}/model.json`).size / 1e6).toFixed(2)} MB`);
