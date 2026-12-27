# Agent Evolution Lab

Teams of agents (a *genome*: roles, prompt directives, tools, step/cost budget) evolve over rounds on a task suite. The lab tracks lineage, attributes fitness gains to specific changes (crossover, add_tool, ...), and checks the winner on held-out tasks against a hand-made baseline.

Offline, no API keys, Python 3.10+ stdlib only, deterministic per seed. The scorer is a toy model, not an LLM (see Limits).

## Run

```
python3 -m evolab                       # demo, seed 7
python3 -m evolab --seed 3 --generations 12 --pop 16
python3 -m evolab --json                # machine-readable report
python3 -m evolab --seeds 7,3,11,19,42  # multi-seed: mean held-out gain + ablation loss by change kind
python3 -m evolab --save run.json       # also write the report as JSON
python3 -m evolab --compare a.json b.json   # B - A; warns if the scorers differ
python3 -m evolab --scorer examples/length_scorer.py   # custom scorer: FILE.py[:callable]
```

`--scorer FILE` executes that file's code; only use files you trust. A scorer is `score(genome, task) -> (score in [0, 1], cost >= 0)`, deterministic.

The report shows per-generation best/mean fitness with cumulative eval cost, the best team, its ancestor chain with the fitness delta of every change, gain grouped by change kind, an ablation section, and the held-out comparison vs baseline.

## Demo: Evolution Arena (web UI)

Static, no build step, no network. Data in `apps/web/data/runs.js` comes from the engine across 5 seeds.

```
python3 -m evolab.export                  # regenerate apps/web/data/runs.js (committed; a test checks it is fresh)
python3 -m http.server -d apps/web 8765   # open http://127.0.0.1:8765/  (file:// also works)
```

Evidence section first (held-out gain with its 95% interval, a 20-seed strip you can arrow through, a CSS-3D generation stack that fans with scroll and tilts with the pointer; flat and static under reduced motion). Then: generation scrubber + play, fitness chart (best/mean/baseline/cost), lineage tree with the fitness change per step, team cards, gain by change kind, ablation panel, multi-seed panel, held-out vs baseline for any generation's leader, running eval cost. Deep link: `#seed=19&gen=4`.

## Architecture

| Piece | File |
|---|---|
| Genome (frozen dataclasses, stable hash) | `evolab/genome.py` |
| Seeded task suite (category x difficulty 1-5) | `evolab/tasks.py` |
| Toy scorer + cost, eval cache | `evolab/evaluator.py`, `evolab/scorers.py` |
| Tournament selection, role-wise crossover, 9 mutation ops, elitism | `evolab/evolve.py` |
| Ablation (revert each ancestral change) | `evolab/ablation.py` |
| Held-out check vs baseline | `evolab/holdout.py` |
| Save/load/compare runs | `evolab/persist.py` |
| Report + CLI + web export | `evolab/report.py`, `cli.py`, `export.py` |
| Web UI (reads exported data only) | `apps/web/` |

Design notes and next steps: `docs/PLAN.md`.

## Tests

```
python3 -m unittest discover -s tests   # 43 tests, ~1s: core, ablation, persist, scorers, export freshness
node apps/web/test/core.test.js         # JS helpers vs Python-exported truth (247 checks)
node apps/web/test/browser_check.mjs http://127.0.0.1:8765/index.html /tmp/shots   # headless CDP check: controls, a11y basics, 390px overflow, screenshots (needs a local Chromium and the server above)
```

There are no audio or other slow tests in this repo; the whole suite runs in about a second, so nothing is skipped. The browser check is the only optional step.

## Limits

- The scorer is a hand-written model of "specialist + right tool + right directive + enough steps + review for hard tasks". Results show the machinery works, not that real agent teams behave this way.
- Sequential attribution is order dependent and follows one ancestry (the fitter parent). Ablation is order independent, but losses need not sum to the total gain when changes interact.
- A custom scorer is plain Python executed in-process; there is no sandbox. No LLM backend is included.
- Multi-seed gain is a mean over 20 seeds with a seeded percentile-bootstrap 95% interval of that mean. It describes seed-to-seed variation of the toy scorer, not real-agent behaviour; the replay itself shows 5 of the 20 runs.
