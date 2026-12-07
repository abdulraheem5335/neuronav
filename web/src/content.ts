/**
 * Editable copy for the public site. Numbers are NOT written here: they come from /api/showcase,
 * which reads the trained runs and reports on disk.
 * TODO(team): fill in names, supervisor and institution before the defense.
 */

export const PROJECT = {
  name: "Neuronav",
  tagline: "Brain–computer interface control that knows when not to move.",
  institution: "Final Year Project · 2026",
  repo: "https://github.com/abdulraheem5335/neuronav",
};

export const TEAM = [
  { name: "Team member", role: "Machine learning", focus: "Models, domain adaptation, uncertainty", initials: "ML" },
  { name: "Team member", role: "Signal processing", focus: "EEG pipeline, real-time streaming, evaluation", initials: "SP" },
  { name: "Team member", role: "Robotics & embedded", focus: "ESP32 firmware, Gazebo / ROS 2, arm safety", initials: "RB" },
];
export const SUPERVISOR = { name: "Supervisor", role: "Project supervisor" };

export const PROBLEMS = [
  {
    title: "EEG is weak and noisy",
    body: "Motor-imagery signals are micro-volt rhythms buried under eye blinks, muscle activity and drift. Four-class decoding is hard even for state-of-the-art networks.",
  },
  {
    title: "Every brain is different",
    body: "A model trained on one person, or even one session, degrades on the next. Recalibrating for each new user is slow and tiring.",
  },
  {
    title: "Confident mistakes move robots",
    body: "A classifier always outputs a class. Without a measure of doubt, every noisy guess becomes a physical motion.",
  },
];

export const PIPELINE = [
  { k: "01", title: "Acquire", body: "22-channel EEG at 250 Hz, streamed in 100 ms chunks. A 14-channel Emotiv EPOC X headset is next.", tech: "BCI Competition IV 2a" },
  { k: "02", title: "Clean", body: "Causal band-pass and exponential standardisation: the exact same code offline and live.", tech: "Butterworth 4–40 Hz · EMS" },
  { k: "03", title: "Align", body: "Re-centre each user's covariance so a new brain looks like the training population.", tech: "Euclidean Alignment (unlabelled)" },
  { k: "04", title: "Decode", body: "A compact CNN classifies a sliding 2 s window into four imagined movements.", tech: "EEGNet · CSP+LDA baseline" },
  { k: "05", title: "Doubt", body: "Thirty stochastic forward passes estimate how sure the model really is.", tech: "MC-Dropout · temperature scaling" },
  { k: "06", title: "Gate & act", body: "Only confident, consistent decisions become arm commands. Everything else is HOLD.", tech: "τ / η thresholds · k-of-n · refractory" },
];

export const COMMANDS = [
  { imagery: "Left hand", command: "Rotate left", color: "#38bdf8" },
  { imagery: "Right hand", command: "Rotate right", color: "#f472b6" },
  { imagery: "Feet", command: "Lower", color: "#a3e635" },
  { imagery: "Tongue", command: "Raise", color: "#fbbf24" },
];

export const SAFETY = [
  { title: "Hold by default", body: "No confident decision means no motion. Uncertainty is treated as a command: stop." },
  { title: "Latching E-STOP", body: "One key press freezes the arm in hardware and software; only an explicit re-arm releases it." },
  { title: "Heartbeat watchdog", body: "If the controller goes silent for one second, the arm firmware holds position on its own." },
  { title: "Joint limits in firmware", body: "Angle limits and small 3° steps live on the microcontroller, not only in the UI." },
];

export const PLATFORMS = [
  { title: "Digital twin", body: "An exact software model of the firmware runs inside every session, so a demo never depends on hardware.", tag: "Always on" },
  { title: "Gazebo + ROS 2", body: "A physics simulation of the arm with a simulated controller that speaks the same protocol as the real board.", tag: "ros2://" },
  { title: "ESP32 robotic arm", body: "Three servos (base, lift, end effector) on an ESP32 over Wi-Fi WebSocket, with watchdog and E-STOP in firmware.", tag: "ws://" },
];

// TODO(team): check each title against the PDF before the defense (titles for the arXiv entries are descriptive).
export const PAPERS = [
  { cite: "Brunner et al., 2008", title: "BCI Competition 2008 – Graz data set A", use: "Benchmark dataset (9 subjects, 4 classes)" },
  { cite: "Lawhern et al., 2018 · J. Neural Eng.", title: "EEGNet: a compact CNN for EEG-based BCIs", use: "Primary decoder" },
  { cite: "He & Wu, 2020 · IEEE TBME", title: "Transfer learning for BCIs: a Euclidean space data alignment approach", use: "Cross-subject alignment" },
  { cite: "Junqueira et al., 2024 · J. Neural Eng.", title: "Systematic evaluation of Euclidean alignment with deep learning for EEG decoding", use: "Expected DA gains, protocol" },
  { cite: "Gal & Ghahramani, 2016 · ICML", title: "Dropout as a Bayesian approximation", use: "MC-Dropout uncertainty" },
  { cite: "Guo et al., 2017 · ICML", title: "On calibration of modern neural networks", use: "Temperature scaling, ECE" },
  { cite: "Milanés-Hermosilla et al., 2021 · Sensors", title: "Monte Carlo dropout for uncertainty estimation and motor imagery classification", use: "UQ in MI decoding" },
  { cite: "arXiv 2511.20570, 2025", title: "GUARDIAN — uncertainty-gated BCI control of a robot", use: "Closest prior work; we compare against it" },
  { cite: "arXiv 2308.11656", title: "Pseudo-online evaluation of BCI pipelines with MOABB", use: "Sliding-window evaluation protocol" },
];

export const ROADMAP = [
  { when: "Done", items: ["Verified BCI IV 2a loader and causal pipeline", "EEGNet + CSP baselines, within and cross-subject", "MC-Dropout, calibration and the command gate", "Closed loop: digital twin, Gazebo / ROS 2, ESP32 firmware", "Live console and this website"] },
  { when: "Next", items: ["Architecture study: ShallowConvNet, ATCNet, transformer decoders", "Rest / no-control class and sliding-window gate calibration", "Physical arm demonstrations with recorded sessions"] },
  { when: "Later", items: ["Live 14-channel Emotiv EPOC X with channel-adapted models", "Short user calibration with alignment + fine-tuning", "User study of task success and workload"] },
];
