# Agent Evolution Lab

Teams of agents (a *genome*: roles, prompt directives, tools, step/cost budget) evolve over rounds on a task suite. The lab tracks lineage and attributes fitness gains to specific changes (crossover, add_tool, ...), then checks the winner on held-out tasks against a hand-made baseline.

Backend thin slice: offline, zero API keys, Python 3.10+ stdlib only, fully deterministic per seed.

```
python3 -m evolab                      # demo, seed 7
python3 -m evolab --seed 3 --generations 12 --pop 16
python3 -m evolab --json               # machine-readable report
python3 -m evolab --seeds 7,3,11,19,42 # multi-seed: mean held-out gain + ablation loss by change kind
python3 -m unittest discover -s tests  # core + export + web-core cross-check
```

Demo output shows: per-generation best/mean fitness with cumulative eval cost, the best team, its ancestor chain with the fitness delta of every change, gain grouped by change kind, and the held-out comparison vs baseline.

See `docs/PLAN.md` for design, limits, and next steps. Each report also has an ablation section: every change on the winner's ancestry is reverted from the final best and the fitness loss is measured on train and held-out tasks (unlike sequential attribution, this is order independent; losses need not sum to the total gain when changes interact). The task scorer is a toy model, not an LLM; attribution is sequential-marginal (order dependent).

## Evolution Arena (web UI)

Static, no build step, no network: `apps/web/`. Real data from the engine across 5 seeds.

```
python3 -m evolab.export                        # regenerate apps/web/data/runs.js (committed; a test checks it is fresh)
python3 -m http.server -d apps/web 8765         # open http://127.0.0.1:8765/  (file:// also works)
node apps/web/test/core.test.js                 # JS helpers vs Python-exported truth
node apps/web/test/browser_check.mjs http://127.0.0.1:8765/index.html /tmp/shots   # headless CDP: controls, a11y basics, 390px overflow, screenshots
```

Generation scrubber + play, an ablation panel (revert each change on the winner, train + held-out loss) and a multi-seed panel (mean held-out gain, per-seed spread, mean loss by change kind), fitness chart (best/mean/baseline/cost per gen), lineage tree with the fitness change of every step on the selected ancestry, team cards, gain by kind of change, held-out vs baseline for the leader of any generation, and a running eval-cost counter. Deep link: `#seed=19&gen=4`.
