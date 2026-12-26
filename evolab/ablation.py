"""Ablation attribution: revert each change on the winner's ancestry from the FINAL best genome
and measure how much fitness is lost.

Complements `attribution` (sequential-marginal, order dependent): ablation asks "if this one change
had not been made, but everything else had, how much worse is the winner?" Losses do not sum to the
total gain when changes interact; the report shows both so the gap is visible.

A step is turned into atomic edits by diffing the genome before/after it (steps, budget, role
add/drop, per-role specialty/directives/tools). Reverting applies the inverse edits to the final
genome. An edit whose result was already overwritten by a later change is skipped (superseded);
roles are matched by name. Evaluation uses fresh evaluators, so run cost accounting is untouched.
"""
from __future__ import annotations
from dataclasses import replace
from .evaluator import evaluate_once
from .evolve import primary_chain
from .tasks import make_suite


def diff(before, after) -> list:
    """Atomic edits turning `before` into `after`."""
    ed = []
    for f in ("steps", "budget"):
        if getattr(before, f) != getattr(after, f):
            ed.append(("scalar", f, getattr(before, f), getattr(after, f)))
    bq, aq = {}, {}
    for i, r in enumerate(before.roles):
        bq.setdefault(r.name, []).append((i, r))
    for r in after.roles:
        aq.setdefault(r.name, []).append(r)
    for name, lst in bq.items():
        pairs = aq.get(name, [])
        for k, (i, r) in enumerate(lst):
            if k >= len(pairs):
                ed.append(("role_drop", r, i))
                continue
            n = pairs[k]
            if r.specialty != n.specialty:
                ed.append(("specialty", name, r.specialty, n.specialty))
            for f in ("directives", "tools"):
                old, new = set(getattr(r, f)), set(getattr(n, f))
                if old != new:
                    ed.append(("items", name, f, tuple(sorted(new - old)), tuple(sorted(old - new))))
    for name, lst in aq.items():
        for r in lst[len(bq.get(name, [])):]:
            ed.append(("role_add", r))
    return ed


def _find(roles, name):
    return next((i for i, r in enumerate(roles) if r.name == name), None)


def revert(genome, edits) -> tuple:
    """Apply inverse of `edits` to `genome`. Returns (new_genome, applied, skipped)."""
    g, applied, skipped = genome, 0, 0
    for e in edits:
        roles, ok = list(g.roles), False
        if e[0] == "scalar":
            _, f, old, new = e
            if getattr(g, f) == new:
                g, ok = replace(g, **{f: old}), True
        elif e[0] == "role_add":
            i = _find(roles, e[1].name)
            if i is not None and len(roles) > 1:
                del roles[i]
                g, ok = replace(g, roles=tuple(roles)), True
        elif e[0] == "role_drop":
            if _find(roles, e[1].name) is None:
                roles.insert(min(e[2], len(roles)), e[1])
                g, ok = replace(g, roles=tuple(roles)), True
        elif e[0] == "specialty":
            i = _find(roles, e[1])
            if i is not None and roles[i].specialty == e[3]:
                roles[i] = replace(roles[i], specialty=e[2])
                g, ok = replace(g, roles=tuple(roles)), True
        elif e[0] == "items":
            _, name, f, added, removed = e
            i = _find(roles, name)
            if i is not None:
                cur = set(getattr(roles[i], f))
                new = (cur - set(added)) | set(removed)
                if new != cur:
                    roles[i] = replace(roles[i], **{f: tuple(sorted(new))})
                    g, ok = replace(g, roles=tuple(roles)), True
        applied += ok
        skipped += not ok
    return g, applied, skipped


def ablate(res, node=None, held_seed: int = None, n_held: int = 24) -> dict:
    """Per-step ablation of `node` (default: final best), scored on train and held-out suites."""
    node = node or res.best
    train = res.evaluator.tasks
    held = make_suite(res.seed + 5000 if held_seed is None else held_seed, n_held, "held")
    final, sc = node.genome, res.evaluator.scorer
    f_tr, f_he = evaluate_once(final, train, sc).fitness, evaluate_once(final, held, sc).fitness
    rows = []
    chain = primary_chain(res, node)
    for ci, n in enumerate(chain):
        for si, s in enumerate(n.steps):
            before = n.trace[si - 1] if si else chain[ci - 1].genome
            edits = diff(before, n.trace[si])
            g, ok, skip = revert(final, edits)
            row = {"gen": n.gen, "node": n.id, "op": s["op"], "kind": s["op"].split(":")[0],
                   "delta": s["delta"], "edits": len(edits), "reverted": ok, "superseded": skip}
            if g == final:
                row.update(status="inert" if not edits else "superseded", loss_train=0.0, loss_held=0.0)
            else:
                row.update(status="partial" if skip else "reverted",
                           loss_train=f_tr - evaluate_once(g, train, sc).fitness,
                           loss_held=f_he - evaluate_once(g, held, sc).fitness)
            rows.append(row)
    by_kind = {}
    for r in rows:
        k = by_kind.setdefault(r["kind"], {"n": 0, "loss_train": 0.0, "loss_held": 0.0, "delta": 0.0})
        k["n"] += 1
        for f in ("loss_train", "loss_held", "delta"):
            k[f] += r[f]
    return {"node": node.id, "final_train": f_tr, "final_held": f_he, "steps": rows, "by_kind": by_kind,
            "sum_loss_train": sum(r["loss_train"] for r in rows),
            "sum_delta": sum(r["delta"] for r in rows)}
