"""Deterministic scorer + cost accounting (cost units ~ tokens). Cached per (genome, suite)."""
from __future__ import annotations
from dataclasses import dataclass
from .genome import Genome, TOOL_FOR, DIRECTIVE_FOR

COST_WEIGHT = 0.0005  # fitness = mean score - COST_WEIGHT * mean cost


def score_task(g: Genome, task) -> tuple:
    """Return (score 0..1, cost units)."""
    solvers = [r for r in g.roles if r.specialty == task.category] or \
              [r for r in g.roles if r.specialty == "general"]
    if not solvers:
        return 0.0, 0
    need_tool, need_dir = TOOL_FOR[task.category], DIRECTIVE_FOR[task.category]

    def role_score(r):
        return (0.2 + (0.3 if need_tool in r.tools else 0) + (0.2 if need_dir in r.directives else 0)
                + (0.1 if r.specialty == task.category else 0))
    best = max(solvers, key=lambda r: (role_score(r), r.name))
    s = role_score(best)
    steps_used = min(g.steps, task.difficulty + 1)
    cost = steps_used * (20 + 8 * len(best.directives)) + (15 * steps_used if need_tool in best.tools else 0)
    reviewer = next((r for r in g.roles if r.specialty == "review" and "verify" in r.directives), None)
    if reviewer and task.difficulty >= 3:
        s += 0.1
        cost += steps_used * (20 + 8 * len(reviewer.directives))
    s = min(1.0, s) * min(1.0, g.steps / task.difficulty) * (1 - 0.05 * (task.difficulty - 1))
    if cost > g.budget:
        return 0.0, g.budget  # truncated at budget, nothing delivered
    return round(s, 6), cost


class ToyScorer:
    """Default scorer: the deterministic toy model above."""
    name = "toy"

    def __call__(self, g: Genome, task) -> tuple:
        return score_task(g, task)


class FnScorer:
    """Wrap any callable (genome, task) -> (score, cost) as a named scorer."""
    def __init__(self, fn, name: str):
        self.fn, self.name = fn, name

    def __call__(self, g: Genome, task) -> tuple:
        return self.fn(g, task)


TOY = ToyScorer()


@dataclass
class EvalResult:
    score: float
    cost: float
    fitness: float
    per_task: tuple


class Evaluator:
    """Tracks cost spent: only cache misses are billed."""
    def __init__(self, tasks, scorer=None):
        self.tasks, self.cache = tasks, {}
        self.scorer = scorer or TOY  # any callable (genome, task) -> (score, cost) with a .name
        self.evals = 0
        self.total_cost = 0

    def evaluate(self, g: Genome) -> EvalResult:
        k = g.key()
        if k not in self.cache:
            rows = tuple(self.scorer(g, t) for t in self.tasks)
            sc = sum(r[0] for r in rows) / len(rows)
            co = sum(r[1] for r in rows) / len(rows)
            self.cache[k] = EvalResult(sc, co, sc - COST_WEIGHT * co, rows)
            self.evals += 1
            self.total_cost += sum(r[1] for r in rows)
        return self.cache[k]


def evaluate_once(g: Genome, tasks, scorer=None) -> EvalResult:
    return Evaluator(tasks, scorer).evaluate(g)
