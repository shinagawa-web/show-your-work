#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"
here=$(pwd)
start=$(date +%s.%N)
el() { awk -v a="$(date +%s.%N)" -v b="$start" 'BEGIN{printf "%.1f", a-b}'; }
export REDOCLY_SUPPRESS_UPDATE_NOTICE=true NO_COLOR=1

sections=("$@")
for n in "${sections[@]}"; do
  case "$n" in 3|4|5) ;; *) echo "unknown section: $n (sections: 3 4 5)" >&2; exit 2 ;; esac
done
run() { [ ${#sections[@]} -eq 0 ] || [[ " ${sections[*]} " == *" $1 "* ]]; }

if [ ${#sections[@]} -eq 0 ]; then
  rm -rf results
else
  for n in "${sections[@]}"; do rm -rf results/section"$n"-* results/work/section"$n"; done
  rm -f results/summary.md results/total.txt
fi
mkdir -p results/work
abort() { echo "RUN INVALID: $1" | tee results/summary.md; exit 1; }

if [ ${#sections[@]} -eq 0 ] || [ ! -d node_modules ]; then
  npm ci --no-audit --no-fund > results/npm-ci.log 2>&1 || { tail -30 results/npm-ci.log; abort "npm ci failed"; }
  echo "[$(el)s] npm ci done"
fi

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
  local name=$1 patch=$2 base=${3:-${s4:-}} d
  d=$here/results/work/$name
  cp -R "$base" "$d"
  node scripts/patch.mjs "$d/openapi.yaml" "$patch" || abort "the change $patch could not be applied"
  lint "$d" "$name"
}

if run 3; then
  s3=$(workdir section3)
  lint "$s3" section3-lint
  lint_json "$s3" section3-lint
fi

if run 4; then
  s4=$(workdir section4)
  (cd "$s4" && npx redocly lint --generate-ignore-file openapi.yaml) > results/section4-generate.txt 2>&1
  echo "exit code: $?" >> results/section4-generate.txt
  cp "$s4/.redocly.lint-ignore.yaml" results/section4-lint-ignore.yaml || abort "no .redocly.lint-ignore.yaml was generated in section 4"
  lint "$s4" section4-lint || abort "the lint with the ignore file did not pass, so the changes have no passing state to start from"
  lint_json "$s4" section4-lint
  one_change section4-operation-without-summary operation-without-summary
  lint_json "$here/results/work/section4-operation-without-summary" section4-operation-without-summary
  one_change section4-warn-only string-quantity-example
fi

if run 5; then
  [ -n "${s4:-}" ] || abort "section 5 starts from the section 4 ignore file of the same run: run ./run-all.sh 4 5"
  s5=$here/results/work/section5
  cp -R "$s4" "$s5"
  cp section5/redocly.yaml "$s5/"
  lint "$s5" section5-lint
  lint_json "$s5" section5-lint
  (cd "$s5" && npx redocly lint --generate-ignore-file openapi.yaml) > results/section5-generate.txt 2>&1
  echo "exit code: $?" >> results/section5-generate.txt
  cp "$s5/.redocly.lint-ignore.yaml" results/section5-lint-ignore.yaml || abort "no .redocly.lint-ignore.yaml was generated in section 5"
  lint "$s5" section5-regenerated-lint || abort "the lint with the regenerated ignore file did not pass, so the change has no passing state to start from"
  one_change section5-updated-at-in-order snake-case-property-in-order "$s5"
  lint_json "$here/results/work/section5-updated-at-in-order" section5-updated-at-in-order
fi

node scripts/summary.mjs results || abort "results/summary.md could not be written"

echo "[$(el)s] done" | tee results/total.txt
