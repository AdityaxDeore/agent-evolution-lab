"""Save / load / compare run reports as JSON. Pure data: no re-running, no scorer needed to load."""
from __future__ import annotations
import json, pathlib

FORMAT = "evolab-run/1"
_REQUIRED = ("seed", "best", "holdout", "attribution_by_kind", "history")


def save_run(path, report: dict, scorer: str = "toy", pop: int = None, generations: int = None) -> dict:
    doc = {"format": FORMAT, "scorer": scorer, "pop": pop, "generations": generations, "report": report}
    p = pathlib.Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(doc, indent=2, sort_keys=True) + "\n")
    return doc


def load_run(path) -> dict:
    """Return the saved document; raises ValueError on a wrong format or missing fields."""
    doc = json.loads(pathlib.Path(path).read_text())
    if not isinstance(doc, dict) or doc.get("format") != FORMAT:
        raise ValueError(f"{path}: not an {FORMAT} file")
    missing = [k for k in _REQUIRED if k not in doc.get("report", {})]
    if missing:
        raise ValueError(f"{path}: report missing {', '.join(missing)}")
    return doc


def compare_runs(a: dict, b: dict) -> dict:
    """Differences b - a. Fitness deltas are only meaningful when both used the same scorer."""
    ra, rb = a["report"], b["report"]
    kinds = sorted(set(ra["attribution_by_kind"]) | set(rb["attribution_by_kind"]))
    ha, hb = ra["holdout"], rb["holdout"]
    return {
        "a": {"seed": ra["seed"], "scorer": a["scorer"]}, "b": {"seed": rb["seed"], "scorer": b["scorer"]},
        "same_scorer": a["scorer"] == b["scorer"],
        "best_fitness": rb["best"]["fitness"] - ra["best"]["fitness"],
        "held_gain": hb["held_gain"] - ha["held_gain"],
        "overfit_gap": hb["overfit_gap"] - ha["overfit_gap"],
        "generalizes": (ha["generalizes"], hb["generalizes"]),
        "evals": rb["evals"] - ra["evals"], "total_cost": rb["total_cost"] - ra["total_cost"],
        "attribution_by_kind": {k: rb["attribution_by_kind"].get(k, 0.0) - ra["attribution_by_kind"].get(k, 0.0)
                                for k in kinds},
    }


def render_compare(c: dict) -> str:
    L = [f"Compare  A: seed={c['a']['seed']} scorer={c['a']['scorer']}   B: seed={c['b']['seed']} scorer={c['b']['scorer']}"]
    if not c["same_scorer"]:
        L.append("  WARNING: different scorers - fitness deltas are not comparable")
    L += [f"  best fitness  {c['best_fitness']:+.4f}", f"  held gain     {c['held_gain']:+.4f}",
          f"  overfit gap   {c['overfit_gap']:+.4f}", f"  generalizes   {c['generalizes'][0]} -> {c['generalizes'][1]}",
          f"  evals         {c['evals']:+d}", f"  total cost    {c['total_cost']:+d}", "  gain by kind (B - A):"]
    L += [f"    {k:<16} {v:+.4f}" for k, v in c["attribution_by_kind"].items()]
    return "\n".join(L)
