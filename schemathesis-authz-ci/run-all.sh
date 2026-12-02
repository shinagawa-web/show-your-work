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
  case "$n" in 3|base) ;; *) echo "unknown section: $n (sections: 3 base)" >&2; exit 2 ;; esac
done
run() { [ ${#sections[@]} -eq 0 ] || [[ " ${sections[*]} " == *" $1 "* ]]; }

if [ ${#sections[@]} -eq 0 ]; then
  rm -rf results
elif [ "${sections[*]}" = base ]; then
  rm -f results/section3-base/all-checks* results/section3-base/operations.md
  rm -rf results/work/section3-base-all-checks
else
  for n in "${sections[@]}"; do rm -rf results/section"$n"-* results/work/section"$n"-*; done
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

workdir() {
  local fix
  rm -rf "$1"
  mkdir -p "$1"
  cp before/* auth.json "$1/"
  for fix in fixes/*.patch; do patch -s -p1 -d "$1" < "$fix" || return 1; done
}

one_run() {
  local work=$1 flaws=$2 port=$3 out=$4 pid rc
  shift 4
  workdir "$work" || return 1
  pid=$(serve "$flaws" "$port" "$out-access.log" "$work/server.mjs") || { echo "server did not start" > "$out.txt"; return 1; }
  (cd "$work" && "${schemathesis[@]}" run openapi.yaml --url "http://127.0.0.1:$port/v1" \
    --checks ignored_auth,object_level_authorization "$@") > "$out.txt" 2>&1
  rc=$?
  echo "exit code: $rc" >> "$out.txt"
  stop "$pid"
}

condition() {
  mkdir -p "results/$1"
  one_run "$here/results/work/$1" "$2" "$3" "results/$1/run"
}

base_all_checks() {
  local port=$1 out=results/section3-base pid rc
  mkdir -p "$out"
  workdir "$here/results/work/section3-base-all-checks" || return 1
  pid=$(serve "" "$port" "$out/all-checks-access.log" "$here/results/work/section3-base-all-checks/server.mjs") || { echo "server did not start" > "$out/all-checks.txt"; return 1; }
  (cd results/work/section3-base-all-checks && "${schemathesis[@]}" run openapi.yaml --url "http://127.0.0.1:$port/v1") > "$out/all-checks.txt" 2>&1
  rc=$?
  echo "exit code: $rc" >> "$out/all-checks.txt"
  stop "$pid"
  node scripts/operations.mjs "$out"
}

jobs_pids=()
start_job() { "$@" & jobs_pids+=($!); }
wait_jobs() {
  local p failed=0
  for p in "${jobs_pids[@]}"; do wait "$p" || failed=1; done
  jobs_pids=()
  return $failed
}

if run 3 || run base; then
  start_job base_all_checks 3100
  wait_jobs || abort "the base with every check could not be set up"
  echo "[$(el)s] base with every check done"
fi

[ "${sections[*]}" = base ] && exit 0

if run 3; then
  start_job condition section3-base "" 3101
  start_job condition section3-a1-invoices-no-auth invoices-no-auth 3102
  start_job condition section3-a2-get-order-no-owner get-order-no-owner 3103
  wait_jobs || abort "a section 3 condition could not be set up"
  echo "[$(el)s] section 3 done"
fi

node scripts/summary.mjs results || { grep -q '^RUN INVALID' results/summary.md 2>/dev/null || echo "RUN INVALID: scripts/summary.mjs failed" >> results/summary.md; exit 1; }

echo "[$(el)s] done" | tee results/total.txt
