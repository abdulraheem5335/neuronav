import { useEffect, useState } from "react";
import { api, getToken, setToken, type Settings } from "../lib/api";

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [token, setTok] = useState(getToken());
  const [msg, setMsg] = useState("");
  useEffect(() => { api.settings().then(setS); }, []);
  if (!s) return null;
  const num = (k: keyof Settings) => (
    <label className="block text-sm">{k}
      <input type="number" className="input mt-1 w-full" value={s[k] as number}
        onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
    </label>
  );
  const save = async () => {
    setToken(token);
    try { await api.saveSettings(s); setMsg("saved"); } catch (e) { setMsg(String((e as Error).message)); }
  };
  return (
    <div className="grid max-w-4xl gap-4 md:grid-cols-2">
      <div className="card space-y-3">
        <div className="label">Arm connection</div>
        <label className="block text-sm">ESP32 WebSocket address
          <input className="input mt-1 w-full" placeholder="ws://192.168.4.1:81" value={s.arm_uri ?? ""}
            onChange={(e) => setS({ ...s, arm_uri: e.target.value || null })} />
        </label>
        <label className="block text-sm">Gazebo simulation (ROS 2 namespace)
          <input className="input mt-1 w-full" placeholder="ros2://" value={s.ros_uri ?? "ros2://"}
            onChange={(e) => setS({ ...s, ros_uri: e.target.value || "ros2://" })} />
          <span className="mt-1 block text-xs text-slate-500">Start it with <code>ros2 launch neuronav_sim sim.launch.py</code> and run the server from a ROS-sourced shell.</span>
        </label>
        <div className="grid grid-cols-2 gap-2">{num("step")}{num("target_tolerance")}</div>
        <div className="label pt-2">Joint limits (must match firmware)</div>
        <div className="grid grid-cols-2 gap-2">{num("base_min")}{num("base_max")}{num("arm_min")}{num("arm_max")}</div>
        <label className="block text-sm">Operator token (only if the server sets NEURONAV_TOKEN)
          <input className="input mt-1 w-full" type="password" value={token} onChange={(e) => setTok(e.target.value)} />
        </label>
      </div>
      <div className="card space-y-2">
        <div className="label">Targets (navigation goals)</div>
        {s.targets.map((t, i) => (
          <div key={i} className="flex items-center gap-2 text-sm">
            <input className="input w-12" value={t.name} onChange={(e) => { const ts = [...s.targets]; ts[i] = { ...t, name: e.target.value }; setS({ ...s, targets: ts }); }} />
            base<input type="number" className="input w-20" value={t.base} onChange={(e) => { const ts = [...s.targets]; ts[i] = { ...t, base: Number(e.target.value) }; setS({ ...s, targets: ts }); }} />
            lift<input type="number" className="input w-20" value={t.arm} onChange={(e) => { const ts = [...s.targets]; ts[i] = { ...t, arm: Number(e.target.value) }; setS({ ...s, targets: ts }); }} />
            <button className="btn bg-slate-800 hover:bg-slate-700" onClick={() => setS({ ...s, targets: s.targets.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button className="btn bg-slate-800 hover:bg-slate-700"
          onClick={() => setS({ ...s, targets: [...s.targets, { name: String.fromCharCode(65 + s.targets.length), base: 90, arm: 90 }] })}>
          + add target
        </button>
        <p className="text-xs text-slate-400">Tip: jog the arm with the keyboard controller, read the angles from its status reply, and enter them here.</p>
      </div>
      <div className="md:col-span-2 flex items-center gap-3">
        <button className="btn bg-emerald-600 hover:bg-emerald-500" onClick={save}>Save settings</button>
        <span className="text-sm text-slate-300">{msg}</span>
      </div>
    </div>
  );
}
