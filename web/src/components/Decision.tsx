import { CLASS_COLORS, CLASS_COMMANDS, CLASS_NAMES, type GateConfig } from "../lib/api";
import type { Prediction } from "../lib/stream";

export function ProbBars({ p, gate }: { p: Prediction | undefined; gate: GateConfig }) {
  return (
    <div className="space-y-2">
      {CLASS_NAMES.map((name, i) => {
        const v = p?.probs[i] ?? 0;
        return (
          <div key={name}>
            <div className="flex justify-between text-sm">
              <span style={{ color: CLASS_COLORS[i] }}>{name} <span className="text-slate-500">→ {CLASS_COMMANDS[i]}</span></span>
              <span className="tabular-nums">{(v * 100).toFixed(0)}%</span>
            </div>
            <div className="relative h-3 rounded bg-slate-800">
              <div className="h-3 rounded transition-all" style={{ width: `${v * 100}%`, background: CLASS_COLORS[i] }} />
              <div className="absolute top-[-2px] h-4 w-0.5 bg-white/70" style={{ left: `${gate.tau * 100}%` }} title="τ threshold" />
            </div>
          </div>
        );
      })}
      <div className="flex justify-between pt-1 text-sm">
        <span className="text-slate-400">uncertainty (entropy)</span>
        <span className={`tabular-nums ${p && p.entropy > gate.eta ? "text-amber-400" : ""}`}>
          {p ? p.entropy.toFixed(2) : "–"} <span className="text-slate-500">/ η {gate.eta.toFixed(2)}</span>
        </span>
      </div>
    </div>
  );
}

export function DecisionBanner({ p }: { p: Prediction | undefined }) {
  if (!p) return <div className="rounded-lg bg-slate-800 p-3 text-center text-slate-400">waiting for data…</div>;
  return p.issued ? (
    <div className="rounded-lg bg-emerald-600/90 p-3 text-center text-lg font-semibold">
      ISSUED: {p.command.toUpperCase()} <span className="text-sm font-normal">({p.cls_name})</span>
    </div>
  ) : (
    <div className="rounded-lg bg-amber-500/90 p-3 text-center text-lg font-semibold text-slate-900">
      WITHHELD — HOLD <span className="text-sm font-normal">({p.reason})</span>
    </div>
  );
}

/** Timeline of the last decisions: bar height = max probability, colour = class, outline = issued. */
export function DecisionTimeline({ preds, gate }: { preds: Prediction[]; gate: GateConfig }) {
  const last = preds.slice(-120);
  const W = 600, H = 90, bw = W / 120;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      <line x1={0} x2={W} y1={H * (1 - gate.tau)} y2={H * (1 - gate.tau)} stroke="#fff" strokeOpacity={0.4} strokeDasharray="4 3" />
      {last.map((p, i) => {
        const pm = p.probs[p.cls];
        return (
          <rect key={i} x={i * bw} y={H * (1 - pm)} width={bw - 1} height={H * pm}
            fill={CLASS_COLORS[p.cls]} fillOpacity={p.issued ? 1 : 0.3}
            stroke={p.issued ? "#fff" : "none"} strokeWidth={0.6} />
        );
      })}
    </svg>
  );
}

export function GateLog({ preds }: { preds: Prediction[] }) {
  const rows = preds.filter((p) => p.issued || p.reason !== "not yet consistent").slice(-14).reverse();
  return (
    <div className="max-h-72 overflow-auto text-sm">
      <table className="w-full">
        <thead className="text-left text-slate-400">
          <tr><th>t (s)</th><th>decoded</th><th>intended</th><th>p</th><th>H</th><th>action</th></tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={i} className="border-t border-slate-800">
              <td className="tabular-nums">{p.t.toFixed(1)}</td>
              <td style={{ color: CLASS_COLORS[p.cls] }}>{p.cls_name}</td>
              <td className="text-slate-400">{p.intended_cls != null ? CLASS_NAMES[p.intended_cls] : p.true_cls != null ? CLASS_NAMES[p.true_cls] : "rest"}</td>
              <td className="tabular-nums">{p.probs[p.cls].toFixed(2)}</td>
              <td className="tabular-nums">{p.entropy.toFixed(2)}</td>
              <td className={p.issued ? (p.intended_cls != null && p.intended_cls !== p.cls ? "text-rose-400" : "text-emerald-400") : "text-amber-400"}>
                {p.issued ? p.command : `hold · ${p.reason}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
