import { useEffect, useState } from "react";
import { COMMANDS } from "../../content";

/** Decorative hero: scrolling EEG traces, a sliding analysis window and a gate that mostly says HOLD.
 *  Purely illustrative (labelled as such); real data lives on the Live demo page. */

const W = 640;          // one period of the seamless loop
const CH = ["FC3", "C3", "Cz", "C4", "CP4", "Pz"];

function trace(seed: number): string {
  // periodic over W: integer cycle counts only, so translating by -W loops seamlessly
  const comps = [3, 7, 11, 17, 23, 31, 43].map((c, i) => ({
    c, a: 1 / (1 + i * 0.55) * (0.6 + 0.4 * Math.sin(seed * 9.1 + i)), p: seed * 1.7 + i * 2.3,
  }));
  let d = "";
  for (let x = 0; x <= 2 * W; x += 4) {
    const t = (x % W) / W;
    let y = 0;
    for (const k of comps) y += k.a * Math.sin(2 * Math.PI * k.c * t + k.p);
    // mu-rhythm burst that fades (ERD) every so often
    y += 0.9 * Math.sin(2 * Math.PI * 61 * t) * Math.max(0, Math.sin(2 * Math.PI * 2 * t + seed));
    d += `${x === 0 ? "M" : "L"}${x},${(y * 7).toFixed(1)} `;
  }
  return d;
}

const STEPS: { probs: number[]; issue: number | null }[] = [
  { probs: [0.31, 0.27, 0.22, 0.2], issue: null },
  { probs: [0.46, 0.21, 0.18, 0.15], issue: null },
  { probs: [0.78, 0.09, 0.07, 0.06], issue: 0 },
  { probs: [0.35, 0.33, 0.17, 0.15], issue: null },
  { probs: [0.12, 0.29, 0.21, 0.38], issue: null },
  { probs: [0.08, 0.1, 0.07, 0.75], issue: 3 },
  { probs: [0.26, 0.3, 0.24, 0.2], issue: null },
  { probs: [0.1, 0.81, 0.05, 0.04], issue: 1 },
];
const TAU = 0.7;

export default function HeroSignal() {
  const [paths] = useState(() => CH.map((_, i) => trace(i + 1)));
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 1600);
    return () => clearInterval(id);
  }, []);
  const cur = STEPS[step];
  const issued = cur.issue != null ? COMMANDS[cur.issue] : null;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0d1219] shadow-2xl shadow-sky-950/40">
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-slate-500">
        <span>EEG · 250 Hz · 2 s window</span>
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />illustration</span>
      </div>
      <div className="relative h-64">
        <svg viewBox={`0 0 ${W} 240`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          {paths.map((d, i) => (
            <g key={i} transform={`translate(0 ${24 + i * 38})`}>
              <path d={d} fill="none" stroke={i === 1 || i === 3 ? "#7dd3fc" : "#475569"} strokeWidth={1.2}
                className="hero-scroll" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-y-0 right-[12%] w-[34%] rounded-md border border-sky-400/40 bg-sky-400/[0.06]" />
        <div className="absolute inset-y-0 left-0 flex flex-col justify-around py-2 pl-3 text-[10px] font-medium text-slate-500">
          {CH.map((c) => <span key={c}>{c}</span>)}
        </div>
      </div>
      <div className="grid grid-cols-[1fr_auto] items-center gap-4 border-t border-white/5 px-4 py-3">
        <div className="space-y-1.5">
          {COMMANDS.map((c, i) => (
            <div key={c.imagery} className="flex items-center gap-2 text-[11px] text-slate-400">
              <span className="w-16 shrink-0">{c.imagery}</span>
              <div className="relative h-1.5 flex-1 rounded-full bg-white/5">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${cur.probs[i] * 100}%`, background: c.color }} />
                <div className="absolute inset-y-[-3px] w-px bg-white/40" style={{ left: `${TAU * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className={`w-32 rounded-lg border px-3 py-2 text-center transition-colors duration-500 ${issued ? "border-emerald-400/50 bg-emerald-400/10" : "border-white/10 bg-white/[0.03]"}`}>
          <div className="text-[10px] uppercase tracking-[0.14em] text-slate-500">gate</div>
          <div className={`text-sm font-semibold ${issued ? "text-emerald-300" : "text-slate-300"}`}>{issued ? issued.command : "HOLD"}</div>
        </div>
      </div>
    </div>
  );
}
