"""Resolve a --scorer spec to a scorer: 'toy' or an explicit path to a custom Python file.

Safety model: a custom scorer is arbitrary code and loading it executes the file; that cannot be sandboxed
here. What we do guarantee: it only ever loads a file the user named by path (no module-name lookup, no
sys.path / cwd import, no bytecode written next to it), and every value it returns is validated so a buggy
scorer fails loudly instead of silently corrupting fitness.
"""
from __future__ import annotations
import importlib.util, math, os, sys
from .evaluator import TOY

class ScorerError(ValueError):
    pass


class ValidatedScorer:
    """Wrap a callable (genome, task) -> (score in [0,1], cost >= 0); reject anything else."""
    def __init__(self, fn, name: str):
        self.fn, self.name = fn, name

    def __call__(self, g, task) -> tuple:
        try:
            out = self.fn(g, task)
            score, cost = out
            ok = all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in (score, cost))
        except Exception as e:
            raise ScorerError(f"scorer {self.name!r} failed on task {getattr(task, 'id', '?')}: {e!r}") from e
        if not ok or not 0 <= score <= 1 or cost < 0:
            raise ScorerError(f"scorer {self.name!r} returned {out!r}; need (score in [0,1], cost >= 0), both finite numbers")
        return float(score), cost


def load_scorer(spec: str):
    if spec == "toy":
        return TOY
    path, _, attr = spec.partition(":")
    if not path.endswith(".py"):
        raise ScorerError(f"unknown scorer {spec!r}: use 'toy' or a path like examples/length_scorer.py[:attr]")
    path = os.path.abspath(path)
    if not os.path.isfile(path):
        raise ScorerError(f"scorer file not found: {path}")
    stem = os.path.basename(path)[:-3]
    modspec = importlib.util.spec_from_file_location(f"evolab_custom_scorer_{stem}", path)
    if modspec is None or modspec.loader is None:
        raise ScorerError(f"cannot load scorer file: {path}")
    mod = importlib.util.module_from_spec(modspec)
    prev, sys.dont_write_bytecode = sys.dont_write_bytecode, True
    try:
        modspec.loader.exec_module(mod)
    except Exception as e:
        raise ScorerError(f"error while loading {path}: {e!r}") from e
    finally:
        sys.dont_write_bytecode = prev
    obj = getattr(mod, attr or "score", None)
    if obj is None or not callable(obj):
        raise ScorerError(f"{path} has no callable {attr or 'score'!r} (define score(genome, task) -> (score, cost))")
    return ValidatedScorer(obj, f"custom:{stem}" + (f":{attr}" if attr else ""))
