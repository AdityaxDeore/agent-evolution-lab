"""Seeded evolution loop with lineage + per-change gain attribution.

Each child is built as a chain of steps: crossover (delta vs fitter parent), then each
mutation op. Fitness is measured after every step, so deltas telescope exactly:
child.fitness - primary_parent.fitness == sum(step deltas).
"""
from __future__ import annotations
import random
from dataclasses import dataclass, field, replace
from .genome import Genome, Role, SPECIALTIES, DIRECTIVES, TOOLS, TOOL_FOR, CATEGORIES
from .evaluator import Evaluator
from .tasks import make_suite


@dataclass
class Node:
    id: int
    genome: Genome
    gen: int
    fitness: float
    parents: tuple = ()
    steps: list = field(default_factory=list)  # [{"op":..., "delta":...}]
    trace: list = field(default_factory=list)  # genome after each step (parallel to steps); used by ablation


def random_genome(rng: random.Random) -> Genome:
    roles = []
    for i in range(rng.randint(1, 3)):
        roles.append(Role(f"r{i}", rng.choice(SPECIALTIES),
                          tuple(sorted(rng.sample(DIRECTIVES, rng.randint(0, 2)))),
                          tuple(sorted(rng.sample(TOOLS, rng.randint(0, 1))))))
    return Genome(tuple(roles), steps=rng.randint(2, 5), budget=rng.choice((200, 300, 400, 600)))


def crossover(a: Genome, b: Genome, rng: random.Random) -> Genome:
    n = max(len(a.roles), len(b.roles))
    roles = []
    for i in range(n):
        pick = [x.roles[i] for x in (a, b) if i < len(x.roles)]
        if i >= min(len(a.roles), len(b.roles)) and rng.random() < 0.5:
            continue
        roles.append(rng.choice(pick))
    roles = roles or [a.roles[0]]
    return Genome(tuple(roles), rng.choice((a.steps, b.steps)), rng.choice((a.budget, b.budget)))


def _set_role(g, i, **kw):
    rs = list(g.roles)
    rs[i] = replace(rs[i], **kw)
    return replace(g, roles=tuple(rs))


def mutate_once(g: Genome, rng: random.Random):
    """Return (op_name, new_genome) or None if the drawn op was a no-op."""
    op = rng.choice(("add_role", "drop_role", "add_tool", "drop_tool", "add_directive",
                     "drop_directive", "steps", "budget", "retarget"))
    i = rng.randrange(len(g.roles))
    r = g.roles[i]
    if op == "add_role" and len(g.roles) < 5:
        sp = rng.choice(SPECIALTIES)
        return f"add_role:{sp}", replace(g, roles=g.roles + (Role(f"r{len(g.roles)}", sp),))
    if op == "drop_role" and len(g.roles) > 1:
        return f"drop_role:{r.specialty}", replace(g, roles=g.roles[:i] + g.roles[i + 1:])
    if op == "add_tool":
        t = rng.choice(TOOLS)
        if t not in r.tools:
            return f"add_tool:{t}", _set_role(g, i, tools=tuple(sorted(r.tools + (t,))))
    if op == "drop_tool" and r.tools:
        t = rng.choice(r.tools)
        return f"drop_tool:{t}", _set_role(g, i, tools=tuple(x for x in r.tools if x != t))
    if op == "add_directive":
        d = rng.choice(DIRECTIVES)
        if d not in r.directives:
            return f"add_directive:{d}", _set_role(g, i, directives=tuple(sorted(r.directives + (d,))))
    if op == "drop_directive" and r.directives:
        d = rng.choice(r.directives)
        return f"drop_directive:{d}", _set_role(g, i, directives=tuple(x for x in r.directives if x != d))
    if op == "steps":
        s = max(1, min(8, g.steps + rng.choice((-1, 1))))
        if s != g.steps:
            return f"steps:{g.steps}->{s}", replace(g, steps=s)
    if op == "budget":
        b = max(100, min(1000, g.budget + rng.choice((-100, 100))))
        if b != g.budget:
            return f"budget:{g.budget}->{b}", replace(g, budget=b)
    if op == "retarget":
        sp = rng.choice(SPECIALTIES)
        if sp != r.specialty:
            return f"retarget:{r.specialty}->{sp}", _set_role(g, i, specialty=sp)
    return None


@dataclass
class RunResult:
    nodes: dict
    best: Node
    history: list  # per generation: (gen, best fitness, mean fitness, cumulative cost)
    evaluator: Evaluator
    seed: int
    pops: list = field(default_factory=list)          # per generation: ids of the live population
    evals_by_gen: list = field(default_factory=list)  # per generation: cumulative real evals


def run(seed: int = 7, pop: int = 12, generations: int = 8, train=None, mut_rate: float = 0.8,
        elite: int = 2, max_muts: int = 3, scorer=None) -> RunResult:
    rng = random.Random(seed)
    ev = Evaluator(train if train is not None else make_suite(seed + 1000, 16, "train"), scorer)
    nodes, counter = {}, [0]

    def new(g, gen, parents=(), steps=None, trace=None):
        n = Node(counter[0], g, gen, ev.evaluate(g).fitness, parents, steps or [], trace or [])
        nodes[n.id] = n
        counter[0] += 1
        return n

    popn = [new(random_genome(rng), 0) for _ in range(pop)]
    history, pops, evals_by_gen = [], [], []

    def log(gen):
        fs = [n.fitness for n in popn]
        history.append((gen, max(fs), sum(fs) / len(fs), ev.total_cost))
        pops.append([n.id for n in popn])
        evals_by_gen.append(ev.evals)
    log(0)
    for gen in range(1, generations + 1):
        popn.sort(key=lambda n: (-n.fitness, n.id))
        nxt = popn[:elite]  # elites carry over unchanged (same node)
        def tourney():
            return max(rng.sample(popn, min(3, len(popn))), key=lambda n: (n.fitness, -n.id))
        while len(nxt) < pop:
            a, b = tourney(), tourney()
            primary = a if a.fitness >= b.fitness else b
            g, cur, steps, trace = primary.genome, primary.fitness, [], []
            if a.id != b.id:
                g = crossover(primary.genome, (b if primary is a else a).genome, rng)
                f = ev.evaluate(g).fitness
                steps.append({"op": "crossover", "delta": f - cur})
                trace.append(g)
                cur = f
            if rng.random() < mut_rate or not steps:
                for _ in range(rng.randint(1, max_muts)):
                    m = mutate_once(g, rng)
                    if m is None:
                        continue
                    g = m[1]
                    f = ev.evaluate(g).fitness
                    steps.append({"op": m[0], "delta": f - cur})
                    trace.append(g)
                    cur = f
            nxt.append(new(g, gen, (a.id, b.id), steps, trace))
        popn = nxt
        log(gen)
    best = max(nodes.values(), key=lambda n: (n.fitness, -n.id))
    return RunResult(nodes, best, history, ev, seed, pops, evals_by_gen)


def primary_chain(res: RunResult, node: Node = None) -> list:
    """Ancestry path root->node following the fitter parent at each step."""
    node = node or res.best
    chain = [node]
    while node.parents:
        # a child's own steps are measured against its fitter parent
        pa, pb = (res.nodes[p] for p in node.parents)
        node = pa if pa.fitness >= pb.fitness else pb
        chain.append(node)
    return chain[::-1]


def attribution(res: RunResult, node: Node = None) -> dict:
    """Sum fitness deltas by op kind along the primary ancestry of `node`."""
    out = {}
    for n in primary_chain(res, node):
        for s in n.steps:
            kind = s["op"].split(":")[0]
            out[kind] = out.get(kind, 0.0) + s["delta"]
    return out


def attribution_detail(res: RunResult, node: Node = None) -> list:
    return [(n.gen, s["op"], s["delta"]) for n in primary_chain(res, node) for s in n.steps]
