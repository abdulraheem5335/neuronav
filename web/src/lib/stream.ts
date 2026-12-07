import { useEffect, useRef, useState } from "react";

export type Prediction = {
  type: "prediction"; t: number; probs: number[]; entropy: number; mutual_info: number;
  latency_ms: number; cls: number; cls_name: string; issued: boolean; reason: string;
  command: string; true_cls: number | null; intended_cls: number | null;
};
export type ArmState = { base: number; arm: number; grip: number; estopped: boolean; connected: boolean; rtt_ms: number | null };
export type TaskResult = {
  target: string; index: number; success: boolean; time_s: number; issued: number; wrong: number;
  withheld: number; trials: number;
};

export const EEG_SECONDS = 8;

/** Ring buffer of display EEG: one Float32Array per channel + a time axis. */
export class EegBuffer {
  t: Float64Array; ch: Float32Array[]; n: number; write = 0; count = 0;
  label: Int8Array;
  constructor(channels: number, n: number) {
    this.n = n;
    this.t = new Float64Array(n);
    this.label = new Int8Array(n).fill(-1);
    this.ch = Array.from({ length: channels }, () => new Float32Array(n));
  }
  push(t0: number, fs: number, data: number[][], label: number | null) {
    const len = data[0]?.length ?? 0;
    for (let i = 0; i < len; i++) {
      const w = this.write;
      this.t[w] = t0 + i / fs;
      this.label[w] = label ?? -1;
      for (let c = 0; c < this.ch.length; c++) this.ch[c][w] = data[c][i];
      this.write = (w + 1) % this.n;
      this.count = Math.min(this.n, this.count + 1);
    }
  }
  /** Ordered copy (oldest -> newest). */
  ordered(): { t: number[]; ch: number[][]; label: number[] } {
    const idx: number[] = [];
    const start = this.count < this.n ? 0 : this.write;
    for (let i = 0; i < this.count; i++) idx.push((start + i) % this.n);
    return {
      t: idx.map((i) => this.t[i]),
      ch: this.ch.map((a) => idx.map((i) => a[i])),
      label: idx.map((i) => this.label[i]),
    };
  }
  clear() { this.write = 0; this.count = 0; }
}

export type StreamState = {
  connected: boolean;
  stalled: boolean;
  status: string;
  statusMsg: any;
  predictions: Prediction[];
  twin: ArmState | null;
  real: ArmState | null;
  target: { name: string; base: number; arm: number } | null;
  results: TaskResult[];
  logs: { level: string; msg: string; t: number }[];
  gate: any;
  tick: number; // bumps on new EEG data so plots can redraw
};

const MAX_PRED = 300;

export function useStream(): [StreamState, React.MutableRefObject<EegBuffer>, (m: unknown) => void] {
  const eeg = useRef(new EegBuffer(22, 125 * EEG_SECONDS));
  const wsRef = useRef<WebSocket | null>(null);
  const lastMsg = useRef(Date.now());
  const [s, setS] = useState<StreamState>({
    connected: false, stalled: false, status: "idle", statusMsg: null, predictions: [], twin: null,
    real: null, target: null, results: [], logs: [], gate: null, tick: 0,
  });
  const pending = useRef<Partial<StreamState> & { newPreds?: Prediction[]; newResults?: TaskResult[]; reset?: boolean }>({});

  useEffect(() => {
    let alive = true;
    let retry: number | undefined;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/ws/stream`);
      wsRef.current = ws;
      ws.onopen = () => setS((p) => ({ ...p, connected: true }));
      ws.onclose = () => {
        setS((p) => ({ ...p, connected: false }));
        if (alive) retry = window.setTimeout(connect, 1000);
      };
      ws.onmessage = (ev) => {
        lastMsg.current = Date.now();
        const m = JSON.parse(ev.data);
        const P = pending.current;
        switch (m.type) {
          case "eeg":
            eeg.current.push(m.t, m.fs, m.data, m.in_mi ? m.label : null);
            P.tick = (P.tick ?? 0) + 1;
            break;
          case "prediction":
            (P.newPreds ??= []).push(m);
            break;
          case "arm":
            P.twin = m.twin; P.real = m.real;
            break;
          case "status":
            P.status = m.state; P.statusMsg = m;
            if (m.state === "running") {
              eeg.current.clear();
              P.reset = true; P.newPreds = []; P.newResults = []; P.target = null;
            }
            break;
          case "task":
            if (m.event === "target") P.target = m.target;
            if (m.event === "result") (P.newResults ??= []).push(m);
            break;
          case "gate":
            P.gate = m.config;
            break;
          case "log":
            (P.logs ??= []).push({ level: m.level, msg: m.msg, t: Date.now() });
            break;
        }
      };
    };
    connect();
    // flush batched updates ~15x/s so React renders stay cheap
    const flush = window.setInterval(() => {
      const P = pending.current;
      const stalled = Date.now() - lastMsg.current > 1000;
      pending.current = {};
      setS((prev) => {
        const next = { ...prev, stalled };
        if (P.reset) { next.predictions = []; next.results = []; }
        if (P.newPreds) next.predictions = [...next.predictions, ...P.newPreds].slice(-MAX_PRED);
        if (P.newResults) next.results = [...next.results, ...P.newResults];
        if (P.twin !== undefined) next.twin = P.twin;
        if (P.real !== undefined) next.real = P.real;
        if (P.status) { next.status = P.status; next.statusMsg = P.statusMsg; }
        if (P.target !== undefined) next.target = P.target;
        if (P.logs) next.logs = [...prev.logs, ...P.logs].slice(-20);
        if (P.gate) next.gate = P.gate;
        if (P.tick) next.tick = prev.tick + P.tick;
        return next;
      });
    }, 66);
    return () => { alive = false; clearTimeout(retry); clearInterval(flush); wsRef.current?.close(); };
  }, []);

  const send = (m: unknown) => wsRef.current?.readyState === 1 && wsRef.current.send(JSON.stringify(m));
  return [s, eeg, send];
}
