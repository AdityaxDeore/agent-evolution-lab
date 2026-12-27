"""Multi-seed report: mean held-out gain over baseline + ablation losses by kind of change."""
from __future__ import annotations
import random
import statistics as st
from .evolve import run
from .holdout import holdout_check
from .ablation import ablate


def bootstrap_ci(xs, level: float = 0.95, resamples: int = 4000, seed: int = 0) -> tuple:
    """Percentile bootstrap interval for the mean. Own seeded RNG: same data -> same interval."""
    xs = list(xs)
    if len(xs) < 2:
        return (xs[0], xs[0]) if xs else (0.0, 0.0)
    rng, n = random.Random(seed), len(xs)
    means = sorted(sum(xs[rng.randrange(n)] for _ in range(n)) / n for _ in range(resamples))
    a = (1 - level) / 2
    return means[int(a * resamples)], means[min(resamples - 1, int((1 - a) * resamples))]


def _stats(xs) -> dict:
    n = len(xs)
    sd = st.stdev(xs) if n > 1 else 0.0
    lo, hi = bootstrap_ci(xs)
    return {"mean": st.fmean(xs), "std": sd, "sem": sd / n ** 0.5 if n > 1 else 0.0,
            "min": min(xs), "max": max(xs), "ci_lo": lo, "ci_hi": hi}


def multiseed(seeds, pop: int = 12, generations: int = 8, scorer=None) -> dict:
    per, kinds = [], {}
    for s in seeds:
        res = run(s, pop, generations, scorer=scorer)
        h, ab = holdout_check(res), ablate(res)
        per.append({"seed": s, "held_gain": h["held_gain"], "overfit_gap": h["overfit_gap"],
                    "generalizes": h["generalizes"], "train_gain": ab["final_train"] - h["baseline"]["train_fitness"],
                    "steps": len(ab["steps"])})
        for k, v in ab["by_kind"].items():
            a = kinds.setdefault(k, {"n": 0, "seeds": 0, "loss_train": 0.0, "loss_held": 0.0})
            a["n"] += v["n"]; a["seeds"] += 1; a["loss_train"] += v["loss_train"]; a["loss_held"] += v["loss_held"]
    for a in kinds.values():  # mean loss per individual change of that kind
        a["mean_loss_train"], a["mean_loss_held"] = a["loss_train"] / a["n"], a["loss_held"] / a["n"]
    return {"seeds": list(seeds), "pop": pop, "generations": generations, "n": len(per), "per_seed": per,
            "held_gain": _stats([p["held_gain"] for p in per]),
            "overfit_gap": _stats([p["overfit_gap"] for p in per]),
            "generalized": sum(p["generalizes"] for p in per),
            "ablation_by_kind": kinds}


def render(m: dict) -> str:
    g = m["held_gain"]
    L = [f"Multi-seed report  seeds={m['seeds']}  pop={m['pop']}  gens={m['generations']}", "",
         "seed  held_gain  overfit_gap  generalizes"]
    L += [f"{p['seed']:>4}  {p['held_gain']:+.4f}    {p['overfit_gap']:+.4f}      {p['generalizes']}" for p in m["per_seed"]]
    L += ["", f"held-out gain over baseline: mean {g['mean']:+.4f}  std {g['std']:.4f}  sem {g['sem']:.4f}  "
              f"95% CI [{g['ci_lo']:+.4f}, {g['ci_hi']:+.4f}]  "
              f"range [{g['min']:+.4f}, {g['max']:+.4f}]  (n={m['n']})",
          f"generalized on {m['generalized']}/{m['n']} seeds; mean overfit gap {m['overfit_gap']['mean']:+.4f}", "",
          "Ablation: fitness lost when one change is reverted from the final best (mean per change)",
          "kind              changes  train_loss  held_loss"]
    for k, a in sorted(m["ablation_by_kind"].items(), key=lambda kv: -kv[1]["mean_loss_held"]):
        L.append(f"  {k:<16} {a['n']:>5}   {a['mean_loss_train']:+.4f}    {a['mean_loss_held']:+.4f}")
    return "\n".join(L)
