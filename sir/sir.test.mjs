// Tests for the severe-injury coder. Synthetic inputs only, so they run without the OSHA download.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseCsv } from "./csv.mjs";
import { loadSir, isoDate } from "./load.mjs";
import { tokens, Vocab, Softmax, NaiveBayes, argmax, predictExported } from "./model.mjs";

test("CSV: quoted fields with commas, quotes and line breaks", () => {
  const rows = parseCsv('a,b,c\n1,"x, y","he said ""hi""\nthen left"\r\n2,,z\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].b, "x, y");
  assert.equal(rows[0].c, 'he said "hi"\nthen left');
  assert.equal(rows[1].b, "");
});

test("dates and OIICS version per field", () => {
  assert.equal(isoDate("7/4/2025"), "2025-07-04");
  const head = '"ID","EventDate","Primary NAICS","Final Narrative","Event","EventTitle","Nature","NatureTitle","Part of Body","Part of Body Title","Source","SourceTitle","Inspection","FederalState"';
  const line = (id, d, e, et, n = "111", nt = "Fractures") => `"${id}",${d},"238910","Worker hurt","${e}","${et}","${n}","${nt}","513","Lower leg(s)","4210","Dirt",,"1"`;
  const csv = [head,
    line(1, "3/1/2018", "6213", "Struck by swinging part of powered vehicle"),
    line(2, "5/1/2019", "651", "Excavation or trenching cave-in", "111", " Fractures"), // 2.01 titles can start with a space too
    line(3, "2/1/2024", "6213", " Non-venomous animal bites except \"\"bugs\"\""),
    line(4, "6/1/2025", "632", " Collapse, engulfment  open trench or excavation"),
  ].join("\n");
  const f = path.join(os.tmpdir(), `sir-${process.pid}.csv`); fs.writeFileSync(f, csv);
  const rows = loadSir(f); fs.unlinkSync(f);
  assert.deepEqual(rows.map((r) => r.oiics), ["2", "2", "3", "3"]);
  assert.equal(rows[3].event_title, "Collapse, engulfment open trench or excavation"); // whitespace normalised
  // the same code means different things in the two versions
  assert.notEqual(rows[0].event_title, rows[2].event_title);
  assert.equal(rows[0].event, rows[2].event);
});

test("tokens: fall heights become words, bigrams added", () => {
  const t = tokens("Fell 12 feet from a 4-foot ladder; 35 ft drop");
  for (const w of ["ftm", "ftxs", "ftxxl", "ladder", "fell ftm"]) assert.ok(t.includes(w), w);
  assert.ok(!t.some((w) => /\d/.test(w)));
});

test("softmax regression and naive Bayes learn a separable toy problem; export keeps predictions", () => {
  const data = [["fell from roof ladder", "41"], ["fell off scaffold height", "41"], ["fell through skylight roof", "41"],
    ["hand caught in conveyor", "65"], ["finger caught in press", "65"], ["arm pulled into rollers caught", "65"],
    ["trench wall caved in buried", "63"], ["excavation collapsed soil buried", "63"], ["cave-in trench engulfed", "63"]];
  const docs = data.map(([t]) => tokens(t)), labels = ["41", "63", "65"];
  const vocab = new Vocab(docs, { minDf: 1 });
  const X = docs.map((d) => vocab.vec(d)), y = data.map(([, l]) => labels.indexOf(l));
  const lr = new Softmax({ epochs: 60, lr: 1 }).fit(X, y, labels, vocab.terms.length);
  const nb = new NaiveBayes().fit(X, y, labels, vocab.terms.length);
  const q = vocab.vec(tokens("worker buried when trench caved"));
  assert.equal(labels[argmax(lr.proba(q))], "63");
  assert.equal(labels[argmax(nb.proba(q))], "63");
  const ex = lr.export(vocab, { keep: 0 });
  assert.equal(predictExported(ex, "worker fell from the roof")[0].label, "41");
  assert.equal(predictExported(ex, "glove caught in conveyor rollers")[0].label, "65");
});

test("published evaluation: model beats baselines, abstention keeps accepted codes near 95%", () => {
  const R = JSON.parse(fs.readFileSync(new URL("../docs/data/sir/autocode.json", import.meta.url), "utf8"));
  assert.ok(R.data.test >= 1000, "test set size");
  assert.ok(R.data.split.test_from > R.data.split.val_from);
  for (const [task, t] of Object.entries(R.tasks)) {
    const m = t.methods;
    assert.ok(m.logreg.accuracy > m.majority.accuracy + 0.2, `${task} beats majority`);
    if (m.logreg.at95.coverage > 0.05) assert.ok(m.logreg.at95.accuracy >= 0.92, `${task} accepted accuracy ${m.logreg.at95.accuracy}`);
  }
  // pooling old-version codes without mapping must not be presented as an improvement
  assert.ok(R.tasks.event2.methods.pooled_naive.accuracy < R.tasks.event2.methods.logreg.accuracy);
});

test("browser model file is small enough to load on a phone", () => {
  const size = fs.statSync(new URL("../docs/data/sir/model.json", import.meta.url)).size;
  assert.ok(size < 4e6, `${(size / 1e6).toFixed(1)} MB`);
});
