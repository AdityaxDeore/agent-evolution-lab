"""Example custom scorer for `evolab --scorer examples/length_scorer.py`.

Contract: score(genome, task) -> (score in [0, 1], cost >= 0). Deterministic, no network.
This one rewards teams that have a specialist for the task's category and charges per role and step.
"""

def score(genome, task):
    has_specialist = any(r.specialty == task.category for r in genome.roles)
    base = 0.7 if has_specialist else 0.3
    score = max(0.0, base - 0.05 * max(0, task.difficulty - genome.steps))
    cost = 10 * genome.steps * max(1, len(genome.roles))
    return round(score, 6), cost
