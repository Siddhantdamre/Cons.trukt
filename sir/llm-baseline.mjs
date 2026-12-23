// Baseline: a local 7B LLM (Ollama, qwen2.5:7b) assigns the 2-digit OIICS-3 event group zero-shot.
// Same 200 test narratives for the LLM and the logistic-regression model, drawn with a fixed seed.
import fs from "node:fs";
import { loadSir } from "./load.mjs";
import { predictExported } from "./model.mjs";
import { unpack } from "../docs/oiics.mjs";

const N = Number(process.argv[2] || 200), MODEL = process.argv[3] || "qwen2.5:7b";
const all = loadSir("data/sir/January2015toJanuary2026.csv");
const v3 = all.filter((r) => r.oiics === "3" && r.event);
const test = v3.filter((r) => r.date >= "2025-07-01");
const train = v3.filter((r) => r.date < "2025-04-01");

// group names from the training codes: the "unspecified" (xx0) title if present, else the commonest title
const groups = {};
for (const r of train) { const g = r.event.slice(0, 2); (groups[g] ??= {})[r.event_title] = ((groups[g] ??= {})[r.event_title] || 0) + 1; }
const name = {};
for (const [g, t] of Object.entries(groups)) {
  const u = v3.find((r) => r.event === g + "0")?.event_title;
  const top = Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  name[g] = (u ? u.replace(/\s*unspecified$/i, "") : top[0]) + ` (e.g. ${top.join("; ")})`;
}
const menu = Object.entries(name).sort().map(([g, n]) => `${g}: ${n}`).join("\n");

let s = 7; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = [...test].sort(() => rnd() - 0.5).slice(0, N);
const model = unpack(JSON.parse(fs.readFileSync("docs/data/sir/model.json", "utf8"))).event2;

async function ask(text) {
  const prompt = `You code workplace injury reports with the BLS OIICS 3 "event or exposure" classification.\nChoose the ONE 2-digit event group that fits best. Answer with the two digits only.\n\nGroups:\n${menu}\n\nReport: ${text}\n\nAnswer:`;
  const r = await fetch("http://127.0.0.1:11434/api/generate", { method: "POST", body: JSON.stringify({ model: MODEL, prompt, stream: false, options: { temperature: 0, num_predict: 4 } }) });
  const j = await r.json();
  return (/\d\d/.exec(j.response) || [""])[0];
}

let llm = 0, lr = 0, both = 0; const rows = [];
const t0 = Date.now();
for (const [i, r] of pick.entries()) {
  const g = r.event.slice(0, 2), a = await ask(r.text), b = predictExported(model, r.text, ["naics_" + r.naics.slice(0, 2)])[0].label;
  llm += a === g; lr += b === g; both += a === g && b === g;
  rows.push({ id: r.id, gold: g, llm: a, logreg: b });
  if ((i + 1) % 10 === 0) fs.writeFileSync("docs/data/sir/llm-baseline.partial.json", JSON.stringify({ done: i + 1, llm, logreg: lr, rows }));
  if ((i + 1) % 10 === 0) console.log(`${i + 1}/${N}  llm ${(llm / (i + 1)).toFixed(3)}  logreg ${(lr / (i + 1)).toFixed(3)}  ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(1)} s/report`);
}
const res = { model: MODEL, n: N, groups: Object.keys(name).length, llm_accuracy: +(llm / N).toFixed(3), logreg_accuracy: +(lr / N).toFixed(3), both_right: both, seconds_per_report_llm: +((Date.now() - t0) / 1000 / N).toFixed(2), note: "logreg here is the deployed model (trained on data up to 2025-06-30); test rows are from 2025-07-01 on" };
console.log(res);
fs.writeFileSync("docs/data/sir/llm-baseline.json", JSON.stringify({ ...res, rows }, null, 1));
