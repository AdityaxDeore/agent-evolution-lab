(function () {
  "use strict";
  const C = window.EvoCore, D = window.EVOLAB_DATA;
  const NS = "http://www.w3.org/2000/svg";
  const $ = (s, r) => (r || document).querySelector(s);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fmt = (x, d) => x.toFixed(d == null ? 3 : d);
  const int = (x) => Math.round(x).toLocaleString("en-US");

  function h(tag, attrs, ...kids) {
    const svg = ["svg", "g", "path", "circle", "line", "rect", "text", "title"].includes(tag) && attrs && attrs.ns;
    const e = svg ? document.createElementNS(NS, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "ns" || v == null) continue;
      if (v === false && !k.startsWith("aria-")) continue;
      if (k.startsWith("aria-")) { e.setAttribute(k, String(v)); continue; }
      if (k === "text") e.textContent = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(kid));
    return e;
  }
  const s = (tag, attrs, ...kids) => h(tag, Object.assign({ ns: 1 }, attrs), ...kids);
  const cls = (v) => (Math.abs(v) < 5e-4 ? "zero" : v > 0 ? "pos" : "neg");

  const st = { ri: 0, gen: 0, sel: null, playing: false, timer: 0, speed: 1 };
  let run, by, G, treeCtx, shownCost = 0, costRaf = 0;

  const el = {
    play: $("#play"), back: $("#back"), fwd: $("#fwd"), gen: $("#gen"), genLabel: $("#gen-label"), ticks: $("#ticks"),
    speed: $("#speed"), seeds: $("#seeds"), cost: $("#cost"), evals: $("#evals"), costGen: $("#cost-gen"),
    chart: $("#chart"), chartTable: $("#chart-table"), hold: $("#hold"), verdict: $("#verdict"),
    tree: $("#tree"), insp: $("#insp"), follow: $("#follow"), attr: $("#attr"), seedTable: $("#seed-table"), abl: $("#abl"), ablSum: $("#abl-sum"), multi: $("#multi"),
    live: $("#live"), foot: $("#foot-note"),
    evGain: $("#ev-gain"), evCi: $("#ev-ci"), evLine: $("#ev-line"), evStrip: $("#ev-strip"), evLo: $("#ev-lo"), evHi: $("#ev-hi"), evPick: $("#ev-pick"),
    stage: $("#stage"), stack: $("#stack"), evidence: $("#evidence"),
  };

  /* ---------- state helpers ---------- */
  const leaderId = () => run.gens[st.gen].leader;
  const focusId = () => (st.sel != null && by.get(st.sel).gen <= st.gen ? st.sel : leaderId());
  const chain = () => C.chainTo(by, focusId());

  function setRun(i) {
    st.ri = i; run = D.runs[i]; by = C.index(run); G = run.generations;
    st.sel = null;
    el.gen.max = G;
    el.ticks.replaceChildren(...run.gens.map((g) => h("span", { text: g.gen })));
    el.seeds.querySelectorAll(".seed").forEach((b, j) => b.setAttribute("aria-checked", j === i));
    buildTree();
    buildChartStatic();
    st.gen = Math.min(st.gen, G);
  }
  function setGen(g, opts) {
    st.gen = Math.max(0, Math.min(G, g));
    render(opts);
  }
  function stop() {
    st.playing = false; clearInterval(st.timer);
    el.play.setAttribute("aria-pressed", "false"); el.play.lastElementChild.textContent = "Play";
  }
  function play() {
    if (st.gen >= G) setGen(0);
    st.playing = true;
    el.play.setAttribute("aria-pressed", "true"); el.play.lastElementChild.textContent = "Pause";
    clearInterval(st.timer);
    st.timer = setInterval(() => {
      if (st.gen >= G) { stop(); announce(); return; }
      setGen(st.gen + 1, { playing: true });
      if (st.gen >= G) { stop(); announce(); }
    }, 1100 / st.speed);
  }

  /* ---------- seed tabs, comparison table ---------- */
  function buildSeeds() {
    el.seeds.replaceChildren(...D.runs.map((r, i) => h("button", {
      type: "button", class: "seed", role: "radio", "aria-checked": i === st.ri, text: "seed " + r.seed,
      "aria-label": `Run with seed ${r.seed}`,
    })));
    el.seeds.addEventListener("click", (e) => {
      const b = e.target.closest(".seed"); if (!b) return;
      const i = [...el.seeds.children].indexOf(b); if (i !== st.ri) { stop(); setRun(i); render(); }
    });
    el.seeds.addEventListener("keydown", (e) => {
      const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!d) return; e.preventDefault();
      const i = (st.ri + d + D.runs.length) % D.runs.length; stop(); setRun(i); render(); el.seeds.children[i].focus();
    });
  }
  function renderSeedTable() {
    el.seedTable.replaceChildren(
      h("thead", {}, h("tr", {}, ...["Run", "Best fitness", "Held-out gain", "Train–held gap", "Cost"].map((t) => h("th", { scope: "col", text: t })))),
      h("tbody", {}, ...D.summary.map((r, i) => h("tr", { class: i === st.ri ? "on" : "" },
        h("td", {}, h("button", { type: "button", "data-run": i, "aria-current": i === st.ri ? "true" : null, text: "seed " + r.seed })),
        h("td", { text: fmt(r.best_fitness) }),
        h("td", { class: "pos", text: C.signed(r.held_gain) }),
        h("td", { class: r.overfit_gap > 0.02 ? "neg" : "zero", text: C.signed(r.overfit_gap) }),
        h("td", { text: int(r.total_cost) })))));
    el.foot.textContent = `${D.summary.every((r) => r.generalizes) ? "Every" : "Not every"} run beats the baseline on held-out tasks. Mean held-out gain ${C.signed(D.summary.reduce((a, r) => a + r.held_gain, 0) / D.summary.length)} across ${D.summary.length} seeds. The scorer is a toy model, so read these as a test of the machinery, not of real agents.`;
  }

  /* ---------- fitness chart ---------- */
  const CH = { W: 640, H: 300, l: 46, r: 18, t: 22, b: 84 };
  let chartScale;
  function buildChartStatic() {
    const cw = Math.round(el.chart.parentNode.clientWidth) || 640;
    CH.W = Math.max(320, Math.min(760, cw)); CH.H = CH.W >= 560 ? 300 : Math.max(250, Math.round(CH.W * 0.75));
    el.chart.setAttribute("viewBox", `0 0 ${CH.W} ${CH.H}`);
    const gs = run.gens, base = run.holdout[String(gs[0].leader)].baseline.train_fitness;
    const maxY = Math.ceil(Math.max(...gs.map((g) => g.best), base) * 1.08 / 0.1) * 0.1;
    const plotW = CH.W - CH.l - CH.r, plotH = CH.H - CH.t - CH.b;
    chartScale = {
      x: (g) => CH.l + (G === 0 ? 0 : (g / G) * plotW),
      y: (v) => CH.t + plotH * (1 - v / maxY), plotH, plotW, maxY, base,
    };
    const f = chartScale;
    const ticks = Array.from({ length: Math.round(maxY / 0.1) + 1 }, (_, i) => i * 0.1);
    const maxStep = Math.max(...gs.map((g, i) => g.cost - (i ? gs[i - 1].cost : 0)));
    const barW = Math.min(34, (plotW / (G + 1)) * 0.6);
    el.chart.replaceChildren(
      s("g", { class: "axis" },
        ...ticks.map((v) => [s("line", { class: "grid-l", x1: CH.l, x2: CH.W - CH.r, y1: f.y(v), y2: f.y(v) }),
          s("text", { x: CH.l - 8, y: f.y(v) + 4, "text-anchor": "end", text: fmt(v, 2) })]),
        ...gs.map((g) => s("text", { x: f.x(g.gen), y: CH.t + plotH + 16, "text-anchor": "middle", text: g.gen })),
        s("text", { x: CH.l, y: CH.H - 4, "text-anchor": "start", text: "cost per generation" })),
      ...gs.map((g, i) => {
        const inc = g.cost - (i ? gs[i - 1].cost : 0);
        const bh = Math.max(2, (inc / maxStep) * 24);
        return s("rect", { class: "cbar", "data-g": g.gen, x: f.x(g.gen) - barW / 2, y: CH.H - 22 - bh, width: barW, height: bh, rx: 2 });
      }),
      s("line", { class: "l-base", x1: CH.l, x2: CH.W - CH.r, y1: f.y(base), y2: f.y(base) }),
      s("text", { class: "t-base", x: CH.W - CH.r - 4, y: f.y(base) - 6, "text-anchor": "end", text: "hand-made baseline " + fmt(base) }),
      s("path", { class: "l-ghost", d: pathOf(gs.map((g) => [g.gen, g.best]), G) }),
      s("path", { class: "l-mean", id: "p-mean" }), s("path", { class: "l-best", id: "p-best" }),
      s("line", { class: "playhead", id: "playhead", y1: CH.t, y2: CH.t + plotH }),
      s("circle", { class: "dot-mean", id: "d-mean", r: 4.5 }), s("circle", { class: "dot-best", id: "d-best", r: 5.5 }),
      s("text", { class: "axis v-best", id: "v-best", "text-anchor": "middle" }),
    );
  }
  function pathOf(pts, upto) {
    return pts.filter((p) => p[0] <= upto).map((p, i) => (i ? "L" : "M") + chartScale.x(p[0]).toFixed(1) + " " + chartScale.y(p[1]).toFixed(1)).join("");
  }
  function renderChart() {
    const gs = run.gens, g = gs[st.gen], f = chartScale;
    $("#p-best", el.chart).setAttribute("d", pathOf(gs.map((x) => [x.gen, x.best]), st.gen));
    $("#p-mean", el.chart).setAttribute("d", pathOf(gs.map((x) => [x.gen, x.mean]), st.gen));
    const x = f.x(st.gen), ph = $("#playhead", el.chart);
    ph.setAttribute("x1", x); ph.setAttribute("x2", x);
    const db = $("#d-best", el.chart), dm = $("#d-mean", el.chart), vb = $("#v-best", el.chart);
    db.setAttribute("cx", x); db.setAttribute("cy", f.y(g.best)); dm.setAttribute("cx", x); dm.setAttribute("cy", f.y(g.mean));
    vb.setAttribute("x", Math.min(CH.W - 24, Math.max(CH.l + 14, x))); vb.setAttribute("y", f.y(g.best) - 12); vb.textContent = fmt(g.best);
    el.chart.querySelectorAll(".cbar").forEach((r) => r.classList.toggle("on", +r.dataset.g <= st.gen));
    el.chartTable.replaceChildren(
      h("thead", {}, h("tr", {}, ...["Generation", "Best", "Mean", "Cumulative cost", "Evals"].map((t) => h("th", { scope: "col", text: t })))),
      h("tbody", {}, ...gs.map((r) => h("tr", { class: r.gen === st.gen ? "on" : "" },
        h("td", { text: r.gen }), h("td", { text: fmt(r.best) }), h("td", { text: fmt(r.mean) }), h("td", { text: int(r.cost) }), h("td", { text: r.evals })))));
  }
  function scrubFromPointer(e) {
    const r = el.chart.getBoundingClientRect(), vx = ((e.clientX - r.left) / r.width) * CH.W;
    const g = Math.round(((vx - CH.l) / chartScale.plotW) * G);
    if (g !== st.gen) { stop(); setGen(g); }
  }

  /* ---------- lineage tree ---------- */
  const T = { colW: 86, rowH: 31, l: 34, t: 38, b: 18, r: 40 };
  function buildTree() {
    const L = C.layout(run);
    const px = (id) => T.l + L.pos.get(id).col * T.colW, py = (id) => T.t + L.pos.get(id).row * T.rowH;
    const W = T.l + G * T.colW + T.r, H = T.t + (L.rows - 1) * T.rowH + T.b;
    const fs = run.nodes.map((n) => n.fitness), lo = Math.min(...fs), hi = Math.max(...fs);
    const tone = (v) => { const t = hi === lo ? 1 : (v - lo) / (hi - lo); return `hsl(${212 - 57 * t} ${8 + 47 * t}% ${27 + 31 * t}%)`; };
    const radius = (v) => 4.5 + 4 * (hi === lo ? 1 : (v - lo) / (hi - lo));
    el.tree.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const edges = [], labels = [], nodes = [];
    for (const n of run.nodes) {
      for (const p of new Set(n.parents)) {
        const x1 = px(p), y1 = py(p), x2 = px(n.id), y2 = py(n.id), mx = (x1 + x2) / 2;
        edges.push(s("path", { class: "edge " + (p === n.primary ? "prim" : "second"), "data-c": n.id, "data-p": p, d: `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}` }));
      }
      if (n.primary != null) {
        const d = n.fitness - by.get(n.primary).fitness, mx = (px(n.primary) + px(n.id)) / 2, my = (py(n.primary) + py(n.id)) / 2;
        labels.push(s("text", { class: "elabel " + cls(d), "data-c": n.id, x: mx, y: my - 7, "text-anchor": "middle", text: C.signed(d) }));
      }
      const hit = s("circle", { r: 14, fill: "transparent" });
      nodes.push(s("g", { class: "node", role: "option", tabindex: -1, "data-id": n.id, transform: `translate(${px(n.id)} ${py(n.id)})` },
        hit, s("circle", { class: "ring", r: radius(n.fitness) + 4 }), s("circle", { class: "dotc", r: radius(n.fitness), fill: tone(n.fitness) }),
        s("title", { text: `Team ${n.id} · generation ${n.gen} · fitness ${fmt(n.fitness)}` })));
    }
    el.tree.replaceChildren(
      ...run.gens.map((g) => s("text", { class: "col-h", "data-g": g.gen, x: T.l + g.gen * T.colW, y: 18, "text-anchor": "middle", text: "G" + g.gen })),
      s("g", {}, ...edges), s("g", {}, ...nodes), s("g", {}, ...labels));
    treeCtx = { L };
  }
  function renderTree() {
    const alive = new Set(run.gens[st.gen].pop), inchain = new Set(chain().map((n) => n.id)), fid = focusId();
    const edgeOn = new Set(); const ch = chain();
    for (let i = 1; i < ch.length; i++) edgeOn.add(ch[i].id + ">" + ch[i - 1].id);
    el.tree.querySelectorAll(".col-h").forEach((t) => t.classList.toggle("on", +t.dataset.g === st.gen));
    el.tree.querySelectorAll(".edge").forEach((p) => {
      const c = by.get(+p.dataset.c);
      p.classList.toggle("future", c.gen > st.gen);
      const onChain = p.classList.contains("prim") && edgeOn.has(p.dataset.c + ">" + p.dataset.p);
      p.classList.toggle("chain", onChain);
      p.classList.toggle("quiet", p.classList.contains("second") && !inchain.has(+p.dataset.c));
    });
    el.tree.querySelectorAll(".elabel").forEach((t) => {
      const c = +t.dataset.c, n = by.get(c);
      t.classList.toggle("future", n.gen > st.gen || !edgeOn.has(c + ">" + n.primary));
    });
    el.tree.querySelectorAll(".node").forEach((g) => {
      const id = +g.dataset.id, n = by.get(id);
      g.classList.toggle("future", n.gen > st.gen);
      g.classList.toggle("dead", !alive.has(id));
      g.classList.toggle("inchain", inchain.has(id));
      g.classList.toggle("sel", id === fid);
      g.setAttribute("aria-selected", id === fid);
      g.setAttribute("aria-label", `Team ${id}, generation ${n.gen}, fitness ${fmt(n.fitness)}${n.steps.length ? ", " + n.steps.map((x) => x.op + " " + C.signed(x.delta)).join(", ") : ", founder"}${alive.has(id) ? "" : ", retired"}`);
    });
    // roving tabindex: the selected node is the one tab stop
    el.tree.querySelectorAll(".node").forEach((g) => g.setAttribute("tabindex", +g.dataset.id === fid ? 0 : -1));
    // keep a highlighted subtree above plain edges
    const parent = el.tree.querySelector(".edge").parentNode;
    el.tree.querySelectorAll(".edge.chain").forEach((p) => parent.appendChild(p));
  }
  function selectNode(id, focus) {
    st.sel = id === leaderId() && st.sel == null ? null : id; stop(); render();
    if (focus) { const g = el.tree.querySelector(`.node[data-id="${id}"]`); g && g.focus(); }
  }
  function navTree(e, id) {
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dirs) return false;
    const { L } = treeCtx, p = L.pos.get(id); let next = null;
    const visible = (n) => n.gen <= st.gen;
    if (dirs[0]) {
      for (let c = p.col + dirs[0]; c >= 0 && c <= st.gen && !next; c += dirs[0]) {
        const list = (L.cols.get(c) || []).filter(visible);
        if (list.length) next = list.reduce((a, b) => (Math.abs(L.pos.get(b.id).row - p.row) < Math.abs(L.pos.get(a.id).row - p.row) ? b : a));
      }
    } else {
      const list = (L.cols.get(p.col) || []).filter(visible);
      next = list.find((n) => L.pos.get(n.id).row === p.row + dirs[1]);
    }
    if (next) { e.preventDefault(); selectNode(next.id, true); return true; }
    return false;
  }

  /* ---------- team inspector ---------- */
  function genomeCards(gn) {
    return [h("div", { class: "chips" }, h("span", { class: "chip", text: gn.steps + " steps" }), h("span", { class: "chip", text: gn.budget + " budget" }),
      h("span", { class: "chip", text: gn.roles.length + (gn.roles.length === 1 ? " role" : " roles") })),
      h("div", { class: "roles" }, ...gn.roles.map((r) => h("div", { class: "role" },
        h("div", { class: "role-h" }, h("b", { text: r.specialty }), h("span", { text: r.name })),
        h("div", { class: "chips" },
          ...(r.directives.length ? r.directives.map((d) => h("span", { class: "chip dir", text: d.replace(/_/g, " ") })) : [h("span", { class: "chip none", text: "no directives" })]),
          ...(r.tools.length ? r.tools.map((t) => h("span", { class: "chip tool", text: t })) : [h("span", { class: "chip none", text: "no tools" })])))))];
  }
  function stepsList(n) {
    const real = n.steps; if (!real.length) return h("p", { class: "sub", text: n.gen === 0 ? "Founder: randomly generated, no changes yet." : "Carried over unchanged." });
    const mx = Math.max(...real.map((x) => Math.abs(x.delta)), 1e-9);
    return h("ul", { class: "steps" }, ...real.map((x) => {
      const o = C.describeOp(x.op), w = (Math.abs(x.delta) / mx) * 50;
      return h("li", { class: "step" }, h("span", {}, o.kind, o.arg ? h("small", { text: "  " + o.arg }) : null),
        h("span", { class: "num " + cls(x.delta), text: C.signed(x.delta) }),
        h("div", { class: "dbar", "aria-hidden": "true" }, h("i", { class: cls(x.delta), style: `width:${w}%;left:${x.delta >= 0 ? 50 : 50 - w}%` })));
    }));
  }
  function renderInsp() {
    const n = by.get(focusId()), dl = C.nodeDelta(n), led = n.id === leaderId();
    el.follow.hidden = st.sel == null;
    el.insp.replaceChildren(
      h("div", { class: "i-head" }, h("span", { class: "name", text: `team ${n.id} · born gen ${n.gen}` }), h("span", { class: "chip" + (led ? " dir" : ""), text: led ? "current leader" : "selected" })),
      h("div", { class: "i-fit num", text: fmt(n.fitness) }),
      n.primary != null ? h("p", { class: "sub" }, "vs fitter parent ", h("b", { class: "num " + cls(dl), text: C.signed(dl) }), ` (team ${n.primary})`) : h("p", { class: "sub", text: "Founder team" }),
      ...genomeCards(n.genome), h("div", { class: "h3", text: "Changes that made this team" }), stepsList(n));
  }

  /* ---------- held-out ---------- */
  function renderHold() {
    const hd = run.holdout[String(leaderId())], b = hd.baseline, e = hd.evolved;
    const mx = Math.max(b.train_fitness, b.held_fitness, e.train_fitness, e.held_fitness, 1e-9);
    el.verdict.className = "verdict " + (hd.generalizes ? "ok" : "bad");
    el.verdict.textContent = hd.generalizes ? "✓ Generalizes" : "✕ Does not generalize";
    const row = (name, v, k) => h("div", { class: "brow" }, h("span", { text: name }), h("div", { class: "track" }, h("div", { class: "fill " + k, style: `--w:${(v / mx) * 100}` })), h("span", { class: "num", text: fmt(v) }));
    const baseGenome = D.baseline.roles[0];
    el.hold.replaceChildren(
      h("div", { class: "stat-row" },
        h("div", { class: "stat" }, h("span", { class: "label", text: "Held-out gain" }), h("span", { class: "num " + cls(hd.held_gain), text: C.signed(hd.held_gain) })),
        h("div", { class: "stat" }, h("span", { class: "label", text: "Train − held gap" }), h("span", { class: "num " + (hd.overfit_gap > 0.02 ? "neg" : "zero"), text: C.signed(hd.overfit_gap) }))),
      h("div", { class: "bars" },
        h("div", { class: "bgroup" }, h("h3", { text: `Training suite · ${D.suite.train} tasks` }), row("Baseline", b.train_fitness, "base"), row("Leader", e.train_fitness, "evo")),
        h("div", { class: "bgroup" }, h("h3", { text: `Held-out suite · ${D.suite.held} tasks, never selected on` }), row("Baseline", b.held_fitness, "base"), row("Leader", e.held_fitness, "evo"))),
      h("p", { class: "mini" }, h("b", { text: "Baseline: " }), `one ${baseGenome.specialty} role, ${baseGenome.directives.join(", ").replace(/_/g, " ")}, no tools, ${D.baseline.steps} steps, ${D.baseline.budget} budget. Fitness = score − ${D.cost_weight} × cost.`));
  }

  /* ---------- attribution ---------- */
  function renderAttr() {
    const ch = chain(), by_kind = C.attributionOf(ch), kinds = Object.entries(by_kind).sort((a, b) => b[1] - a[1]);
    const rows = C.stepsOf(ch), total = rows.reduce((a, r) => a + r.delta, 0), mx = Math.max(...kinds.map((k) => Math.abs(k[1])), 1e-9);
    const root = ch[0], leaf = ch[ch.length - 1];
    el.attr.replaceChildren(h("div", { class: "a-grid" },
      h("div", {}, h("div", { class: "h3", style: "margin-top:0", text: `Gain by kind of change · team ${leaf.id}` }),
        ...kinds.map(([k, v]) => { const w = (Math.abs(v) / mx) * 50; return h("div", { class: "a-row" }, h("span", { text: k.replace(/_/g, " ") }),
          h("div", { class: "diverge", "aria-hidden": "true" }, h("i", { class: cls(v), style: `width:${w}%;left:${v >= 0 ? 50 : 50 - w}%` })), h("span", { class: "num " + cls(v), text: C.signed(v) })); }),
        h("p", { class: "sum" }, `root ${fmt(root.fitness)} `, h("b", { text: "→" }), ` ${fmt(leaf.fitness)}  =  `, h("b", { class: cls(total), text: C.signed(total) }), " from " + rows.length + " changes")),
      h("div", {}, h("div", { class: "h3", style: "margin-top:0", text: "Every change on the path" }),
        h("div", { class: "path-list", tabindex: 0, role: "region", "aria-label": "Every change on the ancestry path" }, h("table", {},
          h("thead", {}, h("tr", {}, ...["Gen", "Team", "Change", "Δ"].map((t, i) => h("th", { scope: "col", style: i === 2 ? "text-align:left" : null, text: t })))),
          h("tbody", {}, ...(rows.length ? rows : [{ gen: "–", node: root.id, op: "founder, no changes", delta: 0 }]).map((r) => h("tr", {},
            h("td", { text: r.gen }), h("td", { text: r.node }), h("td", { style: "text-align:left", text: r.op.replace(/_/g, " ").replace("->", " → ") }), h("td", { class: cls(r.delta), text: C.signed(r.delta) }))))))))
    );
  }

  /* ---------- ablation (selected run) + multi-seed ---------- */
  const diverge = (v, mx) => { const w = (Math.abs(v) / mx) * 50; return h("div", { class: "diverge", "aria-hidden": "true" }, h("i", { class: cls(v), style: `width:${w}%;left:${v >= 0 ? 50 : 50 - w}%` })); };
  function renderAbl() {
    const a = run.ablation, kinds = C.kindRows(a.by_kind, "loss_held"), mx = Math.max(...kinds.map((k) => Math.abs(k.loss_held)), 1e-9);
    el.ablSum.textContent = `team ${a.node} · held-out ${fmt(a.final_held)}`;
    el.abl.replaceChildren(
      h("div", { class: "h3", style: "margin-top:0", text: "Held-out fitness lost when the change is reverted" }),
      ...kinds.map((k) => h("div", { class: "a-row" }, h("span", { text: k.kind.replace(/_/g, " ") + (k.n > 1 ? " ×" + k.n : "") }), diverge(k.loss_held, mx), h("span", { class: "num " + cls(k.loss_held), text: C.signed(k.loss_held) }))),
      h("div", { class: "abl-wrap", tabindex: 0, role: "region", "aria-label": "Every change, reverted on its own" }, h("table", {},
        h("thead", {}, h("tr", {}, ...["Gen", "Team", "Change", "Effect of reverting", "Train", "Held"].map((t, i) => h("th", { scope: "col", style: i === 2 || i === 3 ? "text-align:left" : null, text: t })))),
        h("tbody", {}, ...a.steps.map((r) => h("tr", {}, h("td", { text: r.gen }), h("td", { text: r.node }),
          h("td", { text: r.op.replace(/_/g, " ").replace("->", " → ") }), h("td", { class: "st-" + r.status, text: C.statusLabel(r.status) }),
          h("td", { class: cls(r.loss_train), text: C.signed(r.loss_train) }), h("td", { class: cls(r.loss_held), text: C.signed(r.loss_held) })))))),
      h("p", { class: "hint" }, `Each change is undone alone on the final team and everything else is kept. Positive = the team gets worse without it. Sequential gains sum to ${C.signed(a.sum_delta)}; ablation losses on train sum to ${C.signed(a.sum_loss_train)}. They differ because changes interact. Overwritten and no-effect changes cannot be reverted, so they show ±0.`));
  }
  function renderMulti() {
    const m = D.multiseed, g = m.held_gain, gaps = m.per_seed.map((p) => p.held_gain), lo = Math.min(...gaps), hi = Math.max(...gaps);
    const kinds = C.kindRows(m.ablation_by_kind, "mean_loss_held"), mx = Math.max(...kinds.map((k) => Math.abs(k.mean_loss_held)), 1e-9);
    const pos = (v) => C.pct(v, lo, hi) * 0.96 + 2 + "%";
    el.multi.replaceChildren(
      h("div", { class: "ms-stat" },
        h("div", {}, h("span", { class: "label", text: "Held-out gain, mean" }), h("output", { class: "num big pos", text: C.signed(g.mean) }), h("span", { class: "mini num", text: `± ${fmt(g.sem)} sem · sd ${fmt(g.std)}` })),
        h("div", {}, h("span", { class: "label", text: "Generalized" }), h("output", { class: "num big", text: `${m.generalized} / ${m.n}` }), h("span", { class: "mini", text: `${m.n} seeds, ${m.generations} generations` }))),
      h("div", { class: "strip", role: "img", "aria-label": `Held-out gain per seed, from ${fmt(lo)} to ${fmt(hi)}, mean ${fmt(g.mean)}` },
        h("span", { class: "band", style: `left:${pos(lo)};width:calc(${pos(hi)} - ${pos(lo)})` }),
        ...m.per_seed.map((p) => h("span", { class: "dot" + (p.seed === run.seed ? " cur" : ""), style: `left:${pos(p.held_gain)}`, title: `seed ${p.seed}: ${C.signed(p.held_gain)}` }))),
      h("div", { class: "strip-l num" }, h("span", { text: C.signed(lo) }), h("span", { text: "per seed; amber = selected run" }), h("span", { text: C.signed(hi) })),
      h("div", { class: "h3", text: "Mean held-out loss per change, by kind" }),
      ...kinds.map((k) => h("div", { class: "a-row" }, h("span", { text: k.kind.replace(/_/g, " ") }), diverge(k.mean_loss_held, mx),
        h("span", { class: "num " + cls(k.mean_loss_held), title: `${k.n} changes in ${k.seeds} seeds`, text: C.signed(k.mean_loss_held) }))),
      h("p", { class: "hint", text: `Mean over every change of that kind on a winner's ancestry (hover a value for the count). Small counts are noisy: this is ${m.n} runs of a toy scorer, not a benchmark.` }));
  }

  /* ---------- evidence: interval headline, seed strip, 3D generation stack ---------- */
  function buildEvidence() {
    const m = D.multiseed, g = m.held_gain, hasRun = (seed) => D.runs.findIndex((r) => r.seed === seed);
    const gaps = m.per_seed.map((p) => p.held_gain), lo = Math.min(0, ...gaps), hi = Math.max(...gaps);
    const pos = (v) => C.pct(v, lo, hi) * 0.96 + 2 + "%";
    el.evGain.textContent = C.signed(g.mean);
    el.evCi.textContent = `95% interval ${C.signed(g.ci_lo)} to ${C.signed(g.ci_hi)}`;
    el.evLine.textContent = `${m.generalized} of ${m.n} seeds beat the baseline on held-out tasks. Mean over ${m.n} independent evolution runs; the interval is a seeded bootstrap of that mean. The scorer is a toy model, so this tests the machinery, not real agents.`;
    el.evLo.textContent = C.signed(lo); el.evHi.textContent = C.signed(hi);
    const dots = m.per_seed.map((p, i) => {
      const ri = hasRun(p.seed);
      const b = h("button", { type: "button", class: "sdot", "data-seed": p.seed, "data-held": String(ri >= 0), tabindex: i ? -1 : 0, style: `left:${pos(p.held_gain)}`,
        "aria-label": `Seed ${p.seed}, held-out gain ${C.signed(p.held_gain)}${p.generalizes ? "" : ", did not generalize"}${ri >= 0 ? ", open this run" : ", not replayed here"}` });
      return b;
    });
    el.evStrip.replaceChildren(
      h("span", { class: "ci", style: `left:${pos(g.ci_lo)};width:calc(${pos(g.ci_hi)} - ${pos(g.ci_lo)})` }),
      h("span", { class: "zero", style: `left:${pos(0)}` }),
      h("span", { class: "mean", style: `left:${pos(g.mean)}` }), ...dots);
    const say = (b) => { const p = m.per_seed.find((q) => q.seed === +b.dataset.seed); el.evPick.textContent = `seed ${p.seed}  ${C.signed(p.held_gain)}  ${p.generalizes ? "generalizes" : "does not generalize"}  ${b.dataset.held === "true" ? "· click to open run" : "· summary only"}`; };
    el.evStrip.addEventListener("pointerover", (e) => { const b = e.target.closest(".sdot"); if (b) say(b); });
    el.evStrip.addEventListener("focusin", (e) => { const b = e.target.closest(".sdot"); if (b) say(b); });
    el.evStrip.addEventListener("click", (e) => {
      const b = e.target.closest(".sdot"); if (!b) return; say(b);
      const ri = hasRun(+b.dataset.seed); if (ri >= 0) { stop(); setRun(ri); render(); }
    });
    el.evStrip.addEventListener("keydown", (e) => {
      const i = dots.indexOf(e.target), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (i < 0 || (d == null && e.key !== "Home" && e.key !== "End")) return;
      e.preventDefault();
      const j = e.key === "Home" ? 0 : e.key === "End" ? dots.length - 1 : Math.max(0, Math.min(dots.length - 1, i + d));
      dots[i].tabIndex = -1; dots[j].tabIndex = 0; dots[j].focus();
    });
    /* stack: one layer per generation. Motion is opt-in per frame and only while on screen. */
    el.stack.addEventListener("click", (e) => { const l = e.target.closest(".layer"); if (l) { stop(); setGen(+l.dataset.gen); } });
    let spread = reduce.matches ? 0.55 : 0.15, raf = 0, visible = false;
    const apply = () => { raf = 0; el.stage.style.setProperty("--spread", spread.toFixed(3)); };
    const onScroll = () => {
      if (!visible || reduce.matches || raf) return;
      raf = requestAnimationFrame(() => { const r = el.stage.getBoundingClientRect(); const off = Math.abs(r.top + r.height / 2 - innerHeight / 2) / innerHeight; spread = Math.max(0.1, Math.min(1, 1.1 - off * 1.6)); apply(); });
    };
    apply();
    if (!reduce.matches) {
      new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) onScroll(); }).observe(el.stage);
      addEventListener("scroll", onScroll, { passive: true });
      el.stage.addEventListener("pointermove", (e) => {
        if (e.pointerType === "touch") return;
        const r = el.stage.getBoundingClientRect();
        el.stage.style.setProperty("--rx", (((e.clientY - r.top) / r.height - 0.5) * -10).toFixed(2) + "deg");
        el.stage.style.setProperty("--ry", (((e.clientX - r.left) / r.width - 0.5) * 14).toFixed(2) + "deg");
      });
      el.stage.addEventListener("pointerleave", () => { el.stage.style.setProperty("--rx", "0deg"); el.stage.style.setProperty("--ry", "0deg"); });
    }
  }
  function renderEvidence() {
    const gens = run.gens, mx = Math.max(...gens.map((g) => g.best), 1e-9), n = gens.length;
    if (el.stack.childElementCount !== n || el.stack.dataset.seed !== String(run.seed)) {
      el.stack.dataset.seed = run.seed;
      el.stack.replaceChildren(...gens.map((g) => h("div", { class: "layer", "data-gen": g.gen, style: `--i:${g.gen};--k:${n - 1};--w:${(g.best / mx).toFixed(3)}` },
        h("span", { class: "lg num", text: "G" + g.gen }), h("i", { class: "lf" }), h("span", { class: "lv num", text: fmt(g.best) }))));
    }
    el.stack.querySelectorAll(".layer").forEach((l) => { const g = +l.dataset.gen; l.classList.toggle("on", g === st.gen); l.classList.toggle("past", g < st.gen); });
    el.evStrip.querySelectorAll(".sdot").forEach((b) => b.classList.toggle("cur", +b.dataset.seed === run.seed));
  }

  /* ---------- counter + render ---------- */
  function tweenCost(to) {
    cancelAnimationFrame(costRaf);
    if (reduce.matches) { shownCost = to; el.cost.textContent = int(to); return; }
    const from = shownCost, t0 = performance.now(), dur = 420;
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); shownCost = from + (to - from) * e; el.cost.textContent = int(shownCost); if (k < 1) costRaf = requestAnimationFrame(tick); };
    costRaf = requestAnimationFrame(tick);
  }
  function announce() {
    const g = run.gens[st.gen];
    el.live.textContent = `Generation ${g.gen} of ${G}. Best fitness ${fmt(g.best)}. Eval cost ${int(g.cost)}. Held-out gain ${C.signed(run.holdout[String(g.leader)].held_gain)}.`;
  }
  function render(opts) {
    const g = run.gens[st.gen], prev = st.gen ? run.gens[st.gen - 1].cost : 0;
    el.gen.value = st.gen; el.gen.style.setProperty("--fill", (G ? (st.gen / G) * 100 : 0) + "%");
    el.gen.setAttribute("aria-valuetext", `Generation ${st.gen} of ${G}, best fitness ${fmt(g.best)}`);
    el.genLabel.textContent = `${st.gen} / ${G}`;
    el.evals.textContent = g.evals; el.costGen.textContent = "+" + int(st.gen ? g.cost - prev : g.cost);
    tweenCost(g.cost);
    el.back.disabled = st.gen === 0; el.fwd.disabled = st.gen === G;
    renderChart(); renderTree(); renderInsp(); renderHold(); renderAttr(); renderAbl(); renderMulti(); renderSeedTable(); renderEvidence();
    if (!(opts && opts.playing)) announce();
    const u = new URL(location.href); u.hash = `seed=${run.seed}&gen=${st.gen}`; history.replaceState(null, "", u);
  }

  /* ---------- wire up ---------- */
  buildSeeds(); buildEvidence();
  el.play.addEventListener("click", () => (st.playing ? stop() : play()));
  el.back.addEventListener("click", () => { stop(); setGen(st.gen - 1); });
  el.fwd.addEventListener("click", () => { stop(); setGen(st.gen + 1); });
  el.gen.addEventListener("input", () => { stop(); setGen(+el.gen.value); });
  el.speed.addEventListener("change", () => { st.speed = +el.speed.value; if (st.playing) play(); });
  el.follow.addEventListener("click", () => { st.sel = null; render(); });
  el.seedTable.addEventListener("click", (e) => { const b = e.target.closest("button[data-run]"); if (b) { stop(); setRun(+b.dataset.run); render(); } });
  el.tree.addEventListener("click", (e) => { const g = e.target.closest(".node"); if (g) selectNode(+g.dataset.id, false); });
  el.tree.addEventListener("keydown", (e) => {
    const g = e.target.closest(".node"); if (!g) return;
    const id = +g.dataset.id;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectNode(id, true); } else navTree(e, id);
  });
  let dragging = false;
  el.chart.addEventListener("pointerdown", (e) => { dragging = true; el.chart.setPointerCapture(e.pointerId); scrubFromPointer(e); });
  el.chart.addEventListener("pointermove", (e) => { if (dragging) scrubFromPointer(e); });
  el.chart.addEventListener("pointerup", () => { dragging = false; });
  let lastW = 0, rz = 0;
  new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { const w = el.chart.parentNode.clientWidth; if (lastW && Math.abs(w - lastW) > 8) { buildChartStatic(); renderChart(); } lastW = w; }, 120); }).observe(el.chart.parentNode);
  document.addEventListener("visibilitychange", () => { if (document.hidden && st.playing) stop(); });

  const m = /seed=(\d+)&gen=(\d+)/.exec(location.hash), si = m ? D.runs.findIndex((r) => r.seed === +m[1]) : -1;
  setRun(si >= 0 ? si : 0);
  st.gen = m ? Math.min(+m[2], G) : G;
  render();
})();
