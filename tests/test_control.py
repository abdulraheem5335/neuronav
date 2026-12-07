import asyncio

import numpy as np
import pytest

from neuronav.control.arm import ArmLimits, ArmState, SimArm, apply_command, parse_status
from neuronav.control.mapper import CLASS_TO_COMMAND, Target, needed_command, on_target
from neuronav.uncertainty.gate import CommandGate, GateConfig

CONF = np.array([0.9, 0.05, 0.03, 0.02])
UNSURE = np.array([0.3, 0.3, 0.2, 0.2])


def test_gate_holds_by_default_and_needs_consistency():
    g = CommandGate(GateConfig(tau=0.6, eta=0.7, k=3, n=4, refractory_s=0.0))
    assert not g.update(UNSURE, 0.95, 0.0).issued                 # low confidence -> hold
    assert g.update(CONF, 0.3, 0.2).reason == "not yet consistent"
    assert not g.update(CONF, 0.3, 0.4).issued
    d = g.update(CONF, 0.3, 0.6)                                   # 3 of last 4 agree
    assert d.issued and d.cls == 0


def test_gate_entropy_veto_and_refractory():
    g = CommandGate(GateConfig(tau=0.5, eta=0.2, k=1, n=1, refractory_s=1.0))
    assert g.update(CONF, 0.5, 0.0).reason == "high uncertainty"
    assert g.update(CONF, 0.1, 0.1).issued
    assert g.update(CONF, 0.1, 0.5).reason == "refractory"
    assert g.update(CONF, 0.1, 1.2).issued


def test_gate_off_issues_argmax():
    g = CommandGate(GateConfig(enabled=False, refractory_s=0.0))
    assert g.update(UNSURE, 0.99, 0.0).issued


def test_arm_limits_and_estop():
    lim = ArmLimits(step=10)
    s = ArmState(base=25, arm=140)
    apply_command(s, "left", lim)
    assert s.base == 20                      # clamped to base_min
    apply_command(s, "up", lim)
    assert s.arm == 150
    apply_command(s, "estop", lim)
    apply_command(s, "right", lim)
    assert s.base == 20                      # no motion while e-stopped
    apply_command(s, "rearm", lim)
    apply_command(s, "right", lim)
    assert s.base == 30


def test_parse_status():
    s = parse_status("pos:100,80,10,ESTOP", ArmState())
    assert (s.base, s.arm, s.estopped) == (100, 80, True)


def test_planner_reaches_every_target_with_perfect_decoder():
    for t in [Target("x", 45, 60), Target("y", 135, 105)]:
        arm = SimArm()
        for _ in range(200):
            cmd = needed_command(arm.state, t)
            if cmd is None:
                break
            asyncio.run(arm.send(cmd))
        assert on_target(arm.state, t)


def test_class_command_mapping_matches_abstract():
    assert CLASS_TO_COMMAND == {0: "left", 1: "right", 2: "down", 3: "up"}
