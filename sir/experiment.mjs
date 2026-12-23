// Autocoding OSHA severe-injury narratives into OIICS 3.x codes, with a time-forward test.
//
// Train: OIICS-3 rows with event dates before 2025-04-01. Validation (for thresholds): 2025-04 to 2025-06.
// Test: 2025-07-01 onward, never seen during development of the thresholds.
// Question 1: how well does a small model code narratives, and what share can it code at a
//             chosen accuracy while sending the rest to a person?
// Question 2: nine years of OIICS-2 rows exist. Do they help a 3.x coder, and how must they be mapped?
//             naive pooling (codes taken as-is) vs a title crosswalk vs a crosswalk learned from the data.
import fs from "node:fs";
import { loadSir, norm } from "./load.mjs";
import { tokens, Vocab, NaiveBayes, Softmax, argmax, predictExported } from "./model.mjs";

const FILE = process.argv[2] || "data/sir/January2015toJanuary2026.csv";
const OUT = "docs/data/sir";
// test = the newest six months, validation = the three before (months counted from the latest event date)
const monthsBefore = (iso, n) => { const d = new Date(iso.slice(0, 7) + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); };
const TARGET = [0.9, 0.95];

const all = loadSir(FILE);
const latest = all.map((r) => r.date).sort().at(-1);
const T_TEST = process.env.T_TEST || monthsBefore(latest, 6), T_VAL = process.env.T_VAL || monthsBefore(T_TEST, 3);
const v3 = all.filter((r) => r.oiics === "3");
const v2 = all.filter((r) => r.oiics === "2");
const train = v3.filter((r) => r.date < T_VAL), val = v3.filter((r) => r.date >= T_VAL && r.date < T_TEST), test = v3.filter((r) => r.date >= T_TEST);
console.log(`rows ${all.length}; OIICS-3 ${v3.length} (train ${train.length}, val ${val.length}, test ${test.length}); OIICS-2 ${v2.length}`);

// a label counts only when that field is coded in 3.x
const f3 = (k, n) => (r) => (r["v_" + k] === "3" && r[k] ? (n ? r[k].slice(0, n) : r[k]) : null);
const TASKS = { event: f3("event"), event2: f3("event", 2), nature2: f3("nature", 2), part2: f3("part", 2), source2: f3("source", 2) };

const doc = (r) => [...tokens(r.text), "naics_" + r.naics.slice(0, 2)];
const D = new Map(all.map((r) => [r.id, doc(r)]));
const vocab = new Vocab(train.map((r) => D.get(r.id)), { minDf: 2 });
const vecOf = new Map();
const vec = (r) => vecOf.get(r.id) || (vecOf.set(r.id, vocab.vec(D.get(r.id))), vecOf.get(r.id));
console.log(`vocabulary ${vocab.terms.length} features`);

function labelSpace(rows, f) { const c = {}; for (const r of rows) { const y = f(r); if (y) c[y] = (c[y] || 0) + 1; } return Object.keys(c).sort(); }

function score(model, rows, f, labels) {
  const out = rows.map((r) => { const p = model.proba(vec(r)); const k = argmax(p); return { y: f(r), pred: labels[k], conf: p[k] }; }).filter((o) => o.y);
  return out;
}
const acc = (o) => o.filter((x) => x.y === x.pred).length / o.length;
function macroF1(o) {
  const L = [...new Set(o.map((x) => x.y))]; let s = 0;
  for (const l of L) { const tp = o.filter((x) => x.pred === l && x.y === l).length, fp = o.filter((x) => x.pred === l && x.y !== l).length, fn = o.filter((x) => x.y === l && x.pred !== l).length; s += tp ? (2 * tp) / (2 * tp + fp + fn) : 0; }
  return s / L.length;
}
// threshold chosen on validation: lowest confidence whose accepted accuracy >= target
function threshold(o, target) {
  const s = [...o].sort((a, b) => b.conf - a.conf); let ok = 0, best = 1.01;
  s.forEach((x, i) => { ok += x.y === x.pred; if (i >= 30 && ok / (i + 1) >= target) best = x.conf; });
  return best;
}
function selective(o, t) { const a = o.filter((x) => x.conf >= t); return { threshold: +t.toFixed(3), coverage: +(a.length / o.length).toFixed(3), accuracy: a.length ? +acc(a).toFixed(3) : null }; }

const R = { data: { rows: all.length, v3: v3.length, v2: v2.length, train: train.length, val: val.length, test: test.length, vocab: vocab.terms.length, split: { val_from: T_VAL, test_from: T_TEST, test_to: test.map((r) => r.date).sort().at(-1) } }, tasks: {} };

function run(name, f, model, rows, labels, extra = {}) {
  const Xi = rows.map((r) => vec(r)), y = rows.map((r) => labels.indexOf(f(r)));
  const keep = y.map((k, i) => (k >= 0 ? i : -1)).filter((i) => i >= 0);
  const t0 = Date.now();
  model.fit(keep.map((i) => Xi[i]), keep.map((i) => y[i]), labels, vocab.terms.length, extra.weights ? { weights: keep.map((i) => extra.weights[i]) } : {});
  const ov = score(model, val, f, labels), ot = score(model, test, f, labels);
  const res = { accuracy: +acc(ot).toFixed(3), macro_f1: +macroF1(ot).toFixed(3), seconds: +((Date.now() - t0) / 1000).toFixed(1) };
  for (const tg of TARGET) res[`at${Math.round(tg*100)}`] = selective(ot, threshold(ov, tg));
  console.log(`  ${name.padEnd(28)} acc ${res.accuracy}  macroF1 ${res.macro_f1}  @0.95: cover ${res.at95.coverage} acc ${res.at95.accuracy}`);
  return { res, model, ot };
}

const models = {};
for (const [task, f] of Object.entries(TASKS)) {
  const labels = labelSpace(train, f);
  console.log(`${task}: ${labels.length} classes`);
  const T = (R.tasks[task] = { classes: labels.length, methods: {} });
  const counts = {}; train.forEach((r) => (counts[f(r)] = (counts[f(r)] || 0) + 1));
  const maj = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const tl = test.filter((r) => f(r));
  T.methods.majority = { accuracy: +(tl.filter((r) => f(r) === maj).length / tl.length).toFixed(3) };
  T.methods.naive_bayes = run("naive Bayes", f, new NaiveBayes(), train, labels).res;
  const lr = run("logistic regression (3.x)", f, new Softmax(), train, labels);
  T.methods.logreg = lr.res; models[task] = { m: lr.model, labels, ot: lr.ot };
}

// ---- Question 2: can the OIICS-2 rows help? (event codes only) ----
const key = (s) => norm(s).toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
const v3title = new Map(); for (const r of v3) v3title.set(key(r.event_title), r.event);
const titleMap = new Map(); for (const r of v2) { const k = key(r.event_title); if (v3title.has(k)) titleMap.set(r.event, v3title.get(k)); }
// learned crosswalk: what the 3.x model predicts for each 2.01 code's narratives
const { m: lr3, labels: L3 } = models.event;
const votes = new Map();
for (const r of v2) { if (!r.event) continue; const k = argmax(lr3.proba(vec(r))); const v = votes.get(r.event) || {}; v[L3[k]] = (v[L3[k]] || 0) + 1; votes.set(r.event, v); }
const learned = new Map(), crosswalk = [];
for (const [c2, v] of votes) {
  const n = Object.values(v).reduce((a, b) => a + b, 0); const [c3, top] = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
  const title2 = v2.find((r) => r.event === c2).event_title, title3 = v3.find((r) => r.event === c3)?.event_title;
  crosswalk.push({ v2: c2, v2_title: title2, v3: c3, v3_title: title3, share: +(top / n).toFixed(3), n, by_title: titleMap.get(c2) || null });
  if (n >= 10 && top / n >= 0.5) learned.set(c2, c3);
}
crosswalk.sort((a, b) => b.n - a.n);
const sameCode = crosswalk.filter((c) => c.v2 === c.v3).length;
const agreeTitle = crosswalk.filter((c) => c.by_title && learned.get(c.v2) === c.by_title).length, bothTitle = crosswalk.filter((c) => c.by_title && learned.has(c.v2)).length;
R.crosswalk = { v2_codes: votes.size, learned_mapped: learned.size, rows_mapped_learned: v2.filter((r) => learned.has(r.event)).length, title_mapped: titleMap.size, rows_mapped_title: v2.filter((r) => titleMap.has(r.event)).length,
  learned_maps_code_to_itself: sameCode, learned_agrees_with_title: `${agreeTitle}/${bothTitle}` };
console.log("crosswalk", R.crosswalk);

for (const task of ["event", "event2"]) {
  const f = TASKS[task], labels = models[task].labels, T = R.tasks[task].methods;
  const lift = (code) => (task === "event" ? code : code?.slice(0, 2));
  const variants = {
    pooled_naive: v2.map((r) => ({ ...r, event: r.event })),
    pooled_title_crosswalk: v2.filter((r) => titleMap.has(r.event)).map((r) => ({ ...r, event: titleMap.get(r.event) })),
    pooled_learned_crosswalk: v2.filter((r) => learned.has(r.event)).map((r) => ({ ...r, event: learned.get(r.event) })),
  };
  for (const [name, extra] of Object.entries(variants)) {
    const rows = train.concat(extra);
    const weights = rows.map((r, i) => (i < train.length ? 1 : 0.5));
    T[name] = run(`logreg + 2.01 ${name.replace("pooled_", "")}`, (r) => (r.event ? lift(r.event) : null), new Softmax(), rows, labels, { weights }).res;
  }
}

// errors worth reading: confident mistakes on the event code
const conf = models.event.ot.map((o, i) => ({ ...o, r: test.filter((r) => r.event)[i] })).filter((o) => o.y !== o.pred).sort((a, b) => b.conf - a.conf).slice(0, 12)
  .map((o) => ({ id: o.r.id, conf: +o.conf.toFixed(3), coded: o.y + " " + o.r.event_title, predicted: o.pred, text: o.r.text.slice(0, 220) }));
R.confident_errors = conf;

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/crosswalk.json`, JSON.stringify(crosswalk));
fs.writeFileSync(`${OUT}/autocode.json`, JSON.stringify(R, null, 1));
