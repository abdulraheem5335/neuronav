"""Gazebo/ROS 2 bridge: the simulated ESP32 node and the RosArm client agree on the protocol.
Skipped unless a ROS 2 environment is sourced (rclpy importable). Gazebo itself is not needed."""
import asyncio
import sys
import threading
import time
from pathlib import Path

import pytest

rclpy = pytest.importorskip("rclpy")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ros2_ws" / "src" / "neuronav_sim"))

from neuronav.control.arm import RosArm, make_arm  # noqa: E402
from neuronav_sim.arm_sim_node import ArmSimNode  # noqa: E402
from neuronav_sim.kinematics import joint_to_servo, servo_to_joint  # noqa: E402


@pytest.fixture
def sim_node(monkeypatch):
    monkeypatch.setenv("ROS_DOMAIN_ID", "91")
    rclpy.init()
    node = ArmSimNode()
    ex = rclpy.executors.SingleThreadedExecutor()
    ex.add_node(node)
    t = threading.Thread(target=ex.spin, daemon=True)
    t.start()
    yield node
    ex.shutdown()
    node.destroy_node()
    rclpy.try_shutdown()


def test_kinematics_roundtrip():
    for name, deg in [("base", 20), ("base", 160), ("lift", 30), ("grip", 100)]:
        assert joint_to_servo(name, servo_to_joint(name, deg)) == deg


def test_make_arm_dispatch():
    assert isinstance(make_arm("ros2://"), RosArm)
    assert make_arm("ros2://robot1").prefix == "/robot1"


def test_rosarm_drives_sim(sim_node):
    async def scenario():
        arm = RosArm("ros2://")
        await arm.connect()
        for _ in range(3):
            await arm.send("right")
        await asyncio.sleep(0.4)            # 9 deg at 1 deg / 15 ms
        s = await arm.send("hb")
        assert s.base == 99 and s.connected
        await arm.send("estop")
        await arm.send("left")
        await asyncio.sleep(0.2)
        s = await arm.send("hb")
        assert s.estopped and s.base == 99   # motion refused while latched
        await arm.send("rearm")
        await arm.close()
        return sim_node

    node = asyncio.run(scenario())
    time.sleep(1.2)                          # watchdog: silence -> STALE, targets held
    assert not node.alive()
    assert node.joints["base"].target == node.joints["base"].pos
