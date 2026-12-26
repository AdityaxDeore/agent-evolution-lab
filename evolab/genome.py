"""Genome = team config: roles (specialty, prompt directives, tools) + budget params."""
from __future__ import annotations
import hashlib, json
from dataclasses import dataclass, asdict

CATEGORIES = ("math", "text", "code", "plan")
SPECIALTIES = CATEGORIES + ("general", "review")
DIRECTIVES = ("step_by_step", "verify", "decompose", "concise", "cite")
TOOLS = ("calc", "regex", "runner", "scheduler")
TOOL_FOR = dict(zip(CATEGORIES, TOOLS))
DIRECTIVE_FOR = {"math": "step_by_step", "text": "concise", "code": "verify", "plan": "decompose"}


@dataclass(frozen=True)
class Role:
    name: str
    specialty: str
    directives: tuple = ()
    tools: tuple = ()


@dataclass(frozen=True)
class Genome:
    roles: tuple
    steps: int = 3      # max reasoning steps per task
    budget: int = 400   # max cost units per task; over budget => task scores 0

    def key(self) -> str:
        blob = json.dumps(asdict(self), sort_keys=True)
        return hashlib.sha1(blob.encode()).hexdigest()[:10]

    def describe(self) -> str:
        rs = "; ".join(f"{r.name}[{r.specialty}] d={','.join(r.directives) or '-'} t={','.join(r.tools) or '-'}"
                       for r in self.roles)
        return f"steps={self.steps} budget={self.budget} | {rs}"


def baseline() -> Genome:
    """Hand-made reference team: one generalist, no tools."""
    return Genome((Role("generalist", "general", ("step_by_step",), ()),), steps=3, budget=400)
