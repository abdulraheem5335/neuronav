"""Run Neuronav: web app + (optionally) an auto-started closed-loop session, or a headless evaluation.

Examples
  # web app only (start sessions from the Live Console at http://127.0.0.1:8000)
  python scripts/run_live.py

  # web app + auto-start the simulated-user task with the best model for subject 3, on the real arm
  python scripts/run_live.py --start --subject 3 --arm ws://192.168.4.1:81

  # Gazebo simulation instead of the physical arm (terminal 1: ros2 launch neuronav_sim sim.launch.py)
  python scripts/run_live.py --start --subject 3 --arm ros2://

  # headless, as fast as possible: compare gate on vs off on 8 targets (no web, no hardware)
  python scripts/run_live.py --headless --subject 1 --targets 8 --compare-gate
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from neuronav.control.mapper import DEFAULT_TARGETS, Target
from neuronav.data.bci2a import ROOT
from neuronav.streaming.pipeline import LivePipeline, LoadedModel, SessionConfig
from neuronav.uncertainty.gate import GateConfig

RUNS = ROOT / "runs"


def best_run(subject: int | None, model: str = "eegnet") -> Path:
    best, best_acc = None, -1.0
    for f in RUNS.glob(f"*_{model}_*/metrics.json"):
        m = json.loads(f.read_text())
        if subject is not None and m["config"]["subject"] != subject:
            continue
        if (f.parent / "model.pt").exists() and m["test"]["accuracy"] > best_acc:
            best, best_acc = f.parent, m["test"]["accuracy"]
    if best is None:
        sys.exit(f"no trained {model} checkpoint for subject {subject}; train one with notebooks/02_train_within_subject.ipynb first")
    return best


def extended_targets(n: int) -> list[Target]:
    base = list(DEFAULT_TARGETS)
    return [base[i % len(base)] for i in range(n)]


async def headless(args, run_dir: Path) -> None:
    model = LoadedModel.load(run_dir / "model.pt")
    tau = args.tau
    if tau is None:
        rec = json.loads((run_dir / "metrics.json").read_text()).get("gate_recommendation")
        tau = rec["tau"] if rec else 0.6
    print(f"model: {run_dir.name}  tau={tau:.2f}")
    variants = [("gate ON", True), ("gate OFF", False)] if args.compare_gate else [("gate ON", True)]
    for name, enabled in variants:
        cfg = SessionConfig(source=args.source, subject=args.subject or int(model.meta["subject"]),
                            speed=1.0 if args.arm else 0, arm_uri=args.arm,  # real-time when an arm is attached
                            gate=GateConfig(enabled=enabled, tau=tau, eta=args.eta),
                            targets=extended_targets(args.targets), seed=args.seed)
        s = await LivePipeline(model, cfg).run()
        s.pop("task_log", None)
        print(f"\n== {name}")
        for k, v in s.items():
            print(f"  {k:24} {v:.3f}" if isinstance(v, float) else f"  {k:24} {v}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", help="run directory name under runs/ (default: best eegnet for --subject)")
    ap.add_argument("--subject", type=int)
    ap.add_argument("--source", default="intent", choices=["intent", "replay"])
    ap.add_argument("--arm", help="ws://192.168.4.1:81 for the ESP32 arm, ros2:// for the Gazebo simulation")
    ap.add_argument("--start", action="store_true", help="auto-start a session when the server is up")
    ap.add_argument("--headless", action="store_true")
    ap.add_argument("--compare-gate", action="store_true")
    ap.add_argument("--targets", type=int, default=4)
    ap.add_argument("--tau", type=float, default=None, help="default: threshold selected on validation")
    ap.add_argument("--eta", type=float, default=0.7)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    args = ap.parse_args()

    run_dir = RUNS / args.run if args.run else (best_run(args.subject) if (args.headless or args.start) else None)
    if args.headless:
        asyncio.run(headless(args, run_dir))
        return

    import uvicorn
    from neuronav.server import app as server

    arm_mode = "gazebo" if args.arm and args.arm.startswith("ros2://") else ("hardware" if args.arm else "twin")
    if args.arm:
        s = server.load_settings()
        if arm_mode == "gazebo":
            s.ros_uri = args.arm
        else:
            s.arm_uri = args.arm
        server.SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
        server.SETTINGS_FILE.write_text(s.model_dump_json(indent=1))
    if args.start:
        async def autostart():
            await asyncio.sleep(1.0)
            await server.start(server.StartRequest(run=run_dir.name, source=args.source, subject=args.subject,
                                                   arm=arm_mode, max_targets=args.targets), None)
        server.app.router.on_startup.append(lambda: asyncio.get_event_loop().create_task(autostart()))
    if not server.WEB_DIST.exists():
        print("note: web/dist missing - run `npm run build` in web/ to serve the website")
    print(f"Neuronav: http://{args.host}:{args.port}")
    uvicorn.run(server.app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
