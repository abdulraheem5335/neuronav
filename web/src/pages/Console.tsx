import { useEffect, useMemo, useState } from "react";
import ArmTwin from "../components/ArmTwin";
import { DecisionBanner, DecisionTimeline, GateLog, ProbBars } from "../components/Decision";
import EegTraces from "../components/EegTraces";
import EStop from "../components/EStop";
import { api, type GateConfig, type RunRow, type Settings } from "../lib/api";
import { useStream } from "../lib/stream";

const DEFAULT_GATE: GateConfig = { tau: 0.6, eta: 0.7, k: 3, n: 4, refractory_s: 0.75, enabled: true };
const PROTOCOL_LABEL: Record<string, string> = { within: "within-subject", loso: "cross-subject", loso_ea: "cross-subject + EA" };

export default function Console() {
  const [s, eeg, send] = useStream();
  const [models, setModels] = useState<RunRow[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [run, setRun] = useState("");
  const [source, setSource] = useState<"intent" | "replay">("intent");
  const [speed, setSpeed] = useState(1);
  const [arm, setArm] = useState<"twin" | "gazebo" | "hardware">("twin");
  const [maxTargets, setMaxTargets] = useState(4);
  const [gate, setGate] = useState<GateConfig>(DEFAULT_GATE);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.models().then((m) => {
      setModels(m);
      if (m.length && !run) setRun([...m].sort((a, b) => b.accuracy - a.accuracy)[0].run);
    }).catch((e) => setErr(String(e)));
    api.settings().then(setSettings).catch(() => undefined);
  }, []);
  useEffect(() => { if (s.gate) setGate(s.gate); }, [s.gate]);
  useEffect(() => { // default τ = threshold chosen on this model's validation set
    const m = models.find((x) => x.run === run);
    if (m?.tau != null && !running) setGate((g) => ({ ...g, tau: m.tau! }));
  }, [run, models]);

  const running = s.status === "running";
  const latched = s.status === "ESTOP";
  const last = s.predictions[s.predictions.length - 1];
  const act = async (f: () => Promise<unknown>) => {
    setErr("");
    try { await f(); } catch (e) { setErr(String((e as Error).message)); }
  };
  const updateGate = (patch: Partial<GateConfig>) => {
    const g = { ...gate, ...patch };
    setGate(g);
    if (running) act(() => api.gate(patch));
  };
  const stats = useMemo(() => {
    const p = s.predictions;
    const issued = p.filter((x) => x.issued);
    const ref = (x: typeof p[number]) => x.intended_cls ?? x.true_cls;
    const wrong = issued.filter((x) => ref(x) != null && ref(x) !== x.cls).length;
    const lat = p.map((x) => x.latency_ms).sort((a, b) => a - b);
    return { windows: p.length, issued: issued.length, wrong, withheld: p.length - issued.length,
      latency: lat.length ? lat[Math.floor(lat.length / 2)] : null };
  }, [s.predictions]);

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        {(!s.connected || (running && s.stalled)) && (
          <div className="rounded-lg bg-rose-700 p-2 text-center font-semibold">
            {s.connected ? "STREAM STALLED — display is not live" : "DISCONNECTED from Neuronav server — reconnecting…"}
          </div>
        )}
        <div className="card">
          <div className="mb-2 flex items-center justify-between">
            <span className="label">EEG (preprocessed, 22 ch) — shading = imagery period of the replayed trial</span>
            <span className="text-xs text-slate-500">{s.status}</span>
          </div>
          <EegTraces buffer={eeg} tick={s.tick} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card">
            <div className="label mb-2">Workspace (digital twin) — navigation goals</div>
            {settings && (
              <ArmTwin twin={s.twin} real={s.real} targets={settings.targets} active={s.target}
                tolerance={settings.target_tolerance} limits={settings} />
            )}
            <div className="mt-2 grid grid-cols-4 gap-2 text-center text-sm">
              {s.results.map((r) => (
                <div key={r.index} className={`rounded p-1 ${r.success ? "bg-emerald-900/60" : "bg-rose-900/60"}`}>
                  <div className="font-semibold">{r.target} {r.success ? "✓" : "✗"}</div>
                  <div className="text-xs text-slate-300">{r.time_s}s · {r.wrong} wrong</div>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="label mb-2">Decision timeline (bar = confidence, solid = issued, dashed line = τ)</div>
            <DecisionTimeline preds={s.predictions} gate={gate} />
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              {[["windows", stats.windows], ["issued", stats.issued], ["wrong", stats.wrong], ["withheld", stats.withheld]].map(([k, v]) => (
                <div key={k as string} className="rounded bg-slate-800 p-2">
                  <div className="text-xl font-semibold tabular-nums">{v}</div>
                  <div className="text-xs text-slate-400">{k}</div>
                </div>
              ))}
            </div>
            <div className="mt-2 text-xs text-slate-400">
              inference latency (MC-Dropout, median): {stats.latency?.toFixed(1) ?? "–"} ms
            </div>
          </div>
        </div>
        <div className="card">
          <div className="label mb-2">Gate log</div>
          <GateLog preds={s.predictions} />
        </div>
      </div>

      <div className="space-y-4">
        <EStop send={send} latched={latched} />
        {latched && (
          <button className="btn w-full bg-slate-700 hover:bg-slate-600" onClick={() => act(api.rearm)}>Re-arm (operator)</button>
        )}
        <div className="card space-y-3">
          <div className="label">Session</div>
          <label className="block text-sm">Model
            <select className="input mt-1 w-full" value={run} onChange={(e) => setRun(e.target.value)} disabled={running}>
              {models.map((m) => (
                <option key={m.run} value={m.run}>
                  {m.model} · {PROTOCOL_LABEL[m.protocol] ?? m.protocol} · S{m.subject} · acc {(m.accuracy * 100).toFixed(0)}%
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label>Source
              <select className="input mt-1 w-full" value={source} onChange={(e) => setSource(e.target.value as any)} disabled={running}>
                <option value="intent">simulated user (targets)</option>
                <option value="replay">continuous replay</option>
              </select>
            </label>
            <label>Speed
              <select className="input mt-1 w-full" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} disabled={running}>
                <option value={1}>real time</option>
                <option value={2}>2×</option>
                <option value={4}>4×</option>
              </select>
            </label>
            <label>Targets
              <input type="number" min={1} max={10} className="input mt-1 w-full" value={maxTargets}
                onChange={(e) => setMaxTargets(Number(e.target.value))} disabled={running || source !== "intent"} />
            </label>
            <label>Arm
              <select className="input mt-1 w-full" value={arm} onChange={(e) => setArm(e.target.value as typeof arm)} disabled={running}>
                <option value="twin">on-screen twin</option>
                <option value="gazebo">Gazebo (ROS 2)</option>
                <option value="hardware" disabled={!settings?.arm_uri}>ESP32 arm{settings?.arm_uri ? "" : " (set in Settings)"}</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button className="btn flex-1 bg-emerald-600 hover:bg-emerald-500" disabled={running || !run || latched}
              onClick={() => act(() => api.start({ run, source, speed, arm, max_targets: maxTargets, gate }))}>
              Start
            </button>
            <button className="btn flex-1 bg-slate-700 hover:bg-slate-600" disabled={!running} onClick={() => act(api.stop)}>Stop</button>
          </div>
          {err && <div className="text-sm text-rose-400">{err}</div>}
          {!models.length && <div className="text-sm text-amber-400">No trained model checkpoints yet. Train one with notebooks/02_train_within_subject.ipynb.</div>}
        </div>
        <div className="card">
          <div className="label mb-2">Current decision</div>
          <DecisionBanner p={last} />
          <div className="mt-3"><ProbBars p={last} gate={gate} /></div>
        </div>
        <div className="card space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="label">Uncertainty gate</span>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={gate.enabled} onChange={(e) => updateGate({ enabled: e.target.checked })} />
              {gate.enabled ? "on" : <span className="text-rose-400">OFF (argmax)</span>}
            </label>
          </div>
          {([["tau", "τ min. confidence", 0.25, 1, 0.01], ["eta", "η max. entropy", 0.1, 1, 0.01],
             ["refractory_s", "refractory (s)", 0, 3, 0.05]] as const).map(([k, label, min, max, step]) => (
            <label key={k} className="block">
              <div className="flex justify-between"><span>{label}</span><span className="tabular-nums">{gate[k].toFixed(2)}</span></div>
              <input type="range" className="w-full" min={min} max={max} step={step} value={gate[k]}
                onChange={(e) => updateGate({ [k]: Number(e.target.value) })} />
            </label>
          ))}
          <div className="flex items-center gap-2">
            agreement
            <input type="number" className="input w-14" min={1} max={gate.n} value={gate.k} onChange={(e) => updateGate({ k: Number(e.target.value) })} />
            of last
            <input type="number" className="input w-14" min={1} max={10} value={gate.n} onChange={(e) => updateGate({ n: Number(e.target.value) })} />
            windows
          </div>
        </div>
        {s.logs.length > 0 && (
          <div className="card text-xs">
            {s.logs.slice(-5).map((l, i) => <div key={i} className={l.level === "error" ? "text-rose-400" : "text-amber-300"}>{l.msg}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}
