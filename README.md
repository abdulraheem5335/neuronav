# Neuronav

EEG brain–computer interface with deep-learning classification, domain adaptation and
uncertainty-gated control of a 3-servo robotic arm. The arm runs as a digital twin, in Gazebo (ROS 2)
and on the physical ESP32 arm. Phase 1 uses BCI Competition IV 2a; live Emotiv EPOC X control is Phase 2.
The full plan is in [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Setup
```bash
python3 -m venv .venv && source .venv/bin/activate
pip install --index-url https://download.pytorch.org/whl/cpu torch     # or the CUDA build
pip install -e ".[dev,notebooks]"
python -m ipykernel install --user --name neuronav --display-name "Python (neuronav)"
cd web && npm install && npm run build && cd ..
```
Data is not in git. Put it in `data/bci_competition_iv_2a/`, or point `NEURONAV_DATA` at the folder:
- `BCICIV_2a_gdf/A0[1-9][TE].gdf`
- `true_labels/A0[1-9][TE].mat` (the official `true_labels.zip`, needed for the E sessions)

## Experiments: notebooks
Training and analysis live in `notebooks/`. Select the **Python (neuronav)** kernel. Each run is saved to
`runs/<timestamp>_<model>_<protocol>_S<subject>_seed<n>_<tag>/` (`metrics.json`, `predictions.npz`,
`model.pt`), and figures go to `reports/figures/`.

| Notebook | What it does |
|---|---|
| `01_dataset_exploration` | Dataset integrity checks, raw vs. preprocessed signal, ERD over C3/C4 |
| `02_train_within_subject` | EEGNet and CSP+LDA, session T → E, 2 s vs. 4 s windows |
| `03_cross_subject_domain_adaptation` | Leave-one-subject-out, with and without Euclidean Alignment |
| `04_uncertainty_and_gate` | Calibration, risk–coverage, artifact trials, closed-loop gate ON vs. OFF |
| `05_paper_replication_kaggle` | **Kaggle GPU.** EEGNet, ShallowConvNet, EEG-TCNet, ATCNet and TCFormer under the authors' own protocols, compared with their published numbers |

To run them on Kaggle or Colab with a GPU, uncomment the first cell (clone + `pip install -e`, set `NEURONAV_DATA`).
For a run without the notebook UI:
`jupyter nbconvert --to notebook --execute --inplace notebooks/02_train_within_subject.ipynb`.

## Running the system
| What | Command |
|---|---|
| Tests | `pytest -q` (ROS tests run only if a ROS 2 environment is sourced) |
| Website + live demo | `python scripts/run_live.py` → http://127.0.0.1:8000 |
| Auto-start a session on the physical arm | `python scripts/run_live.py --start --subject 3 --arm ws://<esp32-ip>:81` |
| Headless gate ON/OFF evaluation | `python scripts/run_live.py --headless --subject 1 --targets 8 --compare-gate` |
| Leaderboard (also writes `reports/leaderboard.csv`) | `python scripts/leaderboard.py` |
| Frontend dev server (hot reload, proxies to :8000) | `cd web && npm run dev` |

## Gazebo + ROS 2 simulation
The ROS package `ros2_ws/src/neuronav_sim` contains:
- the URDF arm
- a lab world with reach targets A–D
- `arm_sim_node`, which uses the same commands, limits, 3° steps, 1 s watchdog and latching E-STOP as the ESP32 firmware

The Neuronav server talks to it over ROS topics (`/neuronav/command` and `/neuronav/arm_status`).

```bash
# once: build
source /opt/ros/lyrical/setup.bash
cd ros2_ws && colcon build --symlink-install && cd ..
pip install -e ".[ros]"            # lets the venv import rclpy

# terminal 1: Gazebo (add headless:=true for no GUI, rviz:=true for RViz)
source /opt/ros/lyrical/setup.bash && source ros2_ws/install/setup.bash
ros2 launch neuronav_sim sim.launch.py

# terminal 2: Neuronav server (must be a ROS-sourced shell)
source /opt/ros/lyrical/setup.bash && source .venv/bin/activate
python scripts/run_live.py --start --subject 3 --arm ros2://
```
In the live demo you can also pick **Arm → Gazebo (ROS 2)**. You can drive the simulated arm by hand with
`ros2 topic pub --once /neuronav/command std_msgs/msg/String "{data: right}"`.
The launch file sets `GZ_IP=127.0.0.1` because Gazebo discovery fails silently on some laptop networks.

## Website
`web/` is a React + TypeScript + Tailwind site served by the FastAPI backend:
- **Overview** (`/`): a public showcase. Its headline numbers come from `/api/showcase`, which reads `runs/` and `reports/`; they are never hard-coded. Team names and other copy are in `web/src/content.ts`.
- **Live demo** (`/demo`): EEG traces, class probabilities, uncertainty gate and arm (twin, Gazebo or physical).
- **Results** (`/results`): leaderboard, per-subject accuracy, confusion matrix, calibration and risk–coverage.
- **Operator settings** (`/settings`): arm addresses, joint limits, targets.

## Layout
```
src/neuronav/
  data/bci2a.py            loading, event mapping, true labels, run-wise causal preprocessing, epochs
  preprocessing/           filters.py (sentinel hold, causal band-pass, moving standardisation), alignment.py (EA)
  models/                  registry.py, eegnet.py, classical.py (CSP+LDA)
  training/                trainer.py (random crops, cosine LR), protocols.py (within / loso / loso_ea)
  uncertainty/             mc_dropout.py, metrics.py (ECE, risk–coverage, AUROC), gate.py
  streaming/               sources.py (Replay, IntentReplay), pipeline.py (closed loop)
  control/                 arm.py (twin, ESP32 client, ROS 2 client), mapper.py (class→command, simulated user)
  server/app.py            FastAPI: REST + WebSocket, serves web/dist
  reporting.py             run tables for notebooks
notebooks/                 training and analysis (the experiment record)
ros2_ws/src/neuronav_sim/  Gazebo + ROS 2 simulation of the arm
web/                       showcase website and live console
firmware/neuronav_arm/     ESP32 firmware: non-blocking, watchdog, latching E-STOP, STA mode
scripts/                   run_live.py, leaderboard.py, select_gate.py
docs/                      implementation plan
tests/                     pytest suite
```

## Safety rules for demos
1. Use a 5 V ≥ 3 A servo supply with a 1000 µF capacitor and an inline **kill switch** on servo power.
2. Flash `firmware/neuronav_arm` after setting your hotspot name and password at the top of the file.
3. If the laptop process dies or Wi-Fi drops, the arm holds within 1 s (firmware watchdog).
4. E-STOP (button or space bar) latches. Re-arm explicitly from the console.
5. If anyone else is on the network, set `NEURONAV_TOKEN=<secret>` before starting the server.
   Control endpoints then need the token (enter it in Settings). E-STOP never needs a token.

## Honest naming for reports and slides
The Phase 1 closed loop is a **pseudo-online / simulated-user evaluation**. Recorded EEG is streamed at
real-time pace through causal processing, and the **model's own prediction** on unseen trials drives
the arm. Only the user's intent (which class is requested) is simulated. Do not call it live control.
