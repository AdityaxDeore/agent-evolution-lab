# Agent Evolution Lab

Teams of agents (a *genome*: roles, prompt directives, tools, step/cost budget) evolve over rounds on a task suite. The lab tracks lineage and attributes fitness gains to specific changes (crossover, add_tool, ...), then checks the winner on held-out tasks against a hand-made baseline.

Backend thin slice: offline, zero API keys, Python 3.10+ stdlib only, fully deterministic per seed.

```
python3 -m evolab                      # demo, seed 7
python3 -m evolab --seed 3 --generations 12 --pop 16
python3 -m evolab --json               # machine-readable report
python3 -m unittest discover -s tests  # 10 tests
```

Demo output shows: per-generation best/mean fitness with cumulative eval cost, the best team, its ancestor chain with the fitness delta of every change, gain grouped by change kind, and the held-out comparison vs baseline.

See `docs/PLAN.md` for design, limits, and next steps. The task scorer is a toy model, not an LLM; attribution is sequential-marginal (order dependent).
