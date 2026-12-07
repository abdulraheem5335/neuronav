# Neuronav — Implementation Plan

EEG-based BCI research system with deep-learning classification, domain adaptation and uncertainty-gated control of a 3-servo robotic arm, shown in a virtual simulation (digital twin) and on the physical arm.

- **Team:** 3 members. Roles in this plan:
  - **ML**: architectures, training, evaluation.
  - **SIG**: dataset, preprocessing, streaming, intent simulator; later Emotiv.
  - **ROB**: arm firmware, control, digital twin, **web frontend lead**.
  - The FastAPI backend is shared: SIG owns the streaming WebSockets, and ML owns the results/leaderboard API.
- **Plan date:** Mon 7 Dec 2026. **Mid-defense:** about Mon 14 Dec 2026. **Final defense:** TBD (stretch the sprints to the real date).
- **Hardware:**
  - Emotiv EPOC X, 14 channels (the supervisor's). Used in Phase 2.
  - ESP32 arm with 3 servos: base rotation, arm lift, and a gripper servo with **no claw attached**, so the arm cannot grasp.

## 0. Scope (decided 7 Dec 2026)

| Phase | What | When |
|---|---|---|
| **Phase 1: Benchmark + real hardware** | Everything runs on **BCI IV 2a**. Recorded EEG is **streamed in real time** through the full pipeline and drives the **real arm** and the digital twin. The research core is an **architecture study** plus domain adaptation and uncertainty studies, all under one fair protocol. | Sprints 1–5 (mid-defense = end of Sprint 1) |
| **Phase 2: Live Emotiv** | Own Emotiv recordings, a model for the Emotiv montage, and live closed-loop control. | Sprint 6 onward |

The architecture is built so Phase 2 only adds a new **source** (LSL) and a new **dataset loader**. Nothing downstream changes.

---

## 1. Feasibility verdict

| Goal | Feasible? | Notes |
|---|---|---|
| Phase 1 (2a → real-time pipeline → real arm + twin) | **Yes** | Standard methods. CPU is enough for the core models (heavy models: see §4.5 compute plan). The arm's protocol already fits discrete BCI commands. |
| Mid-defense MVP in one week | **Yes** | Real-time replay of a held-out subject drives the arm toward targets, with uncertainty gating (§8). |
| Architecture research | **Yes** | Needs discipline: one harness, fixed splits, seeds, and a leaderboard (§4.4). |
| Phase 2 live Emotiv control | **Feasible but uncertain** | The Emotiv has no motor-cortex electrodes (§2.1). Gate G1 picks MI or SSVEP from pilot data. |

---

## 2. Critical findings (read before writing code)

### 2.1 The Emotiv and BCI IV 2a share **zero** channels (affects Phase 2)
- **BCI IV 2a (22 EEG):** Fz, FC3, FC1, FCz, FC2, FC4, C5, C3, C1, Cz, C2, C4, C6, CP3, CP1, CPz, CP2, CP4, P1, Pz, P2, POz. These are centred on the motor cortex.
- **Emotiv EPOC X (14):** AF3, F7, F3, FC5, T7, P7, O1, O2, P8, T8, FC6, F4, F8, AF4. These are frontal, temporal and occipital, with **no C3/Cz/C4**.

**Consequences:**
- Phase 1 models cannot be reused on the Emotiv, and cross-dataset transfer is **not** a claim we make.
- Phase 1 validates the *methods* (architecture, domain adaptation, uncertainty, control). Phase 2 retrains them on our own Emotiv data.
- MI on the Emotiv relies on FC5/FC6 only, which is weak. SSVEP on O1/O2 is the robust fallback for live control (gate G1).

### 2.2 Emotiv raw-EEG licence (Phase 2, but **ask the supervisor now**)
- Raw EEG (Cortex `eeg` stream / EmotivPRO LSL) requires an **EmotivPRO** licence. Without it you only get band power, performance metrics and Emotiv's own classifier.
- Asking early costs nothing and avoids a blocked Phase 2. If no licence exists, the department needs lead time to arrange an academic one.

### 2.3 BCI IV 2a dataset facts (verified on our files)
| Fact | Action |
|---|---|
| **Verified 8 Dec:** all 18 GDF files (A01–A09, T+E) are present, the zip passes its integrity test, and every extracted file is byte-identical to the zip. Each file has 25 ch at 250 Hz, about 45 min, 288 trials. T files: 72/72/72/72 per class. No NaNs. | Nothing to do: the dataset is the official, complete set. |
| `A0xE.gdf` (evaluation) files have **no labels**: every cue is `783` (unknown) | **Done 8 Dec:** the official `true_labels.zip` from bbci.de is in `data/bci_competition_iv_2a/true_labels/` (`A0xT.mat`/`A0xE.mat`, key `classlabel`, 1=left 2=right 3=feet 4=tongue). Each has 288 labels, 72 per class. The T-file labels match the GDF events exactly for all 9 subjects, which confirms the alignment. |
| **Sentinel and clipping values:**<ul><li>Every file contains samples at exactly **−1600 µV** (0.1–0.3% of samples, segments ≤ 0.7 s, starting at run boundaries `32766`). These are fill values, not EEG.</li><li>The positive side clips at **+100 µV**, the amplifier's ±100 µV range.</li><li>The real in-trial EEG is normal (median std about 8–12 µV).</li><li>Only 0–3 trials per file have a sentinel sample inside [cue+0.5, cue+4] s.</li></ul> | **Must handle before filtering.** A causal IIR filter run over a −1600 µV step rings for seconds and contaminates neighbouring trials.<ol><li>Split the continuous data at run boundaries (`32766`) and filter **each run separately**, resetting the filter state.</li><li>Linearly interpolate sentinel samples (value ≤ −1500 µV) before filtering.</li><li>Flag trials whose window touches a sentinel or clipped sample (keep the flag for the uncertainty analysis).</li><li>Add unit tests for both. `ReplaySource` must apply the same handling.</li></ol> |
| Events are strings in MNE annotations: `768` trial start, `769/770/771/772` = left hand / right hand / feet / tongue, `1023` rejected, `276/277` eyes open/closed, `1072` eye movements, `32766` new run | Map by **description string**, never by the integer IDs from `events_from_annotations`. |
| Channels are named `EEG-Fz, EEG-0 … EEG-16, EEG-C3, EEG-Cz, EEG-C4, EEG-Pz, EOG-left/central/right` | Rename to 10-20 names. Mark the 3 EOG channels as `eog` and exclude them from model input (keep them for artifact analysis). |
| 250 Hz, pre-filtered 0.5–100 Hz + 50 Hz notch, 25 channels, 288 trials/session | Sampling rate is a config value: **250 Hz** for the Phase 1 study, and an ablation at **128 Hz** (Emotiv rate) to prepare Phase 2. |
| A04T has no `276/277` rest recordings (it has 7 run markers instead of 9). `1023` (expert-rejected) counts vary a lot: A01T 15, A04T 26, **A06T 69, A06E 73, A04E 60, A09T 51**; most others are 5–26 | Never hard-code event positions. Keep `1023` trials for training (standard benchmark) and use them as a labelled artifact set for the uncertainty evaluation. |
| Cue at t=2 s after `768`, MI t=2–6 s | Default epoch **[cue+0.5, cue+2.5] s** (2 s = online window length). Window length is a study variable (§4.4). |

### 2.4 The robotic arm (`esp32-servo-arm`): must-fix before EEG drives it
Base MG996R (20–160°), lift MG90S (30–150°), gripper MG90S on D14 with **no claw**. WebSocket `ws://192.168.4.1:81`. Commands `left|right|up|down|grasp|release|home|stop`. Reply `pos:base,arm,grip`. **We use `left|right|up|down|home|stop` only.**

| Problem | Fix |
|---|---|
| `moveSmooth()` is **blocking**: `home` takes over 2 s with the WebSocket unserviced, so a `stop` can't get through. (The commit message says "non-blocking" but the code on `main` is blocking.) | Non-blocking target-based stepping in `loop()`. |
| `stop` does nothing. No watchdog | Deadman timer: no command or heartbeat for 1 s (or a disconnect) → hold, and reject motion until re-armed. A latching `estop` command. |
| 5 V **2 A** supply for an MG996R (stall about 2.5 A) + MG90S, through breadboard rails | Brown-outs reset the ESP32 mid-demo. Use **5 V ≥ 3 A (ideally 5 A)**, a **1000 µF** capacitor across the servo rail, and thick wires, with a common ground. |
| No physical safety | Inline **hardware kill switch** on servo power. |
| AP mode takes the laptop offline | Switch the ESP32 to **STA mode** on a phone hotspot. Keep a USB-serial fallback. |
| Public Wi-Fi password | Change it in our fork. |

### 2.5 Environment
- `.venv`: Python **3.14**, MNE 1.13, NumPy/SciPy. PyTorch 2.15 has 3.14 CPU wheels. Laptop: no GPU, 8 cores, 14 GB RAM.
- Avoid hard dependencies on `braindecode`/`pyriemann`/`moabb` (3.14 support may lag). We implement the models ourselves (§4.4), which we can also explain line by line at the defense.
- Add: `torch`, `scikit-learn`, `matplotlib`, `pyyaml`, `pytest`, `websockets`, `fastapi`/`uvicorn` (already installed). Phase 2 adds `pylsl` and `pyxdf`.

### 2.6 Scope change (wheelchair → robotic arm): what the abstract says
The abstract names a wheelchair **once, as an example**: *"a virtual agent, representing a wheelchair or similarly navigable entity"*. Its framing is navigation in a virtual simulation:
- *"move forward, turn left, turn right, or stop"*
- *"a defined path or set of navigation goals"*
- *"deployed within a virtual simulation environment rather than on physical hardware"*
- physical devices are **future work**

**How to stay inside it:**
1. **The digital twin is the primary deliverable**: a virtual environment with navigation goals, where the arm's tip is the agent.
2. **The physical arm goes beyond the abstract**, as a step toward the physical deployment it describes, driven by the same commands.
3. **Commands map 1:1**: left/right → base, forward → lower/reach, stop → hold.
4. The abstract says the control component can be *"replaced independently"*.

**Tell the supervisor before the mid-defense.** It is better they hear it from you than from an examiner.

---

## 3. System architecture

```
 ┌──────────────── Source (one interface) ────────────────┐
 │ ReplaySource        2a GDF streamed at real-time pace  │
 │ IntentReplaySource  picks unseen test trials of the    │──► ring buffer (window W, hop 250 ms)
 │                     class a "simulated user" needs     │
 │ LSLSource           (Phase 2: EmotivPRO LSL)           │
 └────────────────────────────────────────────────────────┘
        │
        ▼
 Preprocessing (CAUSAL, stateful, identical offline and online)
   band-pass 4–40 Hz Butterworth SOS (sosfilt with zi) → [optional resample]
   → exponential moving standardisation per channel
   → Euclidean Alignment (R^-1/2 from unlabelled calibration data)  ◄── domain adaptation
        │
        ▼
 Classifier: any model from the registry (§4.4), selected by config
        │
        ▼
 Uncertainty: MC-Dropout (T=30) or deep ensemble, + temperature scaling
   → p̄(class), predictive entropy H, mutual information
        │
        ▼
 Command gate (safety)
   issue only if  p_max ≥ τ  AND  H ≤ η  AND  same class in k of last n windows
   else → HOLD ("withheld: low confidence", shown in UI)
   + refractory period + rate limit
        │
        ▼
 Command mapper → ArmClient (WebSocket, heartbeat, ack + latency)
                → DigitalTwin (same commands, rendered with targets)
        │
        ▼
 Neuronav web app (§5): FastAPI backend (REST + WebSocket) ⇄ React frontend
   observes the loop and sends start/stop/estop/config; never sits inside it
```

**Command mapping (4 MI classes → arm):**

| MI class | Arm action | Abstract command |
|---|---|---|
| Left hand | `left` (base −3°) | turn left |
| Right hand | `right` (base +3°) | turn right |
| Feet | `down` (lower / reach) | move forward |
| Tongue | `up` (raise / back off) | lets the user correct a mistake |
| Uncertain | `stop` (hold) | stop (the gate's default) |

**Task: navigate the arm's tip to a cued target.**
- 3–5 targets in an arc at known (base, lift) angles, mirrored in the twin.
- A trial succeeds when the tip is within ±6° on both joints and holds there for 2 s.
- **Metrics:** success rate, time to target, wrong moves, withheld commands, and path efficiency (commands used ÷ minimum).

**Intent-driven replay (simulated user), the key to doing this task on real hardware in Phase 1:**
- A planner compares the arm's position with the target and decides which command is needed (e.g. "left").
- `IntentReplaySource` then streams a **held-out, never-seen** test trial of that class (left-hand MI) from the test subject's E session.
- The model classifies it, the gate decides, and the arm moves (or holds) based on the **model's** output, not the label.
- So the arm's behaviour reflects real classifier accuracy and uncertainty on real EEG, while the target task is fully reproducible.
- This is a standard *pseudo-online / simulated-user* evaluation. Name it as such in the report, never as live control.

**Golden rule:** offline training and online streaming call the **same** causal preprocessing functions (no `filtfilt` or global z-score anywhere). A unit test asserts offline epochs == streamed windows (to 1e-6).

---

## 4. Dataset, training and research protocol

### 4.1 Pipeline for BCI IV 2a
1. Load the GDF, rename channels, set EOG types, attach E-session true labels.
2. Causal band-pass 4–40 Hz on the **continuous** signal (resample if the config says so).
3. Exponential moving standardisation (factor 1e-3) on the continuous signal.
4. Epoch per config (default [cue+0.5, cue+2.5] s) → `(trials, 22, samples)`.
5. Augmentation (train only): random crops/time shifts from [cue+0, cue+4] s, amplitude scaling ±10%, Gaussian noise. Augmentation is a study variable.
6. Cache to `data/processed/<config-hash>.npz`.

### 4.2 Evaluation protocols (every model is run through all of them)
| Protocol | Train | Validation (early stopping, τ, temperature, HP) | Test |
|---|---|---|---|
| **Within-subject** (competition standard) | Subject *s*, session T (80%) | Subject *s*, session T (20%, stratified) | Subject *s*, session E |
| **Cross-subject LOSO** | 7 of the other 8 subjects (T+E) | the 8th subject (rotating) | Held-out subject, session E |
| **LOSO + domain adaptation** | Same, with the DA method | Same | Held-out E, adapted with **unlabelled** data only (EA) or ≤ N labelled T trials (fine-tuning, stated explicitly) |

### 4.3 Leakage rules (non-negotiable)
- **Never** use the test subject or E session to choose hyperparameters, epochs, τ/η, temperature, or *which architecture wins*. Model selection uses validation scores only. Test scores are computed once per final config.
- Normalisation and EA statistics never come from labelled test data.
- Seeds fixed. **3 seeds** during exploration, **5 seeds** for final numbers. Report mean ± std.
- Every run saves config + git hash + metrics JSON + checkpoint to `runs/<date>_<model>_<protocol>_<seed>/`. A script builds `reports/leaderboard.csv`.

### 4.4 Architecture study (the research core)
**Candidates. All are implemented in `models/` behind one registry (`build_model(name, n_ch, n_samples, n_classes, **hp)`):**

| Family | Models | Why |
|---|---|---|
| Classical baselines | CSP+LDA, FBCSP+SVM, Riemannian tangent-space + LR (own implementation) | Examiners expect a non-deep baseline. Tangent space is a strong cross-subject reference. |
| Compact CNNs | **EEGNet-8,2**, ShallowConvNet, DeepConvNet | Standard references, fast on CPU. |
| Temporal / attention | EEG-TCNet, ATCNet, EEG-Conformer | Current state of the art on 2a. |
| **Our variants** | e.g. EEGNet + channel/temporal attention, multi-scale temporal kernels, an EEGNet variant designed for MC-Dropout (dropout placement) | The "playing with architecture" contribution. Each variant is a **controlled ablation** against its parent. |

**Fair-comparison rules:**
- Same preprocessing, splits, augmentation, optimiser schedule, early-stopping rule, and HP search budget (e.g. ≤ 10 configs per model, on validation only).
- Adapt published kernel sizes to our sampling rate and window, and document the changes.

**Report for every model (leaderboard columns):**
- Accuracy, Cohen's κ, macro-F1 (within, LOSO, LOSO+EA).
- ECE (calibration), AUROC for error detection.
- Parameter count, CPU latency per window (with T=30 MC passes), and training time.

**Study variables (one-factor ablations on the 2–3 best models):** window length (1/2/3/4 s), sampling rate (250 vs 128 Hz), augmentation on/off, EA on/off, dropout rate.

**Statistics:** paired Wilcoxon signed-rank across the 9 subjects (state the small *n*). Show per-subject plots, not just means.

**Deployment choice:** a Pareto front of accuracy vs. latency vs. calibration. The real-time budget is **< 100 ms per decision on the laptop CPU**, including MC passes.

**Sanity ranges from the literature (not promises):** EEGNet within-subject 4-class ≈ 65–75%; ATCNet/Conformer report ≈ 78–85% within-subject; cross-subject is much lower; chance = 25%. If we land far above the literature, suspect leakage first.

### 4.5 Compute plan
- EEGNet/Shallow/CSP/tangent space train on the laptop CPU in minutes per fold.
- ATCNet/Conformer/DeepConvNet × LOSO (9 folds) × 5 seeds is too slow on CPU. Run them on **Kaggle Notebooks (free GPU, about 30 h/week)** or Colab, using the same repo and config (a `--device` flag). Keep the dataset as a private Kaggle dataset.
- Budget the runs per sprint in Jira, and never rerun everything for one change.

### 4.6 Domain adaptation study
- **EA** (Euclidean Alignment): unsupervised, the main method.
- **EA + few-shot fine-tuning** with N ∈ {0, 10, 20, 40} labelled trials of the target subject. This produces the "calibration effort vs. accuracy" curve, which directly answers the abstract's *"reducing the need for extensive calibration"*.
- Optional: **DANN** (adversarial subject-invariant features), if time allows.

### 4.7 Uncertainty study
- **Methods:** softmax only vs. temperature scaling vs. MC-Dropout vs. deep ensemble (5 models).
- **Metrics:**
  - risk–coverage curve
  - ECE + reliability diagram
  - AUROC for misclassification
  - uncertainty on `1023` expert-rejected trials vs. clean trials, and vs. EOG amplitude. This tests the abstract's claim that low confidence corresponds to genuinely difficult segments.
- **Gate evaluation on the arm task (intent-driven replay):** gate on vs. off. Measure wrong moves, success rate and time to target, and sweep τ to show the safety–speed trade-off.
- **Idle/rest:** build a "rest" set from the 2a fixation period ([`768`+0, `768`+2] s). Measure **false activations per minute** while "resting". Optionally add rest as a 5th class.

---

## 5. Neuronav web application

One web app serves three audiences:
- the **operator** running sessions with the arm
- the **team** doing research
- **examiners and visitors** seeing the project

### 5.1 Pages
| Page | Audience | Contents | Sprint |
|---|---|---|---|
| **Live Console** | Operator | **Controls:**<ul><li>Source picker (replay / intent-replay / later LSL), subject, model, gate sliders (τ, η, k-of-n)</li><li>Start/stop and a big **E-STOP** button (also bound to the space bar)</li><li>Arm connection status, RTT, joint angles</li></ul>**Displays:**<ul><li>Streaming EEG traces (22 ch, scrollable, raw/filtered toggle)</li><li>Class probability bars, confidence/entropy timeline</li><li>Issued vs. **WITHHELD** command log</li><li>**Digital twin** (2D SVG in S1, 3D Three.js later) with targets</li><li>Target-task panel: current target, time, wrong moves, success</li></ul> | **S1** (core), S4–S5 (polish, 3D) |
| **Results** | Team, examiners | Leaderboard table (filter by protocol/model/seed), per-subject accuracy plots, confusion matrices, risk–coverage, reliability diagrams, DA calibration curve, ablation charts, run-vs-run comparison | S1 (static figures), **S2–S4** (interactive) |
| **Dataset Explorer** | Team, examiners | Browse 2a subjects and trials: raw vs. preprocessed, PSD, **ERD/ERS time-frequency maps at C3/Cz/C4 per class**, topomaps, `1023` artifact trials with their model uncertainty | S2–S3 |
| **Sessions** | Operator, team | History of hardware sessions (config, model, gate settings, metrics, event log). Replay a session in the console. Export CSV | S4–S5 |
| **Settings / Calibration** | Operator | Arm address, step size, joint limits, target positions (teach a target by jogging the arm and saving it), watchdog timeout | S1 (basic), S5 |
| **Project (showcase)** | Examiners, public | Overview from the abstract, architecture diagram, team, methods, key results, demo video | S5, final polish S8 |
| **Device (Phase 2)** | Operator | Emotiv contact quality per sensor on a head map, battery, signal quality, recording-session wizard | S6–S7 |

### 5.2 Architecture and tech stack
- **Backend: FastAPI** (Python, already installed), running **in the same process as the pipeline**, so models, configs and data are shared without duplication.
  - **REST:** `/api/subjects`, `/api/subjects/{id}/trials/{n}`, `/api/runs`, `/api/runs/{id}`, `/api/leaderboard`, `/api/sessions`, `/api/config`, `/api/arm/targets`.
  - **WebSocket `/ws/stream`:** EEG frames, predictions, gate decisions, arm state, latency.
  - **WebSocket `/ws/control`:** start/stop/estop/config changes, with an ack for each.
- **Frontend: React + TypeScript + Vite**, Tailwind for styling.
  - **uPlot** (canvas) for streaming EEG: Plotly/Recharts are too slow for 22 channels at 250 Hz.
  - Plotly for the static research charts.
  - SVG then **Three.js / react-three-fiber** for the twin.
- **Storage:** run metrics stay as JSON in `runs/` (the source of truth), indexed into **SQLite** (`neuronav.db`) for fast queries. Hardware sessions are also logged to SQLite.
- **Data rates:** send EEG to the browser in 50 ms batches, display-decimated, as binary `Float32Array` frames rather than JSON. Predictions go at the decision rate (4 Hz).
- **Safety rules for the web layer:**
  - The browser is **not** in the control path. If the tab closes or freezes, the pipeline and the firmware watchdog keep behaving safely.
  - Only **one** client may hold control at a time (operator lock). Others are read-only viewers.
  - E-STOP goes over `/ws/control` **and** the arm has its own physical kill switch. Never rely on the website alone.
  - The server binds to `127.0.0.1`/LAN only, with a simple operator password. Never expose the arm controls to the internet.
- **Deployment:**
  - Local: `uvicorn` serves the API and the built frontend on the laptop for demos.
  - The **Project, Results and Dataset Explorer pages can be exported as a static site** (pre-computed JSON plus figures) to GitHub Pages or Vercel for a public link.
  - Never publish the raw 2a dataset: show only derived plots and cite the source.

### 5.3 Quality
- Backend: `pytest` + FastAPI `TestClient` for every endpoint, plus a WebSocket test with a fake pipeline.
- Frontend: TypeScript strict mode, ESLint, a Playwright smoke test (console loads, receives a stream, E-STOP sends `estop`).
- Show a "connection lost" banner whenever the stream stalls for more than 1 s, so the operator is never looking at a frozen screen and thinking it is live.

---

## 6. Repository structure

Status on 8 Dec 2026: this is the actual layout. Planned modules that don't exist yet are marked (planned).
```
neuronav/
  data/                    # gitignored (2a GDF, true_labels, processed cache)
  configs/settings.json    # gitignored operator settings (arm address, limits, targets)
  src/neuronav/
    data/bci2a.py          # load, events, true labels, run-wise causal preprocessing, epochs
    preprocessing/         # filters.py (sentinel hold, causal SOS, EMS), alignment.py (EA)
    models/                # registry.py, eegnet.py, classical.py  (planned: shallow, atcnet, tcformer ...)
    training/              # trainer.py (crops, cosine LR, fixed epochs), protocols.py (within/LOSO/LOSO+EA)
    uncertainty/           # mc_dropout.py, metrics.py, gate.py  (planned: ensemble.py)
    streaming/             # sources.py (Replay, IntentReplay; planned: LSL), pipeline.py
    control/               # arm.py (twin, ESP32 WebSocket client, ROS 2 client), mapper.py
    server/app.py          # FastAPI REST + WebSocket, /api/showcase for the public site
    reporting.py           # run tables used by the notebooks
  notebooks/               # ALL training and analysis (01 dataset, 02 within, 03 cross-subject+DA, 04 UQ+gate)
  ros2_ws/src/neuronav_sim # Gazebo Sim + ROS 2: URDF, world, launch, arm_sim_node (firmware semantics)
  web/                     # React + TS + Vite + Tailwind: Overview (showcase), Live demo, Results, Settings
  firmware/neuronav_arm/   # ESP32 firmware with safety fixes
  scripts/                 # run_live.py, leaderboard.py, select_gate.py
  tests/                   # pytest: preprocessing, dataset, training, control, pipeline/server, ROS sim
  reports/figures/  reports/leaderboard.csv  reports/gate_comparison.json
  docs/
```
**Deviations from the original plan (decided 8 Dec):**
- **Training happens only in notebooks.** `scripts/train.py` was removed, so the notebooks are the experiment record, and they run on Kaggle/Colab with `NEURONAV_DATA`.
- **A Gazebo + ROS 2 simulation was added** between the twin and the hardware. The bridge is a topic protocol (`/neuronav/command`, `/neuronav/arm_status`); `ros2_control` is not used because it isn't installed.
- **The website's landing page is now a professional showcase** (it was planned for S5). It reads its headline numbers from `/api/showcase`, never hard-coded. SQLite, `/ws/control` and the Dataset Explorer are deferred.
- **Training uses fixed epochs with cosine LR by default**, with early stopping optional. Earlier early-stopping runs are archived in `runs/archive_early_stopping/`.

---

## 7. Decision gates

| Gate | When | Criterion | Pass | Fail |
|---|---|---|---|---|
| **G-Arch** Model for deployment | End of Sprint 4 | Pareto choice on **validation** scores within the < 100 ms budget | Freeze the model for hardware evaluation | Use EEGNet (always within budget) |
| **G2** Safety | Before any demo with motion | Rest false activations ≤ 1/min over 3 min. Watchdog and kill switch verified | Demo | Raise τ, increase k-of-n, add dwell |
| **G0** Licence (Phase 2) | Ask now, needed by Sprint 6 | Raw 14-ch EEG via EmotivPRO | Phase 2 as planned | Academic licence request. Phase 2 limited to band power |
| **G1** Live paradigm (Phase 2) | End of Sprint 6 | Emotiv 2-class MI pilot ≥ 70% CV accuracy on ≥ 2 of 3 members | Live MI | Live **SSVEP** (7.5/8.57/10/12 Hz, FBCCA, O1/O2) |

---

## 8. Mid-defense MVP: Sprint 1 (Mon 7 → Sun 13 Dec)

**Demo story (about 8 min):**
1. **Problem and pipeline** (1 slide plus the architecture diagram).
2. **Offline results:** EEGNet + CSP+LDA baseline; within-subject, LOSO, and LOSO+EA table; confusion matrix; risk–coverage plot.
3. **Real hardware, closed loop:**
   - Intent-driven replay of held-out subject A0x streams real EEG at real-time pace.
   - The arm tip navigates to a cued target, in the **twin first**, with the **physical arm in sync**.
   - Low-confidence windows show "WITHHELD" and the arm holds.
   - Show one run with the gate off (more wrong moves) vs. on.
4. **Safety:** kill switch, and the watchdog (disconnect → arm holds).
5. **Roadmap:** architecture study (Sprints 2–4), then live Emotiv (Phase 2).

| Day | ML | SIG | ROB |
|---|---|---|---|
| **Mon 7** | Repo + env, model registry skeleton, EEGNet implementation | `bci2a.py` loader, event mapping, rename channels, download `true_labels` + count tests | Fork firmware. Power supply + capacitor + kill switch. STA mode. **Scaffold `web/` (Vite + React + TS + Tailwind)** |
| **Tue 8** | Trainer + within-subject protocol, run EEGNet (9 subj, 3 seeds) | Causal filters + moving standardisation + epoching, offline==online test | Non-blocking firmware, watchdog, `estop`. `arm_client.py` (heartbeat, RTT) |
| **Wed 9** | LOSO ± EA. CSP+LDA baseline | `ReplaySource`, `IntentReplaySource`, `pipeline.py` (ring buffer → model) | Mapper + planner (simulated user). **Console page layout, `ArmTwin` (SVG) with targets** |
| **Thu 10** | MC-Dropout + temperature scaling. Pick τ/η on validation | Gate (k-of-n, refractory). Latency logging. **FastAPI server: `/ws/stream`, `/ws/control`, `/api/config`** | **Console: `EegTraces` (uPlot), probability bars, gate log, E-STOP, start/stop** |
| **Fri 11** | Risk–coverage, ECE, `1023` analysis, results figures → **static Results page** (figures + table JSON) | **Integration** replay → gate → arm → web | **Integration**. Target-task metrics. Gate on/off runs |
| **Sat 12** | Results slides | Freeze, tag `v0.1-mid` | **Record backup demo video** (including the website) |
| **Sun 13** | Full rehearsal ×2, Q&A prep (§11). Tell the supervisor about the arm if not done yet | | |

**Status, 8 Dec (night):**
- **Code is complete for the MVP:** loader, causal preprocessing, EA, EEGNet, CSP+LDA, protocols, MC-Dropout + temperature, gate, intent replay, pipeline, FastAPI server, website (Console / Results / Settings), firmware, and 21 passing tests.
- **Deviations from this plan:**
  - Sentinel samples are *held* (last good value), not interpolated. Interpolation needs future samples, so it cannot run live.
  - EEG goes to the browser as decimated JSON (125 Hz), not binary frames. This is enough for 22 channels.
  - The gate's τ is chosen per model on the validation set (`scripts/select_gate.py`).
- **Open:**
  - The firmware is not yet compile-checked: Verify in the Arduino IDE, then test on the arm.
  - EEGNet within/LOSO runs are still training.
  - Online issued-command precision (~63% for S1) is below validation precision (85%), because live windows overlap the pre-cue rest that training never shows. Fix: sliding-window validation + rest class (moved up from S4 to S2).

**Definition of done:**
- `python scripts/run_live.py --source intent-replay --subject 3 --model eegnet --arm ws://…` runs the whole loop and serves the website on `http://localhost:8000`.
- On the **Live Console**, the twin and the arm reach targets, withheld commands are visible, and E-STOP works.
- The **Results** page shows the mid-defense numbers.
- **Website scope for the mid-defense is only the Console page, a static Results page and a basic Settings form. Every other page waits for Sprint 2+.**
- `scripts/evaluate.py` regenerates every number and plot on the slides.

---

## 9. Sprints after mid-defense (2 weeks each)

| Sprint | Dates | Goal | Key items |
|---|---|---|---|
| **S2** | 14 – 27 Dec | Benchmark harness + CNN family | Mid-defense feedback. Leaderboard script. Kaggle GPU setup. ShallowConvNet, DeepConvNet, EEG-TCNet. FBCSP + tangent space. Window-length & sampling-rate ablation. Ask supervisor about the EmotivPRO licence. **Web: SQLite run index, `/api/runs` + `/api/leaderboard`, interactive Results page (leaderboard, per-subject plots, confusion matrices)** |
| **S3** | 28 Dec – 10 Jan | Attention models + own variants + DA | ATCNet, EEG-Conformer. 2–3 own variants as controlled ablations. EA + few-shot fine-tuning curve. (Optional) DANN. **Web: Dataset Explorer (trials, PSD, ERD/ERS maps, topomaps), run-vs-run comparison** |
| **S4** | 11 – 24 Jan | Uncertainty study + model choice | MC-Dropout vs. ensembles vs. temperature. Rest-set false activations. **G-Arch** decision. Stats tests. Final 5-seed runs. **Web: UQ charts (risk–coverage, reliability) on Results. Sessions page + session logging. Operator lock** |
| **S5** | 25 Jan – 7 Feb | Phase 1 hardware evaluation | Chosen model on the arm: target task × subjects × gate on/off × τ sweep. Latency median/p95. **G2**. Phase 1 results chapter draft. **Web: 3D twin (Three.js), target teaching in Settings, Project showcase page, static-site export + public deploy, Playwright tests** |
| **S6** | 8 – 21 Feb | **Phase 2 start: Emotiv** | Licence + EmotivPRO LSL, `LSLSource`, MI cue app + LSL markers + LabRecorder, consent/ethics, pilot on 3 members, **G1**. **Web: Device page (contact-quality head map)** |
| **S7** | 22 Feb – 7 Mar | Own dataset + Emotiv model | Record ≥ 8 subjects × 2 sessions (MI or SSVEP per G1). Retrain the top Phase 1 architectures on the Emotiv montage. EA calibration. **Web: recording-session wizard, Emotiv datasets in the Explorer** |
| **S8** | 8 – 21 Mar | Live closed loop + final | Live target task on the arm, G2 with live users, thesis, final demo video, rehearsal. **Web: final polish, accessibility pass, showcase updated with final results** |

---

## 10. Risk register

| # | Risk | L | I | Mitigation |
|---|---|---|---|---|
| R1 | Data leakage inflates results | M | **H** | §4.3 rules. Selection on validation only. Code review of the split logic. |
| R2 | Unfair architecture comparison (different budgets or preprocessing) | M | H | One harness, one config schema, a fixed HP budget per model, a documented adaptation of each paper's settings. |
| R3 | Heavy models too slow on CPU | H | M | Kaggle/Colab GPU for training. The deployment model must meet < 100 ms on CPU. |
| R4 | Train/online preprocessing mismatch | M | H | Shared causal functions + offline==online unit test. |
| R5 | Servo brown-out / ESP32 reset | H | M | Proper supply, capacitor, kill switch, watchdog. |
| R6 | Wi-Fi failure at the venue | M | H | Phone hotspot (STA), USB-serial fallback, backup video. |
| R7 | Examiners object to the undisclosed scope change | M | M | Tell the supervisor this week (§2.6). |
| R8 | Replay demo seen as "not real BCI" | M | M | Name it pseudo-online / simulated-user evaluation. The model's own output drives the arm on unseen data. Phase 2 adds live control. |
| R9 | No EmotivPRO licence (Phase 2) | M | H | Ask now. Academic licence. Band-power fallback. |
| R10 | MI weak on the Emotiv montage (Phase 2) | H | H | G1 → SSVEP. |
| R11 | Python 3.14 package incompatibility | L | M | Minimal deps. Fallback 3.12 venv (Kaggle runs 3.10+ anyway: keep the code 3.10-compatible). |
| R12 | Website scope creep eats research time | H | M | Fixed page list (§5.1) assigned to sprints. The mid-defense ships the Console + static Results only. Research stories take priority when a sprint slips. |
| R13 | Browser lag or a frozen tab misleads the operator | M | M | The browser is outside the control loop. Stall banner after 1 s. Firmware watchdog + kill switch. |

---

## 11. Expected defense questions
1. *"This is recorded data. Is it really real-time?"* → Yes. The data is streamed sample by sample at the recording rate through causal processing, and the **model's prediction** on unseen trials drives the arm. The only simulated part is the user's intent (which class is requested). Live Emotiv is Phase 2.
2. *"Why 2a and not your headset?"* → 2a is the standard benchmark, which gives comparable, citable numbers for the architecture, DA and UQ studies. The Emotiv montage doesn't overlap with it (§2.1), so it is handled separately in Phase 2.
3. *"What is your contribution?"* → A fair architecture study under real-time constraints, plus our own variants, plus DA and UQ evaluated on a physical control task (gate on vs. off).
4. *"What domain adaptation?"* → EA (unsupervised) and the few-shot fine-tuning curve: calibration effort vs. accuracy.
5. *"Is the uncertainty meaningful?"* → Risk–coverage, ECE, AUROC for errors, and higher uncertainty on expert-rejected trials.
6. *"What if the BCI is wrong?"* → The gate holds by default, k-of-n agreement, refractory period, watchdog, firmware joint limits, and a kill switch.
7. *"The abstract says a wheelchair in a simulation."* → It was one example of a navigable entity. We deliver the simulation with navigation goals. The arm adds a physical step that the abstract lists as future work (§2.6).
8. *"Latency?"* → Measured window-to-arm-ack median and p95.

---

## 12. Jira structure
Project: **Neuronav** (Scrum). Epics:

| Epic | Contents |
|---|---|
| E1 Project setup & governance | repo, env, Kaggle, supervisor sync, scrum records |
| E2 Dataset & preprocessing | 2a loader, true labels, causal preprocessing, tests |
| E3 Architecture study | model registry, classical + CNN + attention models, own variants, leaderboard, ablations, statistics |
| E4 Domain adaptation | EA, few-shot fine-tuning curve, (DANN) |
| E5 Uncertainty & command gate | MC-Dropout, ensembles, calibration, gate, rest false activations |
| E6 Robotic arm control & safety | firmware fixes, client, mapper, planner, twin, G2 |
| E7 Real-time pipeline | sources (replay, intent-replay), pipeline, gate integration, latency |
| E10 Web application | FastAPI backend (REST, WebSocket, SQLite), React frontend: Console, Results, Dataset Explorer, Sessions, Settings, Project showcase, Device; static export + deploy; tests |
| E8 Phase 2: Emotiv live | licence, LSL, cue app, recordings, G1, Emotiv models, live loop |
| E9 Evaluation, report & defenses | mid-defense, hardware evaluation, thesis, final defense |

Stories follow the sprint tables in §8–§9 and are labelled `ML`, `SIG` or `ROB`.
