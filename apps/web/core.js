/* Pure helpers: no DOM. Used by app.js in the browser and by test/core.test.js in Node. */
(function (root) {
  "use strict";

  function index(run) {
    const byId = new Map();
    for (const n of run.nodes) byId.set(n.id, n);
    return byId;
  }

  /** Ancestry root -> node, following the fitter parent (matches evolab.evolve.primary_chain). */
  function chainTo(byId, id) {
    const out = [];
    let n = byId.get(id);
    while (n) {
      out.push(n);
      n = n.primary == null ? null : byId.get(n.primary);
    }
    return out.reverse();
  }

  function kindOf(op) { return op.split(":")[0]; }

  /** Sum of step deltas by change kind along a chain (matches evolab.evolve.attribution). */
  function attributionOf(chain) {
    const out = {};
    for (const n of chain) for (const s of n.steps) out[kindOf(s.op)] = (out[kindOf(s.op)] || 0) + s.delta;
    return out;
  }

  /** Every step on a chain, oldest first. */
  function stepsOf(chain) {
    const rows = [];
    for (const n of chain) for (const s of n.steps) rows.push({ node: n.id, gen: n.gen, op: s.op, delta: s.delta });
    return rows;
  }

  function nodeDelta(n) { return n.steps.reduce((a, s) => a + s.delta, 0); }

  /** Column/row grid: a node sits in its birth generation, rows ranked by fitness (fittest on top). */
  function layout(run) {
    const cols = new Map();
    for (const n of run.nodes) {
      if (!cols.has(n.gen)) cols.set(n.gen, []);
      cols.get(n.gen).push(n);
    }
    const pos = new Map();
    let rows = 0;
    for (const [gen, list] of cols) {
      list.sort((a, b) => b.fitness - a.fitness || a.id - b.id);
      list.forEach((n, row) => pos.set(n.id, { col: gen, row }));
      rows = Math.max(rows, list.length);
    }
    return { pos, rows, cols };
  }

  /** Pretty label for a change op, e.g. "add_tool:calc" -> {kind:"add tool", arg:"calc"}. */
  function describeOp(op) {
    const i = op.indexOf(":");
    const kind = (i < 0 ? op : op.slice(0, i)).replace(/_/g, " ");
    const arg = i < 0 ? "" : op.slice(i + 1).replace("->", " \u2192 ");
    return { kind, arg };
  }

  function signed(x, d) {
    d = d == null ? 3 : d;
    const v = Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x;
    return (v > 0 ? "+" : v < 0 ? "\u2212" : "\u00b1") + Math.abs(v).toFixed(d);
  }

  const STATUS = { reverted: "reverted", partial: "partly reverted", superseded: "overwritten later", inert: "no effect" };
  function statusLabel(st) { return STATUS[st] || st; }

  /** by_kind maps from ablation (per run or multi-seed) as rows, biggest held-out loss first. `key` is the held-out field. */
  function kindRows(byKind, key) {
    return Object.entries(byKind).map(([kind, v]) => Object.assign({ kind }, v))
      .sort((a, b) => b[key] - a[key] || a.kind.localeCompare(b.kind));
  }

  /** Position of v inside [lo, hi] as 0..100 (for range strips). */
  function pct(v, lo, hi) { return hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50; }

  const api = { statusLabel, kindRows, pct, index, chainTo, kindOf, attributionOf, stepsOf, nodeDelta, layout, describeOp, signed };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EvoCore = api;
})(typeof window !== "undefined" ? window : globalThis);
