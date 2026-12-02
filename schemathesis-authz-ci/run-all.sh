#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"
here=$(pwd)
start=$(date +%s.%N)
el() { awk -v a="$(date +%s.%N)" -v b="$start" 'BEGIN{printf "%.1f", a-b}'; }
export NO_COLOR=1
schemathesis=(uvx --python 3.12 --from schemathesis==4.34.4 schemathesis)

sections=("$@")
for n in "${sections[@]}"; do
  case "$n" in 4|5) ;; *) echo "unknown section: $n (sections: 4 5)" >&2; exit 2 ;; esac
done
run() { [ ${#sections[@]} -eq 0 ] || [[ " ${sections[*]} " == *" $1 "* ]]; }

if [ ${#sections[@]} -eq 0 ]; then
  rm -rf results
else
  for n in "${sections[@]}"; do rm -rf results/section"$n" results/work/section"$n"; done
  rm -f results/summary.md results/total.txt
fi
mkdir -p results/work
abort() { echo "RUN INVALID: $1" | tee results/summary.md; exit 1; }

if [ ${#sections[@]} -eq 0 ] || [ ! -d node_modules ]; then
  npm ci --no-audit --no-fund > results/npm-ci.log 2>&1 || { tail -30 results/npm-ci.log; abort "npm ci failed"; }
  echo "[$(el)s] npm ci done"
fi
"${schemathesis[@]}" --version > results/schemathesis-version.txt 2> results/schemathesis-install.log || { cat results/schemathesis-install.log; abort "schemathesis could not be installed"; }
echo "[$(el)s] $(cat results/schemathesis-version.txt)"

serve() {
  local flaws=$1 port=$2 log=$3 server=$4 pid i
  FLAWS=$flaws PORT=$port node "$server" > "$log" 2>&1 &
  pid=$!
  for i in $(seq 1 100); do
    (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && { echo "$pid"; return 0; }
    sleep 0.1
  done
  kill "$pid" 2>/dev/null
  return 1
}

stop() {
  kill "$1" 2>/dev/null
  while kill -0 "$1" 2>/dev/null; do sleep 0.1; done
}

subject() {
  local dir=$here/results/work/$1 n
  shift
  rm -rf "$dir"
  mkdir -p "$dir"
  cp before/* auth.json "$dir/"
  for n in "$@"; do patch -s -p1 -d "$dir" < fixes/"$n"-*.patch || return 1; done
}

fail_on() {
  printf '\n[warnings]\nfail-on = true\n' >> "$here/results/work/$1/schemathesis.toml"
}

drop_product_ids() {
  local work=$here/results/work/$1
  local in_input='/^    OrderInput:$/ { inside = 1 } inside && /^    [^ ]/ && !/^    OrderInput:$/ { inside = 0 }'
  awk "$in_input"' inside && /^ +example: / { next } { print }' "$work/openapi.yaml" > "$work/openapi.yaml.new" && mv "$work/openapi.yaml.new" "$work/openapi.yaml" || return 1
  awk '/^\[(dictionaries\.products|parameters)\]$/ { skip = 1 } skip && /^$/ { skip = 0; next } !skip' "$work/schemathesis.toml" > "$work/schemathesis.toml.new" && mv "$work/schemathesis.toml.new" "$work/schemathesis.toml" || return 1
  awk "$in_input"' inside && /^ +example: / { found = 1 } END { exit found }' "$work/openapi.yaml" || return 1
  ! grep -qE '^\[(dictionaries\.products|parameters)\]$|dictionary' "$work/schemathesis.toml"
}

st_run() {
  local name=$1 work=$here/results/work/$2 flaws=$3 port=$4 out=results/$1 pid rc
  shift 4
  mkdir -p "$out"
  pid=$(serve "$flaws" "$port" "$out/run-access.log" "$work/server.mjs") || { echo "server did not start" > "$out/run.txt"; return 1; }
  (cd "$work" && "${schemathesis[@]}" run openapi.yaml --url "http://127.0.0.1:$port/v1" "$@") > "$out/run.txt" 2>&1
  rc=$?
  echo "exit code: $rc" >> "$out/run.txt"
  stop "$pid"
}

fixes=(before required-auth quantity-minimum quantity-maximum method-not-allowed refund-order-id-type json-error-handler amount-number)

step() {
  local i=$1 name=section4/$1-${fixes[$1]}
  subject "$name" $(seq 1 "$i") || return 1
  st_run "$name" "$name" "" $((3400 + i))
}

baseline() {
  local work=section5/baseline
  subject "$work" || return 1
  st_run section5/baseline-1-record "$work" "" 3501 --baseline baseline.json --continue-on-failure --baseline-update || return 1
  cp "results/work/$work/baseline.json" results/section5/baseline-1-record/ || return 1
  st_run section5/baseline-2-record-again "$work" "" 3501 --baseline baseline.json --continue-on-failure --baseline-update || return 1
  cp "results/work/$work/baseline.json" results/section5/baseline-2-record-again/ || return 1
  st_run section5/baseline-3-check "$work" "" 3501 --baseline baseline.json || return 1
  st_run section5/baseline-4-invoices-no-auth "$work" invoices-no-auth 3501 --baseline baseline.json
}

baseline_fail_on() {
  local work=section5/baseline-fail-on n
  subject "$work" || return 1
  drop_product_ids "$work" || return 1
  for n in 1 2 3 4 5; do
    st_run "$work-record-$n" "$work" "" 3502 --baseline baseline.json --continue-on-failure --baseline-update || return 1
    cp "results/work/$work/baseline.json" "results/$work-record-$n/" || return 1
    grep -q '^  Recorded: 0$' "results/$work-record-$n/run.txt" && break
  done
  fail_on "$work"
  st_run "$work" "$work" "" 3502 --baseline baseline.json
}

missing_data() {
  local name=section5/$1
  subject "$name" 1 2 3 4 5 6 7 || return 1
  drop_product_ids "$name" || return 1
  [ "$2" = on ] && fail_on "$name"
  st_run "$name" "$name" "" "$3"
}

after_flaw() {
  local name=section5/$1
  subject "$name" 1 2 3 4 5 6 7 || return 1
  st_run "$name" "$name" "$2" "$3"
}

jobs_pids=()
start_job() { "$@" & jobs_pids+=($!); }
wait_jobs() {
  local p failed=0
  for p in "${jobs_pids[@]}"; do wait "$p" || failed=1; done
  jobs_pids=()
  return $failed
}

if run 4; then
  for i in 0 1 2 3 4 5 6 7; do start_job step "$i"; done
  wait_jobs || abort "a section 4 run could not be set up"
  node scripts/operations.mjs results/section4/7-amount-number || abort "scripts/operations.mjs failed"
  echo "[$(el)s] section 4 done"
fi

if run 5; then
  start_job baseline
  start_job baseline_fail_on
  start_job missing_data fail-on-off off 3503
  start_job missing_data fail-on-on on 3504
  start_job after_flaw invoices-no-auth invoices-no-auth 3505
  start_job after_flaw get-order-no-owner get-order-no-owner 3506
  wait_jobs || abort "a section 5 run could not be set up"
  echo "[$(el)s] section 5 done"
fi

node scripts/summary.mjs results || { grep -q '^RUN INVALID' results/summary.md 2>/dev/null || echo "RUN INVALID: scripts/summary.mjs failed" >> results/summary.md; exit 1; }

echo "[$(el)s] done" | tee results/total.txt
