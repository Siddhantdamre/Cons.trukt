// Construction findings from OSHA Severe Injury Reports, version-aware.
// Writes docs/data/sir/construction.json (summary) and docs/data/sir/precedents.json (recent narratives for search).
import fs from "node:fs";
import { loadSir, norm } from "./load.mjs";

const all = loadSir(process.argv[2] || "data/sir/January2015toJanuary2026.csv");
const con = all.filter((r) => r.naics.startsWith("23"));
const year = (r) => +r.date.slice(0, 4);
const full = (r) => year(r) >= 2015 && year(r) <= 2025;

// trench and excavation cave-ins: one event code in each version
const CAVE = { "2": /^excavation or trenching cave-in$/i, "3": /^collapse, engulfment open trench or excavation$/i };
const isCave = (r) => CAVE[r.oiics]?.test(r.event_title || "");
const caves = all.filter(isCave);

// codes reused with a different meaning across versions
const t2 = new Map(), t3 = new Map();
for (const r of all) if (r.event) (r.oiics === "3" ? t3 : t2).set(r.event, r.event_title);
const reused = [...t3].filter(([c, t]) => t2.has(c) && t2.get(c).toLowerCase() !== t.toLowerCase());
const shared = [...t3].filter(([c]) => t2.has(c)).length;
const reusedRows = all.filter((r) => r.event && reused.some(([c]) => c === r.event)).length;

const byYear = {};
for (const r of all.filter(full)) {
  const y = year(r), o = (byYear[y] ??= { reports: 0, construction: 0, inspected: 0, construction_inspected: 0, amputations: 0, cave_ins: 0 });
  o.reports++; if (r.inspection) o.inspected++; if (r.amputation) o.amputations++;
  if (r.naics.startsWith("23")) { o.construction++; if (r.inspection) o.construction_inspected++; }
  if (isCave(r)) o.cave_ins++;
}

// OIICS-3 event groups in construction (2024-2025 only, one version)
const c3 = con.filter((r) => r.oiics === "3" && r.event && year(r) >= 2024 && year(r) <= 2025);
const g = {};
for (const r of c3) { const k = r.event.slice(0, 2); (g[k] ??= { n: 0, titles: {} }).n++; g[k].titles[r.event_title] = (g[k].titles[r.event_title] || 0) + 1; }
const groups = Object.entries(g).map(([k, v]) => ({ group: k, reports: v.n, top: Object.entries(v.titles).sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => b.reports - a.reports);

// inspection rate for cave-ins vs all construction reports
const rate = (rows) => +(rows.filter((r) => r.inspection).length / Math.max(1, rows.length)).toFixed(3);

const out = {
  source: "OSHA Severe Injury Reports, federal OSHA jurisdiction, January 2015 to " + all.map((r) => r.date).sort().at(-1),
  reports: all.length, construction: con.length,
  oiics: { v2_rows: all.filter((r) => r.oiics === "2").length, v3_rows: all.filter((r) => r.oiics === "3").length,
    event_codes_in_both: shared, reused_with_new_meaning: reused.length, rows_with_reused_codes: reusedRows,
    examples: reused.slice(0, 8).map(([c, t]) => ({ code: c, v2: t2.get(c), v3: t })) },
  by_year: byYear,
  inspection_rate: { all: rate(all.filter(full)), construction: rate(con.filter(full)), cave_ins: rate(caves.filter(full)) },
  construction_event_groups_2024_2025: groups,
  cave_ins: caves.filter(full).sort((a, b) => b.date.localeCompare(a.date)).map((r) => ({ id: r.id, date: r.date, state: r.state, city: r.city, employer: r.employer, inspection: r.inspection, text: r.text })),
};
fs.mkdirSync("docs/data/sir", { recursive: true });
fs.writeFileSync("docs/data/sir/construction.json", JSON.stringify(out, null, 1));

// precedents for the coder page: recent construction reports, OIICS-3 coded
const prec = con.filter((r) => r.oiics === "3" && r.event).sort((a, b) => b.date.localeCompare(a.date))
  .map((r) => [r.id, r.date, r.state, r.event, r.nature, r.part, r.source, r.text.slice(0, 400)]);
fs.writeFileSync("docs/data/sir/precedents.json", JSON.stringify(prec));
console.log(JSON.stringify({ reports: out.reports, construction: out.construction, oiics: { ...out.oiics, examples: undefined }, inspection_rate: out.inspection_rate, cave_ins: out.cave_ins.length, groups: groups.slice(0, 6), precedents: prec.length }, null, 1));
console.log(Object.entries(byYear).map(([y, o]) => `${y}: ${o.reports} rep, ${o.construction} con, insp ${(o.inspected / o.reports).toFixed(2)}, caves ${o.cave_ins}`).join("\n"));
