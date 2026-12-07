"""Real-time closed loop: source -> causal preprocessing -> (EA) -> model + MC-Dropout -> gate -> arm.

The browser is never in this loop. Events are pushed to `emit` (the web server broadcasts them);
if nobody listens, the loop behaves the same. E-STOP halts streaming and latches the arm.
"""
from __future__ import annotations

import asyncio
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Awaitable, Callable

import numpy as np
import torch

from neuronav.control.arm import ArmLimits, RealArm, RosArm, SimArm, make_arm
from neuronav.control.mapper import (CLASS_NAMES, CLASS_TO_COMMAND, COMMAND_TO_CLASS, DEFAULT_TARGETS,
                                     Target, needed_command)
from neuronav.models.registry import build_model
from neuronav.preprocessing.alignment import ea_apply
from neuronav.preprocessing.filters import PreprocessConfig, Preprocessor
from neuronav.streaming.sources import Chunk, IntentReplaySource, ReplaySource
from neuronav.uncertainty.gate import CommandGate, GateConfig
from neuronav.uncertainty.mc_dropout import mc_logits, summarize

Emit = Callable[[dict], Awaitable[None]]


@dataclass
class LoadedModel:
    model: torch.nn.Module
    n_channels: int
    n_samples: int
    fs: float
    temperature: float
    ea_ref: np.ndarray | None
    meta: dict

    @classmethod
    def load(cls, path: str | Path) -> "LoadedModel":
        ck = torch.load(path, map_location="cpu", weights_only=False)
        m = build_model(ck["model"], ck["n_channels"], ck["n_samples"], 4, ck["fs"], **ck["model_hp"])
        m.load_state_dict(ck["state_dict"])
        m.eval()
        meta = {k: ck[k] for k in ("model", "protocol", "subject", "temperature")}
        meta["path"] = str(path)
        return cls(m, ck["n_channels"], ck["n_samples"], ck["fs"], ck["temperature"], ck.get("ea_ref"), meta)


@dataclass
class SessionConfig:
    source: str = "intent"            # intent | replay
    subject: int = 1
    session: str = "E"
    speed: float = 1.0                # 1.0 = real time; 0 = as fast as possible (offline eval)
    hop_s: float = 0.2
    mc_passes: int = 30
    gate: GateConfig = field(default_factory=GateConfig)
    targets: list[Target] = field(default_factory=lambda: list(DEFAULT_TARGETS))
    target_tolerance: int = 6
    dwell_s: float = 2.0
    target_timeout_s: float = 90.0
    arm_uri: str | None = None        # ws://192.168.4.1:81 (ESP32) | ros2:// (Gazebo) | None = twin only
    seed: int = 0
    max_targets: int | None = None


class LivePipeline:
    def __init__(self, model: LoadedModel, cfg: SessionConfig, emit: Emit | None = None,
                 limits: ArmLimits | None = None):
        self.m = model
        self.cfg = cfg
        self.emit = emit or self._noop
        self.limits = limits or ArmLimits()
        self.pre = Preprocessor(PreprocessConfig(fs=model.fs))
        self.gate = CommandGate(cfg.gate)
        self.twin = SimArm(self.limits)
        self.real: RealArm | RosArm | None = None
        self.buf = np.zeros((model.n_channels, model.n_samples), np.float32)
        self.filled = 0
        self.since_hop = 0
        self.hop = int(round(cfg.hop_s * model.fs))
        self.running = False
        self.estopped = False
        self.events: list[dict] = []        # session log (persisted by the server)
        self.task_log: list[dict] = []
        self._eeg_decim = 2

    @staticmethod
    async def _noop(_msg: dict) -> None:
        return None

    # ---------- arm ----------
    async def connect_arm(self) -> None:
        if self.cfg.arm_uri:
            self.real = make_arm(self.cfg.arm_uri)
            try:
                await self.real.connect()
            except Exception as e:  # keep running on the twin; the UI shows the arm as offline
                await self.emit({"type": "log", "level": "warn", "msg": f"arm connect failed: {e}"})

    def arm_state(self):
        if self.real is not None and self.real.state.connected:
            return self.real.state
        return self.twin.state

    async def send_command(self, cmd: str) -> None:
        await self.twin.send(cmd)
        if self.real is not None:
            await self.real.send(cmd)
        await self.emit({"type": "arm", "twin": self.twin.state.to_dict(),
                         "real": self.real.state.to_dict() if self.real else None})

    async def estop(self) -> None:
        self.estopped = True
        self.running = False
        await self.send_command("estop")
        await self.emit({"type": "status", "state": "ESTOP"})

    async def rearm(self) -> None:
        self.estopped = False
        await self.send_command("rearm")
        await self.emit({"type": "status", "state": "idle"})

    # ---------- signal path ----------
    def _push(self, chunk: Chunk) -> list[np.ndarray]:
        """Preprocess a chunk, append to the ring buffer, return windows due for classification."""
        if chunk.reset:
            self.pre.reset()
        if chunk.state is not None:
            self.pre.set_state(chunk.state)
            self.filled = 0
            self.since_hop = 0
        y, _ = self.pre.process(chunk.data)
        self._last_processed = y
        windows = []
        n = self.buf.shape[1]
        k = y.shape[1]
        self.buf = np.concatenate([self.buf, y], axis=1)[:, -n:]
        self.filled = min(n, self.filled + k)
        self.since_hop += k
        if self.filled >= n and self.since_hop >= self.hop:
            self.since_hop = 0
            windows.append(self.buf.copy())
        return windows

    def classify(self, window: np.ndarray) -> dict:
        x = window[None]
        if self.m.ea_ref is not None:
            x = ea_apply(x, self.m.ea_ref)
        t0 = time.perf_counter()
        s = summarize(mc_logits(self.m.model, x, passes=self.cfg.mc_passes), self.m.temperature)
        return {"probs": s["probs"][0], "entropy": float(s["entropy"][0]),
                "mutual_info": float(s["mutual_info"][0]), "latency_ms": (time.perf_counter() - t0) * 1000}

    async def _handle_chunk(self, chunk: Chunk, intended: int | None) -> dict | None:
        """Returns the gate decision dict if a window was classified."""
        windows = self._push(chunk)
        y = self._last_processed[:, ::self._eeg_decim]
        await self.emit({"type": "eeg", "t": chunk.t, "fs": self.m.fs / self._eeg_decim,
                         "data": np.round(y, 3).tolist(), "label": chunk.label, "in_mi": chunk.in_mi})
        decision = None
        for w in windows:
            r = await asyncio.to_thread(self.classify, w)
            t = chunk.t + chunk.data.shape[1] / self.m.fs
            d = self.gate.update(r["probs"], r["entropy"], t)
            cmd = CLASS_TO_COMMAND[d.cls] if d.issued else "stop"
            decision = {"type": "prediction", "t": t, "probs": r["probs"].round(4).tolist(),
                        "entropy": round(r["entropy"], 4), "mutual_info": round(r["mutual_info"], 4),
                        "latency_ms": round(r["latency_ms"], 2), "cls": d.cls, "cls_name": CLASS_NAMES[d.cls],
                        "issued": d.issued, "reason": d.reason, "command": cmd,
                        "true_cls": chunk.label, "intended_cls": intended}
            if d.issued and not self.estopped:
                await self.send_command(cmd)
            self.events.append(decision)
            await self.emit(decision)
        return decision

    async def _pace(self, wall0: float, stream_t: float) -> None:
        if self.cfg.speed > 0:
            delay = wall0 + stream_t / self.cfg.speed - time.perf_counter()
            if delay > 0:
                await asyncio.sleep(delay)
        else:
            await asyncio.sleep(0)

    # ---------- modes ----------
    async def run(self) -> dict:
        self.running = True
        await self.connect_arm()
        await self.emit({"type": "status", "state": "running", "config": _jsonable(self.cfg),
                         "model": self.m.meta})
        try:
            if self.cfg.source == "replay":
                await self._run_replay()
            else:
                await self._run_intent()
        finally:
            self.running = False
            if self.real is not None:
                await self.real.close()
            summary = self.summary()
            await self.emit({"type": "status", "state": "ESTOP" if self.estopped else "stopped",
                             "summary": summary})
        return summary

    async def _run_replay(self) -> None:
        src = ReplaySource(self.cfg.subject, self.cfg.session)
        wall0 = time.perf_counter()
        for ch in src.stream():
            if not self.running:
                break
            await self._handle_chunk(ch, None)
            await self._pace(wall0, ch.t + ch.data.shape[1] / src.fs)

    async def _run_intent(self) -> None:
        src = IntentReplaySource(self.cfg.subject, self.cfg.session, seed=self.cfg.seed,
                                 preprocess_cfg=self.pre.cfg)
        wall0 = time.perf_counter()
        targets = self.cfg.targets[: self.cfg.max_targets] if self.cfg.max_targets else self.cfg.targets
        for ti, target in enumerate(targets):
            rec = {"target": target.name, "index": ti, "start_t": src.t, "issued": 0, "wrong": 0,
                   "withheld": 0, "trials": 0, "success": False}
            await self.emit({"type": "task", "event": "target", "target": asdict(target), "index": ti})
            dwell_start = None
            while self.running:
                state = self.arm_state()
                need = needed_command(state, target, self.cfg.target_tolerance)
                if need is None:
                    dwell_start = src.t if dwell_start is None else dwell_start
                    if src.t - dwell_start >= self.cfg.dwell_s:
                        rec["success"] = True
                        break
                else:
                    dwell_start = None
                if src.t - rec["start_t"] > self.cfg.target_timeout_s:
                    break
                # while dwelling on target the simulated user rests: stream a trial of the last
                # needed class is not meaningful, so we stream nothing and just advance the clock
                if need is None:
                    src.t += self.cfg.hop_s
                    await self._pace(wall0, src.t)
                    continue
                cls = COMMAND_TO_CLASS[need]
                _, chunks = src.stream_trial(cls)
                rec["trials"] += 1
                for ch in chunks:
                    if not self.running:
                        break
                    d = await self._handle_chunk(ch, cls)
                    if d is not None:
                        if d["issued"]:
                            rec["issued"] += 1
                            rec["wrong"] += int(d["command"] != need)
                        else:
                            rec["withheld"] += 1
                    await self._pace(wall0, src.t)
                    if needed_command(self.arm_state(), target, self.cfg.target_tolerance) != need:
                        break  # intent changed (reached axis or overshot): user switches task
            rec["time_s"] = round(src.t - rec["start_t"], 2)
            self.task_log.append(rec)
            await self.emit({"type": "task", "event": "result", **rec})
            if not self.running:
                break

    def summary(self) -> dict:
        preds = self.events
        out: dict = {"windows": len(preds), "issued": sum(p["issued"] for p in preds)}
        if preds:
            out["latency_ms_median"] = float(np.median([p["latency_ms"] for p in preds]))
            out["latency_ms_p95"] = float(np.percentile([p["latency_ms"] for p in preds], 95))
            labelled = [p for p in preds if p["true_cls"] is not None]
            if labelled:
                out["window_accuracy"] = float(np.mean([p["cls"] == p["true_cls"] for p in labelled]))
                iss = [p for p in labelled if p["issued"]]
                out["issued_accuracy"] = float(np.mean([p["cls"] == p["true_cls"] for p in iss])) if iss else None
        if self.task_log:
            out["targets"] = len(self.task_log)
            out["success_rate"] = float(np.mean([r["success"] for r in self.task_log]))
            ok = [r["time_s"] for r in self.task_log if r["success"]]
            out["median_time_to_target_s"] = float(np.median(ok)) if ok else None
            out["wrong_moves"] = int(sum(r["wrong"] for r in self.task_log))
            out["issued_moves"] = int(sum(r["issued"] for r in self.task_log))
            out["withheld_windows"] = int(sum(r["withheld"] for r in self.task_log))
            out["task_log"] = self.task_log
        return out


def _jsonable(o):
    if hasattr(o, "__dataclass_fields__"):
        return {k: _jsonable(v) for k, v in asdict(o).items()}
    if isinstance(o, dict):
        return {k: _jsonable(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_jsonable(v) for v in o]
    return o
