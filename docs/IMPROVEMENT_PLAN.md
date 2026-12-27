# Improvement plan (self-audit, 27 Dec 2026)

Audit method: no issue tracker (no git remote), so the audit is the repo itself: run the suites (40 Python tests, 246 JS checks, headless browser check: all green), re-read `docs/PLAN.md` "Next", the README "Limits", and the web UI at 1440 and 390 px.

State: PLAN items 1-3 and 5 are done; item 4 (multi-seed) is half done: a mean over 5 seeds, no interval.

## Ranked

| # | Gap | Why it matters | Cost | Verdict |
|---|---|---|---|---|
| 1 | **Headline claim has no uncertainty.** "Generalizes 5/5, mean +0.2xx" rests on 5 seeds and a point estimate. | It is the one number the whole lab exists to defend; README already admits "no confidence intervals yet". The UI also buries it in a small card at the bottom and the page has no entry point that says what the result is. | Small: bootstrap CI (stdlib, seeded), more seeds (a 12-seed sweep takes ~0.4 s), one UI section. | **Do now** |
| 2 | The UI is a dashboard only; nothing guides a first-time reader from "what is this" to "is it real". | Orientation and "clear fast". | Medium; folded into #1 as the Evidence section. | With #1 |
| 3 | Held-out suite is one fixed suite per seed; stronger baselines missing (PLAN 4). | A weak baseline flatters the gain. | Medium | Next |
| 4 | Real LLM/tool scorer behind the pluggable interface. | The toy scorer only proves machinery. | Large, needs keys and spend | Later, needs a go-ahead |
| 5 | Attribution is sequential, not Shapley. | Known, documented, ablation complements it. | Medium | Later |
| 6 | Custom scorer files run unsandboxed. | Documented trust boundary. | Medium | Later |

## Database / persistence: not needed
Runs are deterministic from `(seed, pop, generations, scorer)`; `--save/--load/--compare` JSON covers sharing, and the web demo reads a committed static file with a freshness test. A DB would add a service, migrations and a failure mode for data that can be regenerated in under a second. Revisit only if a real LLM scorer makes runs expensive and non-deterministic: then runs must be stored, and SQLite (stdlib) would be the choice.

## Chunk 1 (this change): "Evidence" with honest uncertainty
- Engine: seeded percentile-bootstrap 95% CI of the mean for held-out gain and overfit gap (`evolab/report.py`), shown in the CLI report; sweep widened to 20 seeds for the web proof while the replay keeps 5 runs.
- Web: an Evidence section at the top: the headline gain with its interval, a 20-seed strip you can hover / arrow through (jump to a run where one is exported), and a CSS-3D generation stack driven by the scrubber and by scroll. Flat, static and instant under `prefers-reduced-motion`; no WebGL, no libraries, animation only runs while the section is on screen.
- Tests: CI is deterministic, brackets the mean, collapses for identical values; export keys; browser check covers the new section, keyboard, reduced motion and 390 px.
