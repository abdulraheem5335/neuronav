import { useEffect, useMemo, useState } from "react";
import { ConfusionMatrix, LineChart, SubjectBars } from "../components/Charts";
import { api, type BoardRow, type RunRow } from "../lib/api";

const PALETTE = ["#38bdf8", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb923c"];
const PROTOCOLS: Record<string, string> = {
  within: "Within-subject (T → E session)",
  loso: "Cross-subject (leave-one-subject-out)",
  loso_ea: "Cross-subject + Euclidean Alignment",
};
const pct = (v: number | null | undefined) => (v == null ? "–" : `${(v * 100).toFixed(1)}`);

export default function Results() {
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [sel, setSel] = useState<string>("");
  const [detail, setDetail] = useState<any>(null);

  useEffect(() => { api.results().then((r) => { setBoard(r.leaderboard); setRuns(r.runs); }); }, []);
  useEffect(() => { if (sel) api.run(sel).then(setDetail); }, [sel]);

  const subjects = useMemo(() => [...new Set(runs.map((r) => r.subject))].sort((a, b) => a - b), [runs]);
  const groups = useMemo(() => board.map((b, i) => {
    const values: Record<number, number> = {};
    for (const s of subjects) {
      const rs = runs.filter((r) => r.model === b.model && r.protocol === b.protocol && r.tag === b.tag && r.subject === s);
      if (rs.length) values[s] = rs.reduce((a, r) => a + r.accuracy, 0) / rs.length;
    }
    return { name: `${b.model} · ${b.protocol}${b.tag ? ` · ${b.tag}` : ""}`, color: PALETTE[i % PALETTE.length], values };
  }), [board, runs, subjects]);

  const t = detail?.test;
  return (
    <div className="space-y-4">
      <div className="card">
        <div className="label mb-1">Leaderboard — BCI Competition IV 2a, 4 classes (chance = 25%), test = held-out session E</div>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400">
            <tr><th>Model</th><th>Protocol</th><th>Subjects</th><th>Accuracy %</th><th>κ</th><th>ECE</th><th>Params</th><th>Latency (ms, MC×30)</th></tr>
          </thead>
          <tbody>
            {board.map((b, i) => (
              <tr key={i} className="border-t border-slate-800">
                <td><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />{b.model}{b.tag && <span className="text-slate-500"> · {b.tag}</span>}</td>
                <td>{PROTOCOLS[b.protocol] ?? b.protocol}</td>
                <td>{b.subjects.length}</td>
                <td className="tabular-nums">{pct(b.accuracy_mean)} ± {pct(b.accuracy_std)}</td>
                <td className="tabular-nums">{b.kappa_mean.toFixed(3)}</td>
                <td className="tabular-nums">{b.ece_mean.toFixed(3)}</td>
                <td className="tabular-nums">{b.n_params ?? "–"}</td>
                <td className="tabular-nums">{b.latency_ms?.toFixed(1) ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!board.length && <div className="text-slate-400">No runs yet.</div>}
      </div>

      <div className="card">
        <div className="label mb-2">Accuracy per subject (dashed line = chance)</div>
        <SubjectBars groups={groups} subjects={subjects} />
        <div className="mt-1 flex flex-wrap gap-4 text-xs">
          {groups.map((g) => <span key={g.name} style={{ color: g.color }}>■ {g.name}</span>)}
        </div>
      </div>

      <div className="card">
        <div className="mb-2 flex items-center gap-3">
          <span className="label">Run detail</span>
          <select className="input" value={sel} onChange={(e) => setSel(e.target.value)}>
            <option value="">select a run…</option>
            {runs.map((r) => (
              <option key={r.run} value={r.run}>{r.model} · {r.protocol} · S{r.subject} · seed {r.seed} · {pct(r.accuracy)}%</option>
            ))}
          </select>
        </div>
        {t && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div>
              <div className="mb-1 text-sm text-slate-300">Confusion matrix (rows = true class)</div>
              <ConfusionMatrix m={t.confusion} />
              <div className="mt-2 text-sm text-slate-300">
                acc {pct(t.accuracy)}% · κ {t.kappa.toFixed(3)} · F1 {t.f1_macro.toFixed(3)}
              </div>
            </div>
            <div>
              <div className="mb-1 text-sm text-slate-300">Risk–coverage: accept the most certain first</div>
              <LineChart xLabel="coverage (fraction of windows accepted)" yLabel="accuracy of accepted" yMin={0.25}
                series={[
                  { name: "MC-Dropout + T", color: "#38bdf8", x: t.risk_coverage.coverage, y: t.risk_coverage.accuracy },
                  ...(detail.test_deterministic ? [{ name: "softmax only", color: "#94a3b8", x: detail.test_deterministic.risk_coverage.coverage, y: detail.test_deterministic.risk_coverage.accuracy }] : []),
                ]} />
            </div>
            <div>
              <div className="mb-1 text-sm text-slate-300">Reliability (ECE {t.ece.toFixed(3)}; diagonal = perfect calibration)</div>
              <LineChart xLabel="confidence" yLabel="accuracy" diagonal
                series={[
                  { name: "MC-Dropout + T", color: "#38bdf8", x: t.reliability.confidence.map((c: number | null, i: number) => c ?? t.reliability.bin_center[i]), y: t.reliability.accuracy },
                  ...(detail.test_deterministic ? [{ name: "softmax only", color: "#94a3b8", x: detail.test_deterministic.reliability.confidence.map((c: number | null, i: number) => c ?? detail.test_deterministic.reliability.bin_center[i]), y: detail.test_deterministic.reliability.accuracy }] : []),
                ]} />
            </div>
            {t.entropy_rejected_vs_clean && (
              <div className="text-sm text-slate-300 lg:col-span-3">
                Uncertainty on expert-rejected (artifact) trials vs. clean trials: entropy {t.entropy_rejected_vs_clean[0].toFixed(3)} vs {t.entropy_rejected_vs_clean[1].toFixed(3)};
                accuracy {pct(t.accuracy_rejected_vs_clean[0])}% vs {pct(t.accuracy_rejected_vs_clean[1])}%.
                {t.auroc_error_entropy != null && <> Error-detection AUROC of entropy: {t.auroc_error_entropy.toFixed(3)}.</>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
