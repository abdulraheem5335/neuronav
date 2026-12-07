import { CLASS_NAMES } from "../lib/api";

/** Small dependency-free SVG charts for the Results page. */

export function LineChart({ series, xLabel, yLabel, diagonal = false, yMin = 0, yMax = 1 }: {
  series: { name: string; color: string; x: number[]; y: (number | null)[] }[];
  xLabel: string; yLabel: string; diagonal?: boolean; yMin?: number; yMax?: number;
}) {
  const W = 360, H = 240, m = { l: 44, r: 10, t: 10, b: 36 };
  const sx = (x: number) => m.l + x * (W - m.l - m.r);
  const sy = (y: number) => H - m.b - ((y - yMin) / (yMax - yMin)) * (H - m.t - m.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={sx(0)} x2={sx(1)} y1={sy(yMin + t * (yMax - yMin))} y2={sy(yMin + t * (yMax - yMin))} stroke="#1e293b" />
          <text x={m.l - 6} y={sy(yMin + t * (yMax - yMin)) + 4} fontSize={10} textAnchor="end" fill="#94a3b8">{(yMin + t * (yMax - yMin)).toFixed(2)}</text>
          <text x={sx(t)} y={H - m.b + 14} fontSize={10} textAnchor="middle" fill="#94a3b8">{t}</text>
        </g>
      ))}
      {diagonal && <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} stroke="#64748b" strokeDasharray="4 3" />}
      {series.map((s) => {
        const pts = s.x.map((x, i) => (s.y[i] == null ? null : `${sx(x)},${sy(s.y[i]!)}`)).filter(Boolean);
        return <polyline key={s.name} points={pts.join(" ")} fill="none" stroke={s.color} strokeWidth={2} />;
      })}
      <text x={(W + m.l) / 2} y={H - 4} fontSize={11} textAnchor="middle" fill="#cbd5e1">{xLabel}</text>
      <text x={12} y={H / 2} fontSize={11} textAnchor="middle" fill="#cbd5e1" transform={`rotate(-90 12 ${H / 2})`}>{yLabel}</text>
      {series.map((s, i) => (
        <text key={s.name} x={sx(0.02)} y={m.t + 12 + i * 13} fontSize={10} fill={s.color}>{s.name}</text>
      ))}
    </svg>
  );
}

export function ConfusionMatrix({ m }: { m: number[][] }) {
  const total = m.map((r) => r.reduce((a, b) => a + b, 0));
  const C = 64;
  return (
    <svg viewBox={`0 0 ${C * 4 + 90} ${C * 4 + 60}`} className="w-full max-w-sm">
      {m.map((row, i) => row.map((v, j) => {
        const f = total[i] ? v / total[i] : 0;
        return (
          <g key={`${i}-${j}`}>
            <rect x={90 + j * C} y={10 + i * C} width={C - 2} height={C - 2} fill={i === j ? "#10b981" : "#f43f5e"} fillOpacity={0.08 + f * 0.9} />
            <text x={90 + j * C + C / 2} y={10 + i * C + C / 2 + 4} textAnchor="middle" fontSize={13} fill="#f8fafc">{(f * 100).toFixed(0)}%</text>
          </g>
        );
      }))}
      {CLASS_NAMES.map((n, i) => (
        <g key={n}>
          <text x={84} y={10 + i * C + C / 2 + 4} textAnchor="end" fontSize={11} fill="#cbd5e1">{n}</text>
          <text x={90 + i * C + C / 2} y={C * 4 + 26} textAnchor="middle" fontSize={11} fill="#cbd5e1">{n}</text>
        </g>
      ))}
      <text x={90 + 2 * C} y={C * 4 + 50} textAnchor="middle" fontSize={11} fill="#94a3b8">predicted</text>
    </svg>
  );
}

export function SubjectBars({ groups, subjects }: {
  groups: { name: string; color: string; values: Record<number, number> }[]; subjects: number[];
}) {
  const W = 640, H = 220, m = { l: 36, b: 26, t: 10 };
  const gw = (W - m.l) / subjects.length, bw = (gw - 8) / Math.max(1, groups.length);
  const sy = (v: number) => H - m.b - v * (H - m.b - m.t);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <g key={t}>
          <line x1={m.l} x2={W} y1={sy(t)} y2={sy(t)} stroke={t === 0.25 ? "#64748b" : "#1e293b"} strokeDasharray={t === 0.25 ? "4 3" : undefined} />
          <text x={m.l - 4} y={sy(t) + 4} fontSize={10} textAnchor="end" fill="#94a3b8">{t}</text>
        </g>
      ))}
      {subjects.map((s, i) => (
        <g key={s}>
          {groups.map((g, k) => g.values[s] != null && (
            <rect key={g.name} x={m.l + i * gw + 4 + k * bw} y={sy(g.values[s])} width={bw - 1} height={sy(0) - sy(g.values[s])} fill={g.color}>
              <title>{`${g.name} S${s}: ${(g.values[s] * 100).toFixed(1)}%`}</title>
            </rect>
          ))}
          <text x={m.l + i * gw + gw / 2} y={H - 8} fontSize={11} textAnchor="middle" fill="#cbd5e1">S{s}</text>
        </g>
      ))}
    </svg>
  );
}
