import { useEffect, useState } from "react";

export type Headline = {
  model: string; tag: string; accuracy_mean: number; accuracy_std: number; kappa_mean: number;
  ece_mean: number; latency_ms: number | null; n_params: number | null; subjects: number[];
};
export type GateRun = {
  success_rate?: number; issued_moves?: number; wrong_moves?: number; issued_accuracy?: number;
  median_time_to_target_s?: number | null; latency_ms_median?: number;
};
export type Showcase = {
  headline: Partial<Record<"within_deep" | "within_baseline" | "loso_deep" | "loso_baseline" | "loso_ea_deep" | "loso_ea_baseline", Headline>>;
  gate: { run: string; subject: number; tau: number; results: Record<string, GateRun> } | null;
  figures: string[];
  n_runs: number;
};

export function useShowcase(): { data: Showcase | null; offline: boolean } {
  const [data, setData] = useState<Showcase | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    fetch("/api/showcase").then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setData).catch(() => setOffline(true));
  }, []);
  return { data, offline };
}

export const pct = (v: number | null | undefined, d = 1) => (v == null ? null : (v * 100).toFixed(d));
