// Shared by the trainer (sir/) and the browser page: tokenizer and predictor for exported models.

const STOP = new Set("the a an of to and was were is in on at by with for from his her their he she it that this as be been had has into while when which who".split(" "));

export function tokens(text) {
  const words = String(text).toLowerCase()
    // fall heights become words (digits would be erased below): under 6 ft, 6-10, 11-15, 16-20, 21-30, over 30
    .replace(/(\d+(?:\.\d+)?)[- ]?(?:feet|foot|ft)\b/g, (m, n) => ` ${n < 6 ? "ftxs" : n <= 10 ? "fts" : n <= 15 ? "ftm" : n <= 20 ? "ftl" : n <= 30 ? "ftxl" : "ftxxl"} `)
    .replace(/\d+/g, " num ")
    .split(/[^a-z_]+/).filter((w) => w.length > 1 && !STOP.has(w));
  const out = new Set(words);
  for (let i = 1; i < words.length; i++) out.add(words[i - 1] + " " + words[i]);
  return [...out];
}

// browser-side predictor for an exported model
export function predictExported(m, text, extra = []) {
  const toks = [...tokens(text), ...extra].filter((t) => m.w[t]);
  const n = Math.hypot(...toks.map((t) => m.idf[t])) || 1;
  const z = Float64Array.from(m.bias);
  for (const t of toks) { const r = m.w[t], v = m.idf[t] / n; for (let j = 0; j < r.length; j += 2) z[r[j]] += r[j + 1] * v; }
  const p = softmax(z);
  return [...p].map((q, k) => ({ label: m.labels[k], p: q })).sort((a, b) => b.p - a.p);
}

function softmaxInPlace(z) { let m = -Infinity; for (const v of z) if (v > m) m = v; let s = 0; for (let i = 0; i < z.length; i++) { z[i] = Math.exp(z[i] - m); s += z[i]; } for (let i = 0; i < z.length; i++) z[i] /= s; return z; }
export function softmax(z) { return softmaxInPlace(Float64Array.from(z)); }
export const argmax = (p) => { let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i; return k; };

// model.json stores one shared vocabulary; tasks keep weights by term index. Rebuild per-task lookups.
export function unpack(file) {
  const out = { titles: file.titles, groups: file.groups };
  for (const [task, m] of Object.entries(file.tasks)) {
    const w = {}, idf = {};
    for (const [i, row] of Object.entries(m.w)) { const t = file.terms[i]; w[t] = row; idf[t] = file.idf[i]; }
    out[task] = { ...m, w, idf };
  }
  return out;
}
