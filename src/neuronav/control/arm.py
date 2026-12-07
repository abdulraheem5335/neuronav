"""Arm model, digital twin, and the WebSocket client for the ESP32 arm.

Protocol (firmware/neuronav_arm/neuronav_arm.ino): text commands
  left | right | up | down | home | stop | estop | rearm | hb
reply: "pos:<base>,<arm>,<grip>[,<state>]". Joint limits live in the firmware as well as here.
"""
from __future__ import annotations

import asyncio
import contextlib
import time
from dataclasses import dataclass, field

MOTION_COMMANDS = ("left", "right", "up", "down")


@dataclass
class ArmLimits:
    base_min: int = 20
    base_max: int = 160
    arm_min: int = 30
    arm_max: int = 150
    step: int = 3
    home_base: int = 90
    home_arm: int = 90


@dataclass
class ArmState:
    base: int = 90
    arm: int = 90
    grip: int = 10
    estopped: bool = False
    connected: bool = False
    rtt_ms: float | None = None
    last_update: float = field(default_factory=time.time)

    def to_dict(self) -> dict:
        return {"base": self.base, "arm": self.arm, "grip": self.grip, "estopped": self.estopped,
                "connected": self.connected, "rtt_ms": self.rtt_ms}


def apply_command(state: ArmState, cmd: str, lim: ArmLimits) -> ArmState:
    """Pure kinematics of the firmware's command semantics (used by the twin and the planner)."""
    if state.estopped and cmd not in ("rearm",):
        return state
    if cmd == "left":
        state.base = max(state.base - lim.step, lim.base_min)
    elif cmd == "right":
        state.base = min(state.base + lim.step, lim.base_max)
    elif cmd == "up":
        state.arm = min(state.arm + lim.step, lim.arm_max)
    elif cmd == "down":
        state.arm = max(state.arm - lim.step, lim.arm_min)
    elif cmd == "home":
        state.base, state.arm = lim.home_base, lim.home_arm
    elif cmd == "estop":
        state.estopped = True
    elif cmd == "rearm":
        state.estopped = False
    state.last_update = time.time()
    return state


class SimArm:
    """Digital twin: executes commands with the same semantics and limits as the firmware."""

    def __init__(self, limits: ArmLimits | None = None):
        self.limits = limits or ArmLimits()
        self.state = ArmState(base=self.limits.home_base, arm=self.limits.home_arm, connected=True)

    async def send(self, cmd: str) -> ArmState:
        apply_command(self.state, cmd, self.limits)
        return self.state

    async def close(self) -> None:
        pass


def parse_status(msg: str, state: ArmState) -> ArmState:
    if not msg.startswith("pos:"):
        return state
    parts = msg[4:].split(",")
    try:
        state.base, state.arm, state.grip = (int(p) for p in parts[:3])
    except ValueError:
        return state
    if len(parts) > 3:
        state.estopped = parts[3].strip() == "ESTOP"
    state.last_update = time.time()
    return state


class RealArm:
    """WebSocket client for the ESP32. Sends a heartbeat so the firmware watchdog stays armed;
    if this process dies or the link drops, the firmware stops accepting motion on its own."""

    def __init__(self, uri: str, heartbeat_s: float = 0.3, timeout_s: float = 1.0):
        self.uri = uri
        self.heartbeat_s = heartbeat_s
        self.timeout_s = timeout_s
        self.state = ArmState(connected=False)
        self._ws = None
        self._lock = asyncio.Lock()
        self._hb_task: asyncio.Task | None = None

    async def connect(self) -> None:
        import websockets
        self._ws = await asyncio.wait_for(websockets.connect(self.uri, open_timeout=self.timeout_s),
                                          self.timeout_s + 1)
        self.state.connected = True
        await self.send("hb")
        self._hb_task = asyncio.create_task(self._heartbeat())

    async def _heartbeat(self) -> None:
        while True:
            await asyncio.sleep(self.heartbeat_s)
            with contextlib.suppress(Exception):
                await self.send("hb")

    async def send(self, cmd: str) -> ArmState:
        if self._ws is None:
            self.state.connected = False
            return self.state
        async with self._lock:
            t0 = time.perf_counter()
            try:
                await self._ws.send(cmd)
                reply = await asyncio.wait_for(self._ws.recv(), self.timeout_s)
                self.state.rtt_ms = (time.perf_counter() - t0) * 1000
                parse_status(str(reply), self.state)
                self.state.connected = True
            except Exception:
                self.state.connected = False
        return self.state

    async def close(self) -> None:
        if self._hb_task:
            self._hb_task.cancel()
        if self._ws is not None:
            with contextlib.suppress(Exception):
                await self._ws.send("stop")
                await self._ws.close()
        self.state.connected = False


class RosArm:
    """ROS 2 client for the Gazebo arm (ros2_ws/src/neuronav_sim). Speaks the firmware protocol over
    topics: commands on /neuronav/command, replies on /neuronav/arm_status. Requires a sourced ROS 2
    environment (`source /opt/ros/<distro>/setup.bash`). URI: ros2:// or ros2://<namespace>."""

    def __init__(self, uri: str = "ros2://", heartbeat_s: float = 0.3, timeout_s: float = 3.0):
        ns = uri.removeprefix("ros2://").strip("/")
        self.prefix = f"/{ns}" if ns else ""
        self.uri = uri
        self.heartbeat_s = heartbeat_s
        self.timeout_s = timeout_s
        self.state = ArmState(connected=False)
        self._seq = 0
        self._ctx = self._node = self._pub = self._executor = None
        self._thread = None
        self._hb_task: asyncio.Task | None = None

    def _on_status(self, msg) -> None:
        parse_status(msg.data, self.state)
        self._seq += 1

    async def connect(self) -> None:
        import threading

        try:
            import rclpy
            from rclpy.executors import SingleThreadedExecutor
            from std_msgs.msg import String
        except ImportError as e:
            raise RuntimeError("rclpy not importable: source /opt/ros/<distro>/setup.bash before starting") from e
        self._String = String
        self._ctx = rclpy.Context()
        rclpy.init(context=self._ctx)
        self._node = rclpy.create_node("neuronav_bci", context=self._ctx)
        self._pub = self._node.create_publisher(String, f"{self.prefix}/neuronav/command", 10)
        self._node.create_subscription(String, f"{self.prefix}/neuronav/arm_status", self._on_status, 10)
        self._executor = SingleThreadedExecutor(context=self._ctx)
        self._executor.add_node(self._node)
        self._thread = threading.Thread(target=self._executor.spin, daemon=True)
        self._thread.start()
        t0 = time.perf_counter()
        while self._seq == 0:  # arm_sim_node publishes status at 10 Hz
            if time.perf_counter() - t0 > self.timeout_s:
                await self.close()
                raise TimeoutError(f"no status on {self.prefix}/neuronav/arm_status - is the simulation running?")
            await asyncio.sleep(0.05)
        self.state.connected = True
        await self.send("hb")
        self._hb_task = asyncio.create_task(self._heartbeat())

    async def _heartbeat(self) -> None:
        while True:
            await asyncio.sleep(self.heartbeat_s)
            with contextlib.suppress(Exception):
                await self.send("hb")

    async def send(self, cmd: str) -> ArmState:
        if self._pub is None:
            self.state.connected = False
            return self.state
        seq, t0 = self._seq, time.perf_counter()
        self._pub.publish(self._String(data=cmd))
        while self._seq == seq and time.perf_counter() - t0 < 1.0:
            await asyncio.sleep(0.005)
        self.state.connected = self._seq != seq
        if self.state.connected:
            self.state.rtt_ms = (time.perf_counter() - t0) * 1000
        return self.state

    async def close(self) -> None:
        if self._hb_task:
            self._hb_task.cancel()
        if self._pub is not None:
            with contextlib.suppress(Exception):
                self._pub.publish(self._String(data="stop"))
        if self._executor is not None:
            self._executor.shutdown(timeout_sec=1.0)
        if self._node is not None:
            self._node.destroy_node()
        if self._ctx is not None and self._ctx.ok():
            self._ctx.try_shutdown()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
        self._pub = self._node = self._executor = None
        self.state.connected = False


def make_arm(uri: str):
    """ws://host:port -> physical ESP32, ros2://[ns] -> Gazebo simulation."""
    return RosArm(uri) if uri.startswith("ros2://") else RealArm(uri)
