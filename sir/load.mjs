// Load OSHA Severe Injury Reports (SIR) and tag each row with its OIICS version.
//
// OSHA switched the injury codes from OIICS 2.01 to 3.x for events from 2024 on. The two versions reuse
// codes with different meanings (event 6213 is "struck by swinging part of powered vehicle"
// in 2.01 and "non-venomous animal bites" in 3.x), so a code is meaningless without its version.
// Each field gets its own version: a (code, title) pair seen only in 2024+ rows is 3.x, one seen
// only in 2015-2022 rows is 2.01; a pair seen in both means the same thing in both, and the event
// date decides. (A leading space on titles marks most 3.x rows, but some 2.01 titles have one too.)
import fs from "node:fs";
import { parseCsv } from "./csv.mjs";

export const FIELDS = {
  event: ["Event", "EventTitle"],
  nature: ["Nature", "NatureTitle"],
  part: ["Part of Body", "Part of Body Title"],
  source: ["Source", "SourceTitle"],
};
export const norm = (s) => String(s || "").trim().replace(/\s+/g, " ");

export function isoDate(mdy) {
  const [m, d, y] = String(mdy).split("/").map(Number);
  if (!y) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function toRecord(r) {
  const rec = {
    id: r.ID,
    date: isoDate(r.EventDate),
    employer: norm(r.Employer),
    city: norm(r.City),
    state: norm(r.State),
    naics: norm(r["Primary NAICS"]),
    hospitalized: Number(r.Hospitalized) || 0,
    amputation: Number(r.Amputation) || 0,
    eye: Number(r["Loss of Eye"]) || 0,
    inspection: norm(r.Inspection) || null,
    text: norm(r["Final Narrative"]),
    federal: r.FederalState === "1",
  };
  for (const [k, [code, title]] of Object.entries(FIELDS)) {
    rec[k] = norm(r[code]) || null;
    rec[k + "_title"] = norm(r[title]) || null;
  }
  return rec;
}

export function loadSir(file) {
  const rows = parseCsv(fs.readFileSync(file, "latin1")).map(toRecord).filter((r) => r.date && r.text);
  const pair = (r, k) => r[k] + "|" + String(r[k + "_title"]).toLowerCase();
  for (const k of Object.keys(FIELDS)) {
    const p2 = new Set(), p3 = new Set();
    for (const r of rows) { if (!r[k]) continue; if (r.date < "2023-01-01") p2.add(pair(r, k)); else if (r.date >= "2024-01-01") p3.add(pair(r, k)); }
    for (const r of rows) {
      if (!r[k]) continue;
      const q = pair(r, k), in2 = p2.has(q), in3 = p3.has(q);
      r["v_" + k] = in3 && !in2 ? "3" : in2 && !in3 ? "2" : r.date >= "2024-01-01" ? "3" : "2";
    }
  }
  for (const r of rows) r.oiics = r.v_event || null;
  return rows;
}
