#!/bin/bash
# Daily on pi5. Fetch outside the shared site lock to leave observations unblocked.
set -euo pipefail
cd /home/daviddralle/daviddralle.github.io
state="$HOME/.local/state/rancho-forecast"
target=field-sites/rancho/forecast.json
mkdir -p "$state"
exec 8>"$state/forecast.lock"
flock -n 8 || exit 0
staged=$(mktemp "$state/forecast.XXXXXX")
trap 'rm -f -- "$staged"' EXIT
echo "Rancho forecast started $(date --iso-8601=seconds)"
timeout 540 /usr/bin/python3 scripts/rancho/forecast.py "$staged"

exec 9>"$HOME/.local/state/hydroeco-automation.lock"
flock -w 600 9
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo 'Tracked website changes are pending. Leaving them untouched.' >&2
  exit 1
fi
sync_site() {
  git fetch origin master
  if ! git rebase origin/master; then
    git rebase --abort
    exit 1
  fi
}
sync_site
/usr/bin/python3 - "$staged" "$target" <<'PY'
import json
from pathlib import Path
import sys

source, dest = map(Path, sys.argv[1:])
if dest.exists() and json.loads(source.read_text())["retrieved"] <= json.loads(dest.read_text())["retrieved"]:
    raise SystemExit("Refusing to publish an older forecast")
tmp = dest.with_suffix(".tmp")
tmp.write_bytes(source.read_bytes())
tmp.replace(dest)
PY
git add -- "$target"
git commit --only -m "Update Rancho ensemble forecast $(date --iso-8601=minutes)" -- "$target"
for attempt in 1 2 3; do
  if git push origin master; then
    echo "Rancho forecast published $(date --iso-8601=seconds)"
    exit 0
  fi
  sync_site
done
echo 'Rancho forecast publication failed after three attempts.' >&2
exit 1
