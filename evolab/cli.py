from __future__ import annotations
import argparse, json
from .evolve import run, primary_chain, attribution, attribution_detail
from .holdout import holdout_check


def build_report(res) -> dict:
    chain = primary_chain(res)
    return {
        "seed": res.seed, "evals": res.evaluator.evals, "total_cost": res.evaluator.total_cost,
        "history": res.history,
        "best": {"id": res.best.id, "fitness": res.best.fitness, "genome": res.best.genome.describe()},
        "lineage": [{"id": n.id, "gen": n.gen, "fitness": n.fitness, "steps": n.steps} for n in chain],
        "attribution_by_kind": attribution(res),
        "holdout": holdout_check(res),
    }


def render(r: dict) -> str:
    L = [f"Agent Evolution Lab  seed={r['seed']}  evals={r['evals']}  total_cost={r['total_cost']}", "",
         "gen  best    mean    cum_cost"]
    L += [f"{g:>3}  {b:.4f}  {m:.4f}  {c}" for g, b, m, c in r["history"]]
    L += ["", f"Best: {r['best']['genome']}", f"  fitness={r['best']['fitness']:.4f}", "",
          "Lineage of best (ancestor chain, change -> fitness delta):"]
    for n in r["lineage"]:
        L.append(f"  gen {n['gen']} node {n['id']} fitness={n['fitness']:.4f}")
        L += [f"      {s['op']:<28} {s['delta']:+.4f}" for s in n["steps"] if abs(s["delta"]) > 1e-12]
    L += ["", "Gain by change kind:"]
    L += [f"  {k:<16} {v:+.4f}" for k, v in sorted(r["attribution_by_kind"].items(), key=lambda kv: -kv[1])]
    h = r["holdout"]
    L += ["", "Held-out vs hand-made baseline (fitness = score - cost penalty):",
          f"  baseline  train={h['baseline']['train_fitness']:.4f}  held={h['baseline']['held_fitness']:.4f}",
          f"  evolved   train={h['evolved']['train_fitness']:.4f}  held={h['evolved']['held_fitness']:.4f}",
          f"  held gain {h['held_gain']:+.4f}  overfit gap {h['overfit_gap']:+.4f}  "
          f"generalizes={h['generalizes']}"]
    return "\n".join(L)


def main(argv=None):
    p = argparse.ArgumentParser(prog="evolab")
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--pop", type=int, default=12)
    p.add_argument("--generations", type=int, default=8)
    p.add_argument("--json", action="store_true")
    a = p.parse_args(argv)
    r = build_report(run(a.seed, a.pop, a.generations))
    print(json.dumps(r, indent=2) if a.json else render(r))


if __name__ == "__main__":
    main()
