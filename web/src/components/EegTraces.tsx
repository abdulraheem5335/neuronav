import { useEffect, useRef } from "react";
import uPlot from "uplot";
import { CHANNELS, CLASS_COLORS, CLASS_NAMES } from "../lib/api";
import type { EegBuffer } from "../lib/stream";

const SPACING = 4; // standardised units between stacked channels

/** 22 stacked EEG channels drawn with uPlot (canvas). Background shading = active MI class. */
export default function EegTraces({ buffer, tick, channels = CHANNELS }: {
  buffer: React.MutableRefObject<EegBuffer>; tick: number; channels?: string[];
}) {
  const el = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const labels = useRef<number[]>([]);

  useEffect(() => {
    if (!el.current) return;
    const n = channels.length;
    const opts: uPlot.Options = {
      width: el.current.clientWidth,
      height: 420,
      legend: { show: false },
      cursor: { show: false },
      scales: { x: { time: false }, y: { range: [-SPACING, n * SPACING] } },
      axes: [
        { stroke: "#64748b", grid: { stroke: "#1e293b" }, label: "stream time (s)", labelSize: 14, size: 34 },
        {
          stroke: "#94a3b8", grid: { show: false }, size: 46,
          splits: () => channels.map((_, i) => (n - 1 - i) * SPACING),
          values: () => channels,
        },
      ],
      series: [{}, ...channels.map(() => ({ stroke: "#7dd3fc", width: 1, points: { show: false } }))],
      hooks: {
        drawClear: [(u: uPlot) => {
          // shade samples that belong to the motor-imagery period, coloured by class
          const lab = labels.current, xs = u.data[0] as number[];
          if (!xs.length) return;
          const ctx = u.ctx;
          let i = 0;
          while (i < lab.length) {
            if (lab[i] < 0) { i++; continue; }
            const c = lab[i]; let j = i;
            while (j < lab.length && lab[j] === c) j++;
            const x0 = u.valToPos(xs[i], "x", true), x1 = u.valToPos(xs[j - 1], "x", true);
            ctx.fillStyle = CLASS_COLORS[c] + "22";
            ctx.fillRect(x0, u.bbox.top, x1 - x0, u.bbox.height);
            ctx.fillStyle = CLASS_COLORS[c];
            ctx.font = `${12 * devicePixelRatio}px sans-serif`;
            ctx.fillText(CLASS_NAMES[c], x0 + 4, u.bbox.top + 14 * devicePixelRatio);
            i = j;
          }
        }],
      },
    };
    plot.current = new uPlot(opts, [[], ...channels.map(() => [])] as any, el.current);
    const ro = new ResizeObserver(() => plot.current?.setSize({ width: el.current!.clientWidth, height: 420 }));
    ro.observe(el.current);
    return () => { ro.disconnect(); plot.current?.destroy(); };
  }, [channels]);

  useEffect(() => {
    const d = buffer.current.ordered();
    labels.current = d.label;
    const n = d.ch.length;
    const ys = d.ch.map((a, i) => a.map((v) => Math.max(-SPACING / 2, Math.min(SPACING / 2, v * 0.5)) + (n - 1 - i) * SPACING));
    plot.current?.setData([d.t, ...ys] as any);
  }, [tick, buffer]);

  return <div ref={el} className="w-full" />;
}
