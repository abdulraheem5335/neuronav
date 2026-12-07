export type GateConfig = {
  tau: number; eta: number; k: number; n: number; refractory_s: number; enabled: boolean;
};

export type RunRow = {
  run: string; model: string; protocol: string; subject: number; seed: number; tag: string;
  accuracy: number; kappa: number; f1_macro: number; ece: number; auroc_error: number | null;
  aurc: number; n_params: number | null; latency_ms: number | null; has_checkpoint: boolean;
  tau: number | null; // gate threshold selected on the validation set
};

export type BoardRow = {
  model: string; protocol: string; tag: string; runs: number; subjects: number[];
  accuracy_mean: number; accuracy_std: number; kappa_mean: number; kappa_std: number;
  ece_mean: number; latency_ms: number | null; n_params: number | null;
};

export type Target = { name: string; base: number; arm: number };

export type Settings = {
  arm_uri: string | null; ros_uri: string; step: number; base_min: number; base_max: number;
  arm_min: number; arm_max: number; target_tolerance: number; targets: Target[];
};

const TOKEN_KEY = "neuronav-operator-token";
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", "X-Operator-Token": getToken() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) {
    let detail = r.statusText;
    try { detail = (await r.json()).detail ?? detail; } catch { /* not json */ }
    throw new Error(`${r.status}: ${detail}`);
  }
  return r.json() as Promise<T>;
}

export const api = {
  results: () => req<{ leaderboard: BoardRow[]; runs: RunRow[] }>("GET", "/api/results"),
  run: (run: string) => req<any>("GET", `/api/results/${encodeURIComponent(run)}`),
  models: () => req<RunRow[]>("GET", "/api/models"),
  settings: () => req<Settings>("GET", "/api/settings"),
  saveSettings: (s: Settings) => req<Settings>("PUT", "/api/settings", s),
  start: (body: unknown) => req<any>("POST", "/api/session/start", body),
  stop: () => req<any>("POST", "/api/session/stop"),
  estop: () => req<any>("POST", "/api/estop"),
  rearm: () => req<any>("POST", "/api/rearm"),
  gate: (g: Partial<GateConfig>) => req<GateConfig>("PUT", "/api/gate", g),
  sessions: () => req<any[]>("GET", "/api/sessions"),
};

export const CLASS_NAMES = ["left hand", "right hand", "feet", "tongue"];
export const CLASS_COMMANDS = ["left", "right", "down", "up"];
export const CLASS_COLORS = ["#38bdf8", "#f472b6", "#a3e635", "#fbbf24"];
export const CHANNELS = ["Fz", "FC3", "FC1", "FCz", "FC2", "FC4", "C5", "C3", "C1", "Cz", "C2",
  "C4", "C6", "CP3", "CP1", "CPz", "CP2", "CP4", "P1", "Pz", "P2", "POz"];
