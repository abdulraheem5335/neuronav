"""Neuronav web backend (FastAPI): REST for results/models/settings/session control, WebSocket
for the live stream. The control loop runs as an asyncio task in this process; the browser only
observes it and sends commands, so a closed or frozen tab never affects arm safety.

Run:  uvicorn neuronav.server.app:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import os
import time
from dataclasses import asdict

import numpy as np
from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from neuronav.control.arm import ArmLimits
from neuronav.control.mapper import CLASS_NAMES, DEFAULT_TARGETS, Target
from neuronav.data.bci2a import EEG_CHANNELS, ROOT, SUBJECTS
from neuronav.streaming.pipeline import LivePipeline, LoadedModel, SessionConfig
from neuronav.uncertainty.gate import GateConfig

RUNS_DIR = ROOT / "runs"
SESSIONS_DIR = RUNS_DIR / "sessions"
WEB_DIST = ROOT / "web" / "dist"
SETTINGS_FILE = ROOT / "configs" / "settings.json"
OPERATOR_TOKEN = os.environ.get("NEURONAV_TOKEN")  # set it to require a token for control endpoints



@contextlib.asynccontextmanager
async def lifespan(_app):
    yield
    if hub.pipeline is not None:  # on shutdown: stop streaming and hold the arm
        hub.pipeline.running = False
        with contextlib.suppress(Exception):
            await hub.pipeline.send_command("stop")


app = FastAPI(title="Neuronav", version="0.1.0", lifespan=lifespan)


# ---------------------------------------------------------------- state
class Hub:
    def __init__(self):
        self.clients: set[WebSocket] = set()
        self.pipeline: LivePipeline | None = None
        self.task: asyncio.Task | None = None
        self.last_status: dict = {"type": "status", "state": "idle"}
        self.last_arm: dict | None = None

    async def emit(self, msg: dict) -> None:
        if msg.get("type") == "status":
            self.last_status = msg
        elif msg.get("type") == "arm":
            self.last_arm = msg
        data = json.dumps(msg)
        dead = []
        for ws in list(self.clients):
            try:
                await asyncio.wait_for(ws.send_text(data), 0.5)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    @property
    def running(self) -> bool:
        return self.task is not None and not self.task.done()


hub = Hub()


def _check(token: str | None) -> None:
    if OPERATOR_TOKEN and token != OPERATOR_TOKEN:
        raise HTTPException(403, "operator token required")


# ---------------------------------------------------------------- settings
class Settings(BaseModel):
    arm_uri: str | None = None          # physical ESP32, e.g. ws://192.168.4.1:81
    ros_uri: str = "ros2://"            # Gazebo simulation (ros2://<namespace>)
    step: int = 3
    base_min: int = 20
    base_max: int = 160
    arm_min: int = 30
    arm_max: int = 150
    target_tolerance: int = 6
    targets: list[dict] = Field(default_factory=lambda: [asdict(t) for t in DEFAULT_TARGETS])


def load_settings() -> Settings:
    if SETTINGS_FILE.exists():
        return Settings(**json.loads(SETTINGS_FILE.read_text()))
    return Settings()


@app.get("/api/settings")
def get_settings() -> Settings:
    return load_settings()


@app.put("/api/settings")
def put_settings(s: Settings, x_operator_token: str | None = Header(None)) -> Settings:
    _check(x_operator_token)
    SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS_FILE.write_text(s.model_dump_json(indent=1))
    return s


# ---------------------------------------------------------------- results & models
def _runs() -> list[dict]:
    rows = []
    for f in sorted(RUNS_DIR.glob("*/metrics.json")):
        try:
            m = json.loads(f.read_text())
        except json.JSONDecodeError:
            continue
        cfg, test = m["config"], m["test"]
        rows.append({
            "run": f.parent.name, "model": cfg["model"], "protocol": cfg["protocol"],
            "subject": cfg["subject"], "seed": cfg["seed"], "tag": cfg.get("tag", ""),
            "accuracy": test["accuracy"], "kappa": test["kappa"], "f1_macro": test["f1_macro"],
            "ece": test["ece"], "auroc_error": test.get("auroc_error_entropy"),
            "aurc": test["risk_coverage"]["aurc"], "n_params": m.get("n_params"),
            "latency_ms": m.get("latency_ms_per_window"), "has_checkpoint": (f.parent / "model.pt").exists(),
            "tau": (m.get("gate_recommendation") or {}).get("tau"),
        })
    return rows


@app.get("/api/results")
def results() -> dict:
    rows = _runs()
    groups: dict[tuple, list] = {}
    for r in rows:
        groups.setdefault((r["model"], r["protocol"], r["tag"]), []).append(r)
    board = []
    for (model, protocol, tag), rs in sorted(groups.items()):
        def ms(key):
            v = [r[key] for r in rs if r[key] is not None]
            return (float(np.mean(v)), float(np.std(v))) if v else (None, None)
        acc, kap, ece_ = ms("accuracy"), ms("kappa"), ms("ece")
        board.append({"model": model, "protocol": protocol, "tag": tag, "runs": len(rs),
                      "subjects": sorted({r["subject"] for r in rs}),
                      "accuracy_mean": acc[0], "accuracy_std": acc[1], "kappa_mean": kap[0],
                      "kappa_std": kap[1], "ece_mean": ece_[0],
                      "latency_ms": ms("latency_ms")[0], "n_params": rs[0]["n_params"]})
    return {"leaderboard": board, "runs": rows}


@app.get("/api/results/{run}")
def result_detail(run: str) -> dict:
    p = RUNS_DIR / run / "metrics.json"
    if "/" in run or ".." in run or not p.exists():
        raise HTTPException(404)
    return json.loads(p.read_text())


@app.get("/api/models")
def models() -> list[dict]:
    return [r for r in _runs() if r["has_checkpoint"]]


@app.get("/api/meta")
def meta() -> dict:
    return {"subjects": SUBJECTS, "channels": EEG_CHANNELS, "classes": CLASS_NAMES,
            "commands": {"left hand": "left", "right hand": "right", "feet": "down", "tongue": "up"}}


REPORTS_DIR = ROOT / "reports"


@app.get("/api/showcase")
def showcase() -> dict:
    """Headline numbers for the public landing page, computed from what is on disk (never hard-coded).
    For each protocol: the best configuration by mean accuracy, plus the CSP+LDA baseline."""
    board = results()["leaderboard"]
    headline = {}
    for proto in ("within", "loso", "loso_ea"):
        for kind, pick in (("deep", lambda b: b["model"] != "csp_lda"), ("baseline", lambda b: b["model"] == "csp_lda")):
            cands = [b for b in board if b["protocol"] == proto and pick(b) and b["accuracy_mean"] is not None]
            if cands:
                best = max(cands, key=lambda b: (len(b["subjects"]), b["accuracy_mean"]))
                headline[f"{proto}_{kind}"] = {k: best[k] for k in (
                    "model", "tag", "accuracy_mean", "accuracy_std", "kappa_mean", "ece_mean", "latency_ms",
                    "n_params", "subjects")}
    gate = None
    gf = REPORTS_DIR / "gate_comparison.json"
    if gf.exists():
        with contextlib.suppress(json.JSONDecodeError):
            gate = json.loads(gf.read_text())
    figures = sorted(p.name for p in (REPORTS_DIR / "figures").glob("*.png")) if (REPORTS_DIR / "figures").exists() else []
    return {"headline": headline, "gate": gate, "figures": figures, "n_runs": sum(b["runs"] for b in board)}


@app.get("/api/figures/{name}")
def figure(name: str):
    f = REPORTS_DIR / "figures" / name
    if "/" in name or ".." in name or not name.endswith(".png") or not f.is_file():
        raise HTTPException(404)
    return FileResponse(f, media_type="image/png")


# ---------------------------------------------------------------- session control
class StartRequest(BaseModel):
    run: str                            # run directory holding model.pt
    source: str = "intent"              # intent | replay
    subject: int | None = None          # defaults to the model's test subject
    speed: float = 1.0
    max_targets: int | None = None
    arm: str = "twin"                   # twin (on-screen only) | gazebo (ROS 2 sim) | hardware (ESP32)
    use_real_arm: bool = False          # legacy alias for arm="hardware"
    gate: dict = Field(default_factory=dict)
    seed: int = 0


@app.get("/api/session")
def session_status() -> dict:
    return {"running": hub.running, "status": hub.last_status, "arm": hub.last_arm}


@app.post("/api/session/start")
async def start(req: StartRequest, x_operator_token: str | None = Header(None)) -> dict:
    _check(x_operator_token)
    if hub.pipeline is not None and hub.pipeline.estopped:
        raise HTTPException(423, "E-STOP is latched: re-arm first")
    if hub.running:
        raise HTTPException(409, "a session is already running")
    ck = RUNS_DIR / req.run / "model.pt"
    if "/" in req.run or ".." in req.run or not ck.exists():
        raise HTTPException(404, "model checkpoint not found")
    model = LoadedModel.load(ck)
    s = load_settings()
    arm = "hardware" if req.use_real_arm else req.arm
    if arm not in ("twin", "gazebo", "hardware"):
        raise HTTPException(400, "arm must be twin, gazebo or hardware")
    if arm == "hardware" and not s.arm_uri:
        raise HTTPException(400, "set the arm address in Settings first")
    arm_uri = {"twin": None, "gazebo": s.ros_uri, "hardware": s.arm_uri}[arm]
    cfg = SessionConfig(source=req.source, subject=req.subject or int(model.meta["subject"]),
                        speed=req.speed, gate=GateConfig(**req.gate), max_targets=req.max_targets,
                        targets=[Target(**t) for t in s.targets], target_tolerance=s.target_tolerance,
                        arm_uri=arm_uri, seed=req.seed)
    limits = ArmLimits(base_min=s.base_min, base_max=s.base_max, arm_min=s.arm_min,
                       arm_max=s.arm_max, step=s.step)
    hub.pipeline = LivePipeline(model, cfg, emit=hub.emit, limits=limits)
    hub.task = asyncio.create_task(_run_and_save(hub.pipeline))
    return {"started": True, "model": model.meta}


async def _run_and_save(p: LivePipeline) -> None:
    try:
        summary = await p.run()
    except Exception as e:  # surface the error in the UI, keep the server alive
        await hub.emit({"type": "log", "level": "error", "msg": f"session crashed: {e!r}"})
        await hub.emit({"type": "status", "state": "error"})
        return
    SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    out = {"time": time.strftime("%Y-%m-%d %H:%M:%S"), "model": p.m.meta,
           "config": json.loads(json.dumps(p.cfg, default=lambda o: getattr(o, "__dict__", str(o)))),
           "summary": summary}
    (SESSIONS_DIR / f"{time.strftime('%Y%m%d-%H%M%S')}.json").write_text(json.dumps(out, indent=1, default=str))


@app.post("/api/session/stop")
async def stop(x_operator_token: str | None = Header(None)) -> dict:
    _check(x_operator_token)
    if hub.pipeline is not None:
        hub.pipeline.running = False
        await hub.pipeline.send_command("stop")
    return {"stopped": True}


@app.post("/api/estop")
async def estop() -> dict:
    """Never token-protected: anyone watching must be able to stop the arm."""
    if hub.pipeline is not None:
        await hub.pipeline.estop()
    else:
        await hub.emit({"type": "status", "state": "ESTOP"})
    return {"estop": True}


@app.post("/api/rearm")
async def rearm(x_operator_token: str | None = Header(None)) -> dict:
    _check(x_operator_token)
    if hub.pipeline is not None:
        await hub.pipeline.rearm()
    else:
        await hub.emit({"type": "status", "state": "idle"})
    return {"rearmed": True}


class GateUpdate(BaseModel):
    tau: float | None = None
    eta: float | None = None
    k: int | None = None
    n: int | None = None
    refractory_s: float | None = None
    enabled: bool | None = None


@app.put("/api/gate")
async def update_gate(g: GateUpdate, x_operator_token: str | None = Header(None)) -> dict:
    _check(x_operator_token)
    if hub.pipeline is None:
        raise HTTPException(409, "no session")
    cfg = hub.pipeline.gate.cfg
    for k, v in g.model_dump(exclude_none=True).items():
        setattr(cfg, k, v)
    if cfg.k > cfg.n:
        cfg.k = cfg.n
    await hub.emit({"type": "gate", "config": asdict(cfg)})
    return asdict(cfg)


@app.get("/api/sessions")
def sessions() -> list[dict]:
    out = []
    for f in sorted(SESSIONS_DIR.glob("*.json"), reverse=True):
        d = json.loads(f.read_text())
        d["summary"].pop("task_log", None)
        out.append({"id": f.stem, **d})
    return out


# ---------------------------------------------------------------- websocket
@app.websocket("/ws/stream")
async def ws_stream(ws: WebSocket) -> None:
    await ws.accept()
    hub.clients.add(ws)
    await ws.send_text(json.dumps(hub.last_status))
    if hub.last_arm:
        await ws.send_text(json.dumps(hub.last_arm))
    try:
        while True:
            msg = json.loads(await ws.receive_text())
            if msg.get("type") == "estop":  # E-STOP also works over the socket
                await estop()
    except (WebSocketDisconnect, json.JSONDecodeError):
        pass
    finally:
        hub.clients.discard(ws)


# ---------------------------------------------------------------- frontend
if WEB_DIST.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        if path.startswith(("api/", "ws/")) or path in ("api", "ws"):
            raise HTTPException(404)
        f = WEB_DIST / path
        if path and f.is_file() and WEB_DIST in f.resolve().parents:
            return FileResponse(f)
        return FileResponse(WEB_DIST / "index.html")

