import asyncio

import numpy as np
import pytest
from fastapi.testclient import TestClient

from neuronav.data import bci2a
from neuronav.models.registry import build_model
from neuronav.streaming.pipeline import LivePipeline, LoadedModel, SessionConfig
from neuronav.uncertainty.gate import GateConfig

has_data = bci2a.GDF_DIR.exists() and bci2a.LABEL_DIR.exists()


def _tiny_model() -> LoadedModel:
    m = build_model("eegnet", 22, 500, 4, 250.0, dropout=0.25)
    m.eval()
    return LoadedModel(m, 22, 500, 250.0, 1.0, None, {"model": "eegnet", "protocol": "test", "subject": 1})


@pytest.mark.skipif(not has_data, reason="dataset missing")
def test_intent_session_runs_and_logs():
    events = []

    async def emit(msg):
        events.append(msg)

    cfg = SessionConfig(source="intent", subject=1, speed=0, mc_passes=2, max_targets=1,
                        target_timeout_s=8, gate=GateConfig(enabled=False))
    summary = asyncio.run(LivePipeline(_tiny_model(), cfg, emit).run())
    kinds = {e["type"] for e in events}
    assert {"eeg", "prediction", "task", "status"} <= kinds
    assert summary["targets"] == 1 and summary["windows"] > 0
    preds = [e for e in events if e["type"] == "prediction"]
    assert all(abs(sum(p["probs"]) - 1) < 1e-3 for p in preds)
    assert all(p["intended_cls"] is not None for p in preds)


def test_server_endpoints():
    from neuronav.server.app import app
    c = TestClient(app)
    assert c.get("/api/meta").json()["classes"][0] == "left hand"
    r = c.get("/api/results").json()
    assert "leaderboard" in r and "runs" in r
    assert c.get("/api/session").json()["running"] is False
    assert c.post("/api/estop").json() == {"estop": True}
    assert c.post("/api/rearm").json() == {"rearmed": True}
    assert c.get("/api/results/..%2Fetc").status_code == 404
    with c.websocket_connect("/ws/stream") as ws:
        assert ws.receive_json()["type"] == "status"
