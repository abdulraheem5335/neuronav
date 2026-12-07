#!/usr/bin/env bash
# Execute the experiment notebooks in order, saving outputs in place. Finished runs are skipped
# (run_experiment resumes), so it is safe to re-run after an interruption.
#   scripts/run_notebooks.sh                 # 02 03 04
#   scripts/run_notebooks.sh 01 04           # selected notebooks
# Long jobs: run it outside the editor so an IDE crash cannot kill it, e.g.
#   systemd-run --user --unit=neuronav-train -p MemoryMax=6G --working-directory="$PWD" \
#     -p StandardOutput=append:"$PWD/runs/logs/notebooks.log" -p StandardError=append:"$PWD/runs/logs/notebooks.log" \
#     scripts/run_notebooks.sh
set -uo pipefail
cd "$(dirname "$0")/../notebooks"
want=("${@:-02 03 04}")
for nb in *.ipynb; do
  id=${nb:0:2}
  [[ " ${want[*]} " == *" $id "* ]] || continue
  echo "=== ${nb%.ipynb} start $(date +%T)"
  ../.venv/bin/jupyter nbconvert --to notebook --execute --inplace \
    --ExecutePreprocessor.kernel_name=neuronav --ExecutePreprocessor.timeout=-1 "$nb" 2>&1 \
    | grep -v "TCP without encryption"
  echo "=== ${nb%.ipynb} end $(date +%T) exit=${PIPESTATUS[0]}"
done
