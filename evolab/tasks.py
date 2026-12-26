"""Deterministic toy task suites. No LLM: a task is (category, difficulty)."""
from __future__ import annotations
import random
from dataclasses import dataclass
from .genome import CATEGORIES


@dataclass(frozen=True)
class Task:
    id: str
    category: str
    difficulty: int  # 1..5


def make_suite(seed: int, n: int = 16, prefix: str = "t") -> list:
    rng = random.Random(seed)
    return [Task(f"{prefix}{i}", CATEGORIES[i % len(CATEGORIES)], rng.randint(1, 5)) for i in range(n)]
