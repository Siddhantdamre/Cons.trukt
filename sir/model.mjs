// Text classifiers for injury narratives, in plain JavaScript so the trained model also runs in a browser.
// - tokens(): lowercase words, numbers bucketed, plus bigrams
// - Vocab: features seen in >= minDf training narratives
// - NaiveBayes: multinomial, Laplace smoothing
// - Softmax: multinomial logistic regression trained by SGD with weight decay
//   (BLS's production SOII autocoder began as regularised multinomial logistic regression)

import { tokens, softmax, argmax, predictExported } from "../docs/oiics.mjs";
export { tokens, softmax, argmax, predictExported };
const softmaxInPlace = (z) => { const p = softmax(z); for (let i = 0; i < z.length; i++) z[i] = p[i]; return z; };

export class Vocab {
  constructor(docs, { minDf = 2, max = 60000 } = {}) {
    const df = new Map();
    for (const d of docs) for (const t of d) df.set(t, (df.get(t) || 0) + 1);
    const keep = [...df].filter(([, n]) => n >= minDf).sort((a, b) => b[1] - a[1]).slice(0, max);
    this.terms = keep.map(([t]) => t);
    this.index = new Map(this.terms.map((t, i) => [t, i]));
    this.idf = Float32Array.from(keep, ([, n]) => Math.log((docs.length + 1) / (n + 1)) + 1);
  }
  // sparse tf-idf, L2-normalised
  vec(toks) {
    const idx = [], val = [];
    for (const t of toks) { const i = this.index.get(t); if (i != null) { idx.push(i); val.push(this.idf[i]); } }
    const n = Math.hypot(...val) || 1;
    return { idx, val: val.map((v) => v / n) };
  }
}

export class NaiveBayes {
  fit(X, y, labels, V) {
    this.labels = labels; const K = labels.length;
    this.prior = new Float64Array(K); this.counts = Array.from({ length: K }, () => new Float64Array(V)); this.tot = new Float64Array(K);
    X.forEach((x, n) => { const k = y[n]; this.prior[k]++; for (const i of x.idx) { this.counts[k][i]++; this.tot[k]++; } });
    this.V = V; this.N = X.length; return this;
  }
  proba(x) {
    const K = this.labels.length, s = new Float64Array(K);
    for (let k = 0; k < K; k++) {
      s[k] = Math.log((this.prior[k] + 1) / (this.N + K));
      for (const i of x.idx) s[k] += Math.log((this.counts[k][i] + 0.1) / (this.tot[k] + 0.1 * this.V));
    }
    return softmax(s);
  }
}

export class Softmax {
  constructor({ epochs = 10, lr = 0.6, decay = 1e-5, seed = 1 } = {}) { Object.assign(this, { epochs, lr, decay, seed }); }
  fit(X, y, labels, V, { weights = null } = {}) {
    const K = labels.length; this.labels = labels; this.V = V;
    const W = (this.W = new Float32Array(K * V)), b = (this.b = new Float32Array(K));
    let s = this.seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    const order = X.map((_, i) => i), p = new Float64Array(K);
    let scale = 1; // lazy weight decay: true weights = W * scale
    for (let ep = 0; ep < this.epochs; ep++) {
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      const lr = this.lr / (1 + ep);
      for (const n of order) {
        const x = X[n], w = weights ? weights[n] : 1;
        for (let k = 0; k < K; k++) { let z = b[k]; const o = k * V; for (let j = 0; j < x.idx.length; j++) z += W[o + x.idx[j]] * x.val[j] * scale; p[k] = z; }
        softmaxInPlace(p);
        scale *= 1 - lr * this.decay;
        if (scale < 1e-3) { for (let i = 0; i < W.length; i++) W[i] *= scale; scale = 1; }
        for (let k = 0; k < K; k++) {
          const g = (p[k] - (k === y[n] ? 1 : 0)) * lr * w;
          if (Math.abs(g) < 1e-7) continue;
          b[k] -= g; const o = k * V;
          for (let j = 0; j < x.idx.length; j++) W[o + x.idx[j]] -= (g * x.val[j]) / scale;
        }
      }
    }
    for (let i = 0; i < W.length; i++) W[i] *= scale;
    return this;
  }
  proba(x) {
    const K = this.labels.length, V = this.V, z = new Float64Array(K);
    for (let k = 0; k < K; k++) { let s = this.b[k]; const o = k * V; for (let j = 0; j < x.idx.length; j++) s += this.W[o + x.idx[j]] * x.val[j]; z[k] = s; }
    return softmax(z);
  }
  // keep only weights that matter, for a small browser model
  export(vocab, { keep = 0.02 } = {}) {
    const K = this.labels.length, V = this.V, w = {};
    for (let i = 0; i < V; i++) {
      const row = [];
      for (let k = 0; k < K; k++) { const v = this.W[k * V + i]; if (Math.abs(v) >= keep) row.push(k, Math.round(v * 1000) / 1000); }
      if (row.length) w[vocab.terms[i]] = row;
    }
    return { labels: this.labels, bias: Array.from(this.b, (v) => Math.round(v * 1000) / 1000), idf: Object.fromEntries(Object.keys(w).map((t) => [t, Math.round(vocab.idf[vocab.index.get(t)] * 1000) / 1000])), w };
  }
}

