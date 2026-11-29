#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"
here=$(pwd)
start=$(date +%s.%N)
el() { awk -v a="$(date +%s.%N)" -v b="$start" 'BEGIN{printf "%.1f", a-b}'; }
export REDOCLY_SUPPRESS_UPDATE_NOTICE=true NO_COLOR=1

rm -rf results
mkdir -p results/work
abort() { echo "RUN INVALID: $1" | tee results/summary.md; exit 1; }

npm ci --no-audit --no-fund > results/npm-ci.log 2>&1 || { tail -30 results/npm-ci.log; abort "npm ci failed"; }
echo "[$(el)s] npm ci done"

workdir() {
  local d=$here/results/work/$1
  mkdir -p "$d"
  cp openapi.yaml "$d/"
  echo "$d"
}

lint() {
  local dir=$1 out=$2 rc
  (cd "$dir" && npx redocly lint openapi.yaml) > "results/$out.txt" 2>&1
  rc=$?
  echo "exit code: $rc" >> "results/$out.txt"
  echo "[$(el)s] $out done (exit code $rc)"
  return $rc
}

lint_json() {
  local dir=$1 out=$2
  (cd "$dir" && npx redocly lint openapi.yaml --format=json) > "results/$out.json" 2> "results/$out-json.stderr.txt"
}

one_change() {
  local name=$1 patch=$2 d
  d=$here/results/work/$name
  cp -R "$s4" "$d"
  node scripts/patch.mjs "$d/openapi.yaml" "$patch" || abort "the change $patch could not be applied"
  lint "$d" "$name"
}

s3=$(workdir section3)
lint "$s3" section3-lint
lint_json "$s3" section3-lint

s4=$(workdir section4)
cp redocly.yaml "$s4/"
(cd "$s4" && npx redocly lint --generate-ignore-file openapi.yaml) > results/section4-generate.txt 2>&1
echo "exit code: $?" >> results/section4-generate.txt
cp "$s4/.redocly.lint-ignore.yaml" results/section4-lint-ignore.yaml || abort "no .redocly.lint-ignore.yaml was generated in section 4"
lint "$s4" section4-lint || abort "the lint with the ignore file did not pass, so the changes have no passing state to start from"
lint_json "$s4" section4-lint
one_change section4-warn-only string-quantity-example

s5=$(workdir section5)
cp redocly.yaml "$s5/"
lint "$s5" section5-lint
lint_json "$s5" section5-lint
one_change section5-error-in-excluded-schema snake-case-property-in-order

node scripts/summary.mjs results || abort "results/summary.md could not be written"

echo "[$(el)s] done" | tee results/total.txt
