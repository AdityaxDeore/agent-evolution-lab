/* Run: node apps/web/test/core.test.js  (cross-checks JS helpers against Python-exported truth) */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const C = require("../core.js");

global.window = {};
new Function("window", fs.readFileSync(path.join(__dirname, "../data/runs.js"), "utf8"))(global.window);
const D = global.window.EVOLAB_DATA;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

ok(D.runs.length >= 3, "multiple seeds");
for (const run of D.runs) {
  const by = C.index(run);
  const last = run.gens[run.gens.length - 1];
  // best chain from JS equals the chain Python exported
  ok(JSON.stringify(C.chainTo(by, run.best).map(n => n.id)) === JSON.stringify(run.chain), `chain seed ${run.seed}`);
  // attribution by kind equals Python's
  const att = C.attributionOf(C.chainTo(by, run.best));
  for (const [k, v] of Object.entries(run.attribution_by_kind)) ok(Math.abs(att[k] - v) < 1e-4, `attr ${k} seed ${run.seed}`);
  // deltas telescope: leaf fitness - root fitness == sum of all deltas on the path
  const chain = C.chainTo(by, run.best);
  const total = C.stepsOf(chain).reduce((a, s) => a + s.delta, 0);
  ok(Math.abs(chain[chain.length - 1].fitness - chain[0].fitness - total) < 1e-4, `telescoping seed ${run.seed}`);
  // each generation: leader is in population and is the fittest; best matches
  for (const g of run.gens) {
    const pop = g.pop.map(i => by.get(i));
    ok(pop.every(n => n.gen <= g.gen), "pop only has born nodes");
    const top = Math.max(...pop.map(n => n.fitness));
    ok(Math.abs(by.get(g.leader).fitness - top) < 1e-9 && Math.abs(g.best - top) < 1e-5, "leader is best");
    ok(run.holdout[String(g.leader)], "holdout for every leader");
  }
  // cost counter is monotone
  for (let i = 1; i < run.gens.length; i++) ok(run.gens[i].cost >= run.gens[i - 1].cost, "cost monotone");
  // layout places every node once, no cell collisions
  const L = C.layout(run);
  const cells = new Set([...L.pos.values()].map(p => p.col + "," + p.row));
  ok(L.pos.size === run.nodes.length && cells.size === run.nodes.length, "layout unique cells");
}
ok(C.signed(0.0000001) === "\u00b10.000" && C.signed(-0.04172) === "\u22120.042" && C.signed(0.1) === "+0.100", "signed");
ok(C.describeOp("budget:600->500").arg === "600 \u2192 500" && C.describeOp("add_tool:calc").kind === "add tool", "describeOp");
// ablation + multi-seed data shape the panels rely on
const M = D.multiseed;
ok(M.n >= D.runs.length && M.per_seed.length === M.n && M.generalized <= M.n, "multiseed counts");
ok(M.held_gain.ci_lo <= M.held_gain.mean && M.held_gain.mean <= M.held_gain.ci_hi, "interval brackets the mean");
ok(Math.abs(M.held_gain.mean - M.per_seed.reduce((a, p) => a + p.held_gain, 0) / M.n) < 1e-5, "multiseed mean matches per-seed");
ok(D.runs.every((r, i) => M.per_seed[i].seed === r.seed && Math.abs(M.per_seed[i].held_gain - D.summary[i].held_gain) < 1e-9), "per-seed matches summary");
for (const r of D.runs) {
  const a = r.ablation;
  ok(a.node === r.best && a.steps.length > 0, "ablation is for the winner");
  ok(a.steps.every(s => ["reverted", "partial", "superseded", "inert"].includes(s.status)), "known statuses");
  const k = Object.values(a.by_kind).reduce((x, v) => x + v.n, 0);
  ok(k === a.steps.length, "by_kind covers every step");
  const rows = C.kindRows(a.by_kind, "loss_held");
  ok(rows.every((x, i) => !i || rows[i - 1].loss_held >= x.loss_held), "kindRows sorted");
}
ok(C.pct(5, 0, 10) === 50 && C.pct(1, 1, 1) === 50 && C.pct(10, 0, 10) === 100, "pct");
console.log(`core.test.js: ${checks} checks passed`);
