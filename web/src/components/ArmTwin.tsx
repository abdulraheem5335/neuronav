import type { Target } from "../lib/api";
import type { ArmState } from "../lib/stream";

/**
 * Digital twin, top-down workspace view.
 * Angle around the base = base servo (20–160°); distance from the base = reach, derived from the
 * lift servo (lower arm = longer reach). Targets are the navigation goals of the task.
 */
export default function ArmTwin({ twin, real, targets, active, tolerance, limits }: {
  twin: ArmState | null; real: ArmState | null; targets: Target[]; active: Target | null;
  tolerance: number; limits: { base_min: number; base_max: number; arm_min: number; arm_max: number };
}) {
  const W = 420, H = 250, cx = W / 2, cy = H - 20, R0 = 50, R1 = 210;
  const reach = (arm: number) => R0 + ((limits.arm_max - arm) / (limits.arm_max - limits.arm_min)) * (R1 - R0);
  // base 0° points right on screen, 180° left (servo angle increases with "right" command = clockwise)
  const pos = (base: number, arm: number) => {
    const a = ((180 - base) * Math.PI) / 180;
    const r = reach(arm);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  };
  const arc = (r: number) => {
    const [x0, y0] = [cx + r * Math.cos(((180 - limits.base_min) * Math.PI) / 180), cy - r * Math.sin(((180 - limits.base_min) * Math.PI) / 180)];
    const [x1, y1] = [cx + r * Math.cos(((180 - limits.base_max) * Math.PI) / 180), cy - r * Math.sin(((180 - limits.base_max) * Math.PI) / 180)];
    return `M ${x0} ${y0} A ${r} ${r} 0 0 0 ${x1} ${y1}`;
  };
  const arm = (s: ArmState, color: string, dashed = false) => {
    const [x, y] = pos(s.base, s.arm);
    return (
      <g>
        <line x1={cx} y1={cy} x2={x} y2={y} stroke={color} strokeWidth={6} strokeLinecap="round" strokeDasharray={dashed ? "6 5" : undefined} opacity={dashed ? 0.6 : 1} />
        <circle cx={x} cy={y} r={7} fill={color} />
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      <path d={arc(R0)} stroke="#334155" fill="none" />
      <path d={arc(R1)} stroke="#334155" fill="none" />
      <path d={arc((R0 + R1) / 2)} stroke="#1e293b" fill="none" strokeDasharray="3 4" />
      {targets.map((t) => {
        const [x, y] = pos(t.base, t.arm);
        const on = active?.name === t.name;
        return (
          <g key={t.name}>
            <circle cx={x} cy={y} r={on ? 18 : 12} fill={on ? "#22c55e33" : "#33415555"} stroke={on ? "#22c55e" : "#64748b"} strokeWidth={on ? 2 : 1} />
            <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fill={on ? "#86efac" : "#94a3b8"}>{t.name}</text>
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r={10} fill="#475569" />
      {real && real.connected && arm(real, "#f8fafc")}
      {twin && arm(twin, "#38bdf8", !!(real && real.connected))}
      <text x={8} y={16} fontSize={11} fill="#94a3b8">
        twin {twin ? `base ${twin.base}° · lift ${twin.arm}°` : "–"} {real ? `| arm ${real.connected ? `base ${real.base}° · lift ${real.arm}° · ${real.rtt_ms?.toFixed(0) ?? "?"} ms` : "offline"}` : ""}
      </text>
      <text x={8} y={32} fontSize={10} fill="#64748b">tolerance ±{tolerance}° · solid white = physical arm, blue = digital twin</text>
    </svg>
  );
}
