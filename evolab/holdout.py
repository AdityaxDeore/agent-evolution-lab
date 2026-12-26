"""Held-out check: evolved best vs hand-made baseline on tasks never used in selection."""
from __future__ import annotations
from .evaluator import evaluate_once
from .genome import baseline
from .tasks import make_suite


def holdout_check(res, seed: int = None, n: int = 24, node=None) -> dict:
    seed = res.seed + 5000 if seed is None else seed
    held = make_suite(seed, n, "held")
    train = res.evaluator.tasks
    b, e = baseline(), (node or res.best).genome
    sc, out = res.evaluator.scorer, {}
    for name, g in (("baseline", b), ("evolved", e)):
        h, t = evaluate_once(g, held, sc), evaluate_once(g, train, sc)
        out[name] = {"train_fitness": t.fitness, "held_fitness": h.fitness,
                     "held_score": h.score, "held_cost": h.cost}
    out["held_gain"] = out["evolved"]["held_fitness"] - out["baseline"]["held_fitness"]
    out["generalizes"] = out["held_gain"] > 0
    out["overfit_gap"] = out["evolved"]["train_fitness"] - out["evolved"]["held_fitness"]
    return out
