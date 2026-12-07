"""Mental-state class -> arm command, and the simulated user (planner) for intent-driven replay."""
from __future__ import annotations

from dataclasses import dataclass

from neuronav.control.arm import ArmState

# MI class index (0 left hand, 1 right hand, 2 feet, 3 tongue) -> firmware command
CLASS_TO_COMMAND = {0: "left", 1: "right", 2: "down", 3: "up"}
COMMAND_TO_CLASS = {v: k for k, v in CLASS_TO_COMMAND.items()}
CLASS_NAMES = ["left hand", "right hand", "feet", "tongue"]


@dataclass
class Target:
    name: str
    base: int
    arm: int


DEFAULT_TARGETS = [
    Target("A", 45, 60),
    Target("B", 75, 120),
    Target("C", 110, 60),
    Target("D", 135, 105),
]


def needed_command(state: ArmState, target: Target, tol: int = 6) -> str | None:
    """The command a cooperative user would intend next; None when the tip is on target.

    Base error is corrected first (larger, more visible motion), then lift.
    """
    db = target.base - state.base
    da = target.arm - state.arm
    if abs(db) > tol:
        return "right" if db > 0 else "left"
    if abs(da) > tol:
        return "up" if da > 0 else "down"
    return None


def on_target(state: ArmState, target: Target, tol: int = 6) -> bool:
    return needed_command(state, target, tol) is None
