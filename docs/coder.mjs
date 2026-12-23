import { tokens, predictExported, unpack } from "./oiics.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pct = (x) => (x == null ? "–" : Math.round(x * 100) + "%");

const EXAMPLES = {
  "Trench": "Employee was laying 8-inch water pipe in a 9-foot-deep trench when the east wall caved in, burying him to the chest. Coworkers dug him out. He was hospitalized with fractured ribs and a crushed pelvis.",
  "Roof fall": "An employee was installing shingles on a residential roof and slipped, falling approximately 14 feet to the concrete driveway. He was admitted to the hospital with a fractured wrist and back injuries.",
  "Saw": "While cutting a 2x10 on a table saw, the board kicked back and the employee's left hand contacted the blade, amputating the tip of his index finger.",
  "Heat": "A laborer working on asphalt paving in the afternoon became dizzy and collapsed. He was taken to the emergency room and admitted overnight for heat exhaustion.",
};

const llm = await fetch("./data/sir/llm-baseline.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
const [model, cons, evalR, prec] = await Promise.all([
  fetch("./data/sir/model.json").then((r) => r.json()).then(unpack),
  fetch("./data/sir/construction.json").then((r) => r.json()),
  fetch("./data/sir/autocode.json").then((r) => r.json()),
  fetch("./data/sir/precedents.json").then((r) => r.json()),
]);
const T = model.titles;
const FIELDS = [
  ["Event", "event", "event"], ["Nature", "nature2", "nature"], ["Body part", "part2", "part"], ["Source", "source2", "source"],
];
const groupTitle = (field, g) => model.groups?.[field]?.[g] || "";

function renderCodes() {
  const text = $("text").value.trim();
  if (text.length < 15) { $("codes").innerHTML = `<p class="muted">Type or paste at least a sentence.</p>`; return; }
  const extra = ["naics_" + $("naics").value];
  $("codes").innerHTML = FIELDS.map(([label, task, field]) => {
    const m = model[task], p = predictExported(m, text, extra), top = p[0];
    const sure = top.p >= m.threshold_95;
    const title = task === "event" ? T.event[top.label] : groupTitle(field, top.label);
    const alts = p.slice(1, 3).map((a) => `${a.label} ${esc(task === "event" ? T.event[a.label] : groupTitle(field, a.label))} (${pct(a.p)})`).join(" · ");
    const g2 = task === "event" ? model.event2 && predictExported(model.event2, text, extra)[0] : null;
    return `<div class="code"><div class="k">${label}${task === "event" ? "" : " group"}</div><div class="v"><b>${esc(top.label)}</b> ${esc(title)}
      <span class="tag ${sure ? "auto" : "review"}">${sure ? "auto" : "review"}</span>
      <div class="bar ${sure ? "" : "review"}"><i style="width:${Math.round(top.p * 100)}%"></i></div>
      <div class="alts">confidence ${pct(top.p)} · also ${alts}</div>
      ${g2 ? `<div class="alts">event group ${esc(g2.label)} ${esc(groupTitle("event", g2.label))}: ${pct(g2.p)} ${g2.p >= model.event2.threshold_95 ? '<span class="tag auto">auto</span>' : '<span class="tag review">review</span>'}</div>` : ""}</div></div>`;
  }).join("");
}

// 1904.39 reporting
const RULES = [
  ["fatality", "Fatality", 8, /\b(died|dead|deceased|fatal|killed|pronounced)\b/i],
  ["hosp", "In-patient hospitalization", 24, /\b(admitted|hospitali[sz]ed|in-?patient|overnight|kept at the hospital|surgery)\b/i],
  ["amp", "Amputation (includes fingertip loss)", 24, /\bamputat|\bsevered\b|\btip of (his|her|the) .*finger/i],
  ["eye", "Loss of an eye", 24, /\b(loss of (an |the |his |her )?eye|enucleat|lost (his|her) eye)/i],
];
const ticked = {};
function renderReport() {
  const text = $("text").value;
  const when = $("when").value ? new Date($("when").value) : null;
  $("report").innerHTML = RULES.map(([k, label, h, re]) => {
    const auto = re.test(text), on = ticked[k] ?? auto;
    const due = when ? new Date(when.getTime() + h * 3600e3) : null;
    const left = due ? (due - Date.now()) / 3600e3 : null;
    return `<div class="deadline ${on ? "on" : ""}"><label><input type="checkbox" data-k="${k}" ${on ? "checked" : ""}> ${label}${auto ? ' <span class="muted">(found in text)</span>' : ""}</label>
      ${on ? `<div class="muted">Report to OSHA within ${h} hours${due ? `: by ${due.toLocaleString()} ${left < 0 ? '<span class="tag late">deadline passed</span>' : `(${left.toFixed(1)} h left)`}` : ""}. Call 1-800-321-6742 or report at osha.gov/report.</div>` : ""}</div>`;
  }).join("");
  $("report").querySelectorAll("input").forEach((i) => (i.onchange = () => { ticked[i.dataset.k] = i.checked; renderReport(); }));
}

// precedent search: tf-idf cosine over recent construction reports
const docs = prec.map((p) => new Set(tokens(p[7])));
const df = new Map(); for (const d of docs) for (const t of d) df.set(t, (df.get(t) || 0) + 1);
const idf = (t) => Math.log((docs.length + 1) / ((df.get(t) || 0) + 1));
const norms = docs.map((d) => Math.hypot(...[...d].map(idf)) || 1);
function renderPrec() {
  const q = new Set(tokens($("text").value)); if (q.size < 3) { $("prec").innerHTML = ""; return; }
  const qn = Math.hypot(...[...q].map(idf)) || 1;
  const s = docs.map((d, i) => { let x = 0; for (const t of q) if (d.has(t)) x += idf(t) ** 2; return [x / (qn * norms[i]), i]; }).sort((a, b) => b[0] - a[0]).slice(0, 5);
  $("prec").innerHTML = s.map(([sc, i]) => { const p = prec[i]; return `<div class="prec"><small>${p[1]} · ${esc(p[2])} · event ${p[3]} ${esc(T.event[p[3]] || "")} · similarity ${sc.toFixed(2)}</small><br>${esc(p[7])}</div>`; }).join("");
}

let timer;
function update() { clearTimeout(timer); timer = setTimeout(() => { renderCodes(); renderReport(); renderPrec(); }, 150); }
$("text").addEventListener("input", update);
$("naics").addEventListener("change", update);
$("when").addEventListener("input", renderReport);
$("examples").innerHTML = Object.keys(EXAMPLES).map((k) => `<button class="btn" data-k="${k}">${k}</button>`).join(" ");
$("examples").querySelectorAll("button").forEach((b) => (b.onclick = () => { $("text").value = EXAMPLES[b.dataset.k]; for (const k in ticked) delete ticked[k]; update(); }));
$("text").value = EXAMPLES.Trench;
update();

// evaluation table
const d = evalR.data;
$("eval-sub").textContent = `Trained on ${d.train.toLocaleString()} OIICS 3 reports with events before ${d.split.val_from}; thresholds set on ${d.val.toLocaleString()} reports from the next three months; scored on ${d.test.toLocaleString()} later reports (${d.split.test_from} to ${d.split.test_to}). These months were also used while fixing a tokenizer bug and adding the cave-in mapping, so they are not a pristine hold-out; each monthly retrain is scored on newer reports. The deployed model adds 97 older cave-in reports mapped to their 3.x codes.`;
const NAMES = { event: "Event, full code", event2: "Event group (2 digits)", nature2: "Nature group", part2: "Body part group", source2: "Source group" };
$("eval").innerHTML = `<tr><th>Code</th><th class="n">Classes</th><th class="n">Most common class</th><th class="n">Naive Bayes</th><th class="n">This model</th><th class="n">Coded automatically at the 95% threshold</th><th class="n">Accuracy of those</th></tr>` +
  Object.entries(evalR.tasks).map(([k, t]) => { const m = t.methods, d = t.deployed; return `<tr><td>${NAMES[k]}</td><td class="n">${t.classes}</td><td class="n">${pct(m.majority.accuracy)}</td><td class="n">${pct(m.naive_bayes.accuracy)}</td><td class="n"><b>${pct(d.accuracy_on_test)}</b></td><td class="n">${pct(d.auto_at_95.coverage)}</td><td class="n">${pct(d.auto_at_95.accuracy)}</td></tr>`; }).join("");
if (llm) $("eval").insertAdjacentHTML("afterend", `<p class="muted">A local 7B language model (${esc(llm.model)}, zero-shot) chose the right event group for ${pct(llm.llm_accuracy)} of ${llm.n} of these reports; this model got ${pct(llm.logreg_accuracy)} of the same ${llm.n}, in milliseconds instead of about ${Math.round(llm.seconds_per_report_llm)} seconds each.</p>`);
const o = cons.oiics;
$("versions").innerHTML = `<p class="muted">OSHA moved these reports from OIICS 2.01 to 3.x for events from 2024. ${o.event_codes_in_both} event codes appear in both versions; ${o.reused_with_new_meaning} of them mean something different in each, and ${o.rows_with_reused_codes.toLocaleString()} reports carry one of those codes. Counting a code across 2015 to 2025 without its version mixes unrelated injuries. Examples:</p>
  <table><tr><th>Code</th><th>OIICS 2.01</th><th>OIICS 3.x</th></tr>${o.examples.slice(0, 6).map((e) => `<tr><td>${e.code}</td><td>${esc(e.v2)}</td><td>${esc(e.v3)}</td></tr>`).join("")}</table>
  <p class="muted">Adding the 88,000 older reports to training did not help: taken with their old codes they cut event-group accuracy to ${pct(evalR.tasks.event2.methods.pooled_naive?.accuracy)}; mapped by identical title, ${pct(evalR.tasks.event2.methods.pooled_title_crosswalk?.accuracy)}; mapped by a crosswalk learned from the model, ${pct(evalR.tasks.event2.methods.pooled_learned_crosswalk?.accuracy)} (OIICS 3 only: ${pct(evalR.tasks.event2.methods.logreg.accuracy)}).</p>`;

// cave-ins
const yrs = Object.entries(cons.by_year);
$("cave-sub").textContent = `Reports coded as a trench or excavation cave-in (2.01 code "Excavation or trenching cave-in", 3.x code "Collapse, engulfment open trench or excavation"), 2015 to 2025. These are severe injuries reported to federal OSHA, not deaths.`;
$("cave-kpis").innerHTML = [
  [cons.cave_ins.length, "cave-in reports, 2015 to 2025"],
  [cons.by_year["2025"].cave_ins, `in 2025, up from ${cons.by_year["2024"].cave_ins} in 2024`],
  [pct(cons.inspection_rate.cave_ins), `of cave-in reports led to an OSHA inspection, against ${pct(cons.inspection_rate.construction)} for construction reports overall`],
  [Math.max(...yrs.map(([, v]) => v.cave_ins)), "most in one year (" + yrs.sort((a, b) => b[1].cave_ins - a[1].cave_ins)[0][0] + ")"],
].map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${s}</span></div>`).join("");
$("caves").innerHTML = `<tr><th>Date</th><th>Where</th><th>Employer</th><th>What happened</th></tr>` + cons.cave_ins.map((c) => `<tr><td>${c.date}</td><td>${esc(c.city)}, ${esc(c.state)}</td><td>${esc(c.employer)}${c.inspection ? `<br><span class="muted">inspection ${esc(c.inspection)}</span>` : ""}</td><td>${esc(c.text)}</td></tr>`).join("");
