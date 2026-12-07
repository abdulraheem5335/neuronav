import type { ReactNode } from "react";

export function Section({ id, eyebrow, title, lead, children, className = "" }: {
  id?: string; eyebrow: string; title: string; lead?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section id={id} className={`scroll-mt-20 py-20 lg:py-28 ${className}`}>
      <div className="mx-auto max-w-6xl px-6">
        <div className="max-w-3xl">
          <div className="eyebrow">{eyebrow}</div>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white lg:text-4xl">{title}</h2>
          {lead && <p className="mt-4 text-lg leading-relaxed text-slate-400">{lead}</p>}
        </div>
        <div className="mt-12">{children}</div>
      </div>
    </section>
  );
}

export function Metric({ label, value, unit, note, pending }: {
  label: string; value: string | null; unit?: string; note?: ReactNode; pending?: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">{label}</div>
      {value != null ? (
        <div className="mt-2 flex items-baseline gap-1">
          <span className="text-4xl font-semibold tabular-nums tracking-tight text-white">{value}</span>
          {unit && <span className="text-lg text-slate-400">{unit}</span>}
        </div>
      ) : (
        <div className="mt-2 text-sm text-slate-500">{pending ?? "Pending experiments"}</div>
      )}
      {note && <div className="mt-2 text-xs leading-relaxed text-slate-500">{note}</div>}
    </div>
  );
}
