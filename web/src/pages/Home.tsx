import { Link } from "react-router-dom";
import ArmSketch from "../components/site/ArmSketch";
import HeroSignal from "../components/site/HeroSignal";
import { Metric, Section } from "../components/site/Section";
import { COMMANDS, PAPERS, PIPELINE, PLATFORMS, PROBLEMS, PROJECT, ROADMAP, SAFETY, SUPERVISOR, TEAM } from "../content";
import { pct, useShowcase, type Headline } from "../lib/showcase";

const MODEL_NAMES: Record<string, string> = { eegnet: "EEGNet", csp_lda: "CSP+LDA", shallow: "ShallowConvNet", atcnet: "ATCNet" };
const mname = (m?: string) => (m ? MODEL_NAMES[m] ?? m : "—");

const FIGURE_CAPTIONS: Record<string, string> = {
  "01_erd_c3_c4.png": "Event-related desynchronisation: imagining a hand movement suppresses the mu rhythm over the opposite motor cortex.",
  "01_raw_vs_preprocessed.png": "Raw vs. causally preprocessed EEG — the same filter runs offline and in the live loop.",
  "02_within_per_subject.png": "Within-subject accuracy per participant, deep model vs. CSP+LDA.",
  "03_loso_ea.png": "Cross-subject decoding with and without Euclidean Alignment.",
  "04_ece.png": "Calibration error before and after uncertainty estimation.",
  "04_risk_coverage.png": "Risk–coverage: accepting only the most certain decisions raises accuracy.",
};

const PROTOCOL_ROWS: { key: "within" | "loso" | "loso_ea"; name: string; what: string }[] = [
  { key: "within", name: "Within-subject", what: "Train on a user's first session, test on their second (different day)." },
  { key: "loso", name: "Cross-subject", what: "Train on eight users, test on a ninth never seen in training." },
  { key: "loso_ea", name: "Cross-subject + alignment", what: "As above, after unsupervised Euclidean Alignment of every user." },
];

function accCell(h?: Headline) {
  if (!h) return <span className="text-slate-600">pending</span>;
  return (
    <span className="tabular-nums">
      <span className="text-white">{pct(h.accuracy_mean)}%</span>
      <span className="text-slate-500"> ± {pct(h.accuracy_std)}</span>
      <span className="ml-2 text-xs text-slate-600">n={h.subjects.length}</span>
    </span>
  );
}

export default function Home() {
  const { data, offline } = useShowcase();
  const h = data?.headline ?? {};
  const g = data?.gate?.results;
  const on = g?.["gate ON"], off = g?.["gate OFF"];
  const wrongCut = on && off && off.wrong_moves ? 1 - (on.wrong_moves ?? 0) / off.wrong_moves : null;
  const crossBest = h.loso_ea_deep ?? h.loso_ea_baseline;

  return (
    <div>
      {/* ---------------------------------------------------------------- hero */}
      <section className="relative overflow-hidden">
        <div className="hero-glow pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 pb-20 pt-16 lg:grid-cols-[1.05fr_1fr] lg:pb-28 lg:pt-24">
          <div>
            <div className="eyebrow">EEG brain–computer interface · robotic arm</div>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-[3.25rem]">
              Move a robot arm by imagining movement — <span className="text-gradient">and hold still when unsure.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-400">
              {PROJECT.name} decodes motor imagery from EEG with deep learning, adapts to new users without labels,
              and measures its own uncertainty. A robot only moves when the model is confident and consistent.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link to="/demo" className="btn-primary">Watch the live demo</Link>
              <a href="#how" className="btn-ghost">How it works</a>
            </div>
          </div>
          <HeroSignal />
        </div>
      </section>

      {/* ---------------------------------------------------------------- metrics */}
      <section className="border-y border-white/5 bg-white/[0.015]">
        <div className="mx-auto grid max-w-6xl gap-4 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Within-subject accuracy" value={pct((h.within_deep ?? h.within_baseline)?.accuracy_mean)} unit="%"
            note={<>4 classes, chance 25% · {mname((h.within_deep ?? h.within_baseline)?.model)} · {(h.within_deep ?? h.within_baseline)?.subjects.length ?? 0} of 9 subjects</>} />
          <Metric label="New-user accuracy" value={pct(crossBest?.accuracy_mean)} unit="%"
            note={<>unseen user, no labels · {mname(crossBest?.model)} + Euclidean Alignment · {crossBest?.subjects.length ?? 0} of 9 subjects</>} />
          <Metric label="Decision latency" value={h.within_deep?.latency_ms != null ? h.within_deep.latency_ms.toFixed(0) : null} unit="ms"
            note="30 Monte-Carlo passes per window, CPU" />
          <Metric label="Wrong moves prevented" value={wrongCut != null ? pct(wrongCut, 0) : null} unit="%"
            note="uncertainty gate ON vs OFF, closed-loop reaching task" pending="Closed-loop evaluation in progress" />
        </div>
        {offline && <p className="pb-6 text-center text-xs text-slate-600">Live figures are served by the Neuronav backend; start it to see current results.</p>}
      </section>

      {/* ---------------------------------------------------------------- problem */}
      <Section eyebrow="The challenge" title="Reading intent from the scalp is hard. Acting on a wrong guess is worse."
        lead="Non-invasive BCIs could give people with severe motor impairment a way to act on the world. Three problems stand between a lab result and a device you can trust.">
        <div className="grid gap-5 md:grid-cols-3">
          {PROBLEMS.map((p, i) => (
            <div key={p.title} className="panel">
              <div className="text-sm font-medium text-sky-400">0{i + 1}</div>
              <h3 className="mt-3 text-lg font-semibold text-white">{p.title}</h3>
              <p className="mt-2 leading-relaxed text-slate-400">{p.body}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- pipeline */}
      <Section id="how" eyebrow="How it works" className="bg-white/[0.015]"
        title="From brain rhythm to robot command, five decisions a second"
        lead="Every stage is causal and runs identically on recorded data and on a live headset, so offline results carry over to the real loop.">
        <ol className="relative grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {PIPELINE.map((s) => (
            <li key={s.k} className="panel group">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-slate-500">{s.k}</span>
                <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-slate-400">{s.tech}</span>
              </div>
              <h3 className="mt-4 text-xl font-semibold text-white">{s.title}</h3>
              <p className="mt-2 leading-relaxed text-slate-400">{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {COMMANDS.map((c) => (
            <div key={c.imagery} className="flex items-center gap-3 rounded-xl border border-white/10 px-4 py-3">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
              <div>
                <div className="text-sm text-slate-400">Imagine <b className="font-medium text-white">{c.imagery.toLowerCase()}</b></div>
                <div className="text-sm text-slate-500">→ {c.command}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- safety */}
      <Section id="safety" eyebrow="Safety by design" title="Uncertainty is a command: stop."
        lead="Most BCI systems execute every prediction. Neuronav asks a second question first — how sure are we? — and makes holding still the default.">
        <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr]">
          <div className="panel">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">Command gate</div>
            <p className="mt-3 text-slate-300">A decision becomes motion only if, for the current window,</p>
            <ul className="mt-4 space-y-3 font-mono text-sm">
              <li className="gate-rule"><span>max probability</span><span className="text-sky-300">≥ τ</span></li>
              <li className="gate-rule"><span>normalised entropy</span><span className="text-sky-300">≤ η</span></li>
              <li className="gate-rule"><span>same class in recent windows</span><span className="text-sky-300">k of n</span></li>
              <li className="gate-rule"><span>time since last command</span><span className="text-sky-300">≥ refractory</span></li>
            </ul>
            <p className="mt-5 text-sm leading-relaxed text-slate-500">
              τ is chosen on held-out validation data to reach a target precision, never on test data.
              Uncertainty comes from Monte-Carlo dropout with temperature-scaled probabilities.
            </p>
            {on && off && (
              <div className="mt-6 grid grid-cols-2 gap-3 border-t border-white/5 pt-5 text-sm">
                {([["Gate OFF", off], ["Gate ON", on]] as const).map(([name, r]) => (
                  <div key={name} className={`rounded-xl p-4 ${name === "Gate ON" ? "bg-emerald-400/[0.07] ring-1 ring-emerald-400/30" : "bg-white/[0.03]"}`}>
                    <div className="text-xs uppercase tracking-[0.14em] text-slate-500">{name}</div>
                    <div className="mt-2 text-slate-300"><span className="text-2xl font-semibold tabular-nums text-white">{r.wrong_moves}</span> wrong moves</div>
                    <div className="text-slate-500">{r.issued_moves} issued · {pct(r.issued_accuracy, 0)}% correct</div>
                    <div className="text-slate-500">targets reached {pct(r.success_rate, 0)}%</div>
                  </div>
                ))}
                <div className="col-span-2 text-xs text-slate-600">Subject {data?.gate?.subject}, τ = {data?.gate?.tau.toFixed(2)}, pseudo-online: real EEG, simulated user intent.</div>
              </div>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {SAFETY.map((s) => (
              <div key={s.title} className="panel">
                <h3 className="font-semibold text-white">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- results */}
      <Section id="results" eyebrow="Results" className="bg-white/[0.015]"
        title="Evaluated on the standard benchmark, the way the literature does"
        lead="BCI Competition IV 2a: nine participants, four imagined movements, two recording days. Every number below is computed from the trained runs and updates as experiments finish.">
        <div className="overflow-hidden rounded-2xl border border-white/10">
          <table className="w-full text-left text-sm">
            <thead className="bg-white/[0.03] text-[11px] uppercase tracking-[0.12em] text-slate-500">
              <tr><th className="px-5 py-3 font-medium">Protocol</th><th className="px-5 py-3 font-medium">Deep model</th><th className="px-5 py-3 font-medium">CSP + LDA baseline</th></tr>
            </thead>
            <tbody>
              {PROTOCOL_ROWS.map((r) => (
                <tr key={r.key} className="border-t border-white/5 align-top">
                  <td className="px-5 py-4"><div className="font-medium text-white">{r.name}</div><div className="mt-0.5 max-w-sm text-xs text-slate-500">{r.what}</div></td>
                  <td className="px-5 py-4">{accCell(h[`${r.key}_deep`])}</td>
                  <td className="px-5 py-4">{accCell(h[`${r.key}_baseline`])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
          <span>Mean ± standard deviation over participants · chance level 25%{data ? ` · ${data.n_runs} training runs` : ""}</span>
          <Link to="/results" className="text-sky-400 hover:text-sky-300">Full results, calibration and per-subject detail →</Link>
        </div>
        {!!data?.figures.length && (
          <div className="mt-12 grid items-start gap-6 md:grid-cols-2">
            {data.figures.map((f) => (
              <figure key={f} className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d1219]">
                <div className="bg-white p-2"><img src={`/api/figures/${f}`} alt={FIGURE_CAPTIONS[f] ?? f} loading="lazy" className="w-full" /></div>
                <figcaption className="bg-[#0d1219] px-4 py-3 text-sm text-slate-400">{FIGURE_CAPTIONS[f] ?? f.replace(/_/g, " ").replace(".png", "")}</figcaption>
              </figure>
            ))}
          </div>
        )}
      </Section>

      {/* ---------------------------------------------------------------- platforms */}
      <Section id="platforms" eyebrow="Simulation to hardware" title="One control loop, three bodies"
        lead="The same decoder, gate and command protocol drive an on-screen twin, a physics simulation and the physical arm, so each step is tested before the next.">
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <div className="panel flex items-center justify-center p-8"><ArmSketch /></div>
          <div className="grid gap-4">
            {PLATFORMS.map((p) => (
              <div key={p.title} className="panel flex gap-5">
                <span className="h-fit w-24 shrink-0 rounded-md border border-white/10 px-2 py-1 text-center font-mono text-[11px] text-sky-300">{p.tag}</span>
                <div>
                  <h3 className="font-semibold text-white">{p.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-400">{p.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- research */}
      <Section id="research" eyebrow="Research foundation" className="bg-white/[0.015]" title="Built on peer-reviewed methods"
        lead="Neuronav reproduces established baselines before adding anything new, and is compared against the closest published work.">
        <div className="grid gap-x-10 md:grid-cols-2">
          {PAPERS.map((p) => (
            <div key={p.title} className="border-t border-white/5 py-4">
              <div className="text-xs text-slate-500">{p.cite}</div>
              <div className="mt-1 font-medium text-slate-200">{p.title}</div>
              <div className="mt-1 text-sm text-sky-400/80">{p.use}</div>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- roadmap */}
      <Section id="roadmap" eyebrow="Roadmap" title="Where the project stands">
        <div className="grid gap-5 md:grid-cols-3">
          {ROADMAP.map((r, i) => (
            <div key={r.when} className={`panel ${i === 0 ? "ring-1 ring-sky-400/20" : ""}`}>
              <div className={`text-sm font-semibold ${i === 0 ? "text-sky-400" : "text-slate-300"}`}>{r.when}</div>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
                {r.items.map((it) => (
                  <li key={it} className="flex gap-2.5"><span className={`mt-2 h-1 w-1 shrink-0 rounded-full ${i === 0 ? "bg-sky-400" : "bg-slate-600"}`} />{it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- team */}
      <Section id="team" eyebrow="Team" className="bg-white/[0.015]" title="The people behind Neuronav">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {TEAM.map((m) => (
            <div key={m.role} className="panel">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-sky-500/30 to-teal-400/20 text-sm font-semibold text-sky-200">{m.initials}</div>
              <div className="mt-4 font-semibold text-white">{m.name}</div>
              <div className="text-sm text-sky-400">{m.role}</div>
              <div className="mt-2 text-sm text-slate-500">{m.focus}</div>
            </div>
          ))}
          <div className="panel">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-sm text-slate-400">SV</div>
            <div className="mt-4 font-semibold text-white">{SUPERVISOR.name}</div>
            <div className="text-sm text-slate-400">{SUPERVISOR.role}</div>
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- cta */}
      <section className="py-24">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-white lg:text-4xl">See the closed loop running</h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-400">
            Real EEG from the benchmark streams through the live pipeline in real time. Watch the probabilities, the gate and the arm.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Link to="/demo" className="btn-primary">Open the live demo</Link>
            <a href={PROJECT.repo} className="btn-ghost" target="_blank" rel="noreferrer">Source code</a>
          </div>
        </div>
      </section>
    </div>
  );
}
