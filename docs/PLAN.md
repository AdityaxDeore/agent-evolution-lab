# Agent Evolution Lab — Plan

Goal: agent teams compete, combine and improve over rounds on a task; show *which change* made a team better.

## Thin slice (this commit): backend core, offline, stdlib only
| Piece | File | Notes |
|---|---|---|
| Genome (roles, prompt directives, tools, steps, budget) | `evolab/genome.py` | frozen dataclasses, stable hash key |
| Task suite | `evolab/tasks.py` | seeded; category x difficulty 1-5 |
| Scorer + cost | `evolab/evaluator.py` | deterministic, no LLM; fitness = score - 0.0005*cost; over-budget task scores 0; cache means each genome is billed once |
| Evolution | `evolab/evolve.py` | tournament selection, role-wise crossover, 9 mutation ops, elitism, one seeded `random.Random` |
| Lineage + attribution | `evolab/evolve.py` | fitness re-measured after crossover and after *each* mutation op; deltas telescope exactly along the primary (fitter-parent) ancestry |
| Held-out check | `evolab/holdout.py` | fresh suite vs hand-made baseline; reports gain and train/held gap |
| CLI | `evolab/cli.py` | `python -m evolab [--seed --pop --generations --json]` |

## Design decisions
- Toy scorer is a *model* of "specialist + right tool + right prompt directive + enough steps + review for hard tasks". It is a stand-in so the evolution/attribution machinery can be proven before any LLM exists.
- Attribution is sequential-marginal, not Shapley: a change's delta depends on the order applied. Honest limit; good enough to rank changes.
- Attribution follows one ancestry path (fitter parent), so crossover gain is measured against the fitter parent only.
- Cost accounting counts cache misses only (real evals).

## Next
1. Ablation attribution (revert each ancestral change from the final best, measure loss) to complement sequential deltas.
2. Pluggable `Scorer` interface so a real LLM/tool-run backend replaces the toy one; keep the toy for tests.
3. Persist runs (JSON) + lineage graph export (DOT/JSON).
4. Multiple seeds -> mean/CI of held-out gain; stronger baselines.
5. Thin UI (lineage tree, gain-by-change chart) over the JSON report.
