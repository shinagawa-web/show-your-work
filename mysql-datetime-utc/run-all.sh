#!/usr/bin/env bash
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here"
mapfile -t all < <(awk -F'\t' 'NR > 1 { print $1 }' jobs.tsv)
if [ $# -gt 0 ]; then jobs=("$@"); else jobs=("${all[@]}"); fi
for j in "${jobs[@]}"; do
  case " ${all[*]} " in *" $j "*) ;; *) echo "unknown job: $j (one of: ${all[*]})" >&2; exit 2 ;; esac
done
results=$here/results
rm -rf "$results"; mkdir -p "$results"
start_all=$(date +%s)
export APP_TZ=UTC APP_DEFAULT_TIMEZONE=utc
dc() { docker compose -p mdu "$@"; }
mysql_q() { dc exec -T mysql mysql -uroot "$@" shop_development; }
printf 'job\tseconds\n' > "$results/timing.tsv"

t0=$(date +%s)
docker pull -q mysql:8.4.13 > "$results/pull.log" 2>&1
dc build app > "$results/build.log" 2>&1 || { tail -40 "$results/build.log"; exit 1; }
printf 'build\t%s\n' "$(( $(date +%s) - t0 ))" >> "$results/timing.tsv"
app_run() { docker run --rm mysql-datetime-utc-app:local "$@"; }
{
  echo "\$ uname -srm"; uname -srm
  echo "\$ nproc"; nproc
  echo "\$ docker version --format '{{.Server.Version}}'"; docker version --format '{{.Server.Version}}'
  echo "\$ docker image inspect mysql:8.4.13 --format '{{json .RepoDigests}}'"; docker image inspect mysql:8.4.13 --format '{{json .RepoDigests}}'
  echo "\$ docker run --rm --entrypoint mysqld mysql:8.4.13 --version"; docker run --rm --entrypoint mysqld mysql:8.4.13 --version
  echo "\$ ruby -v"; app_run ruby -v
  echo "\$ bin/rails -v"; app_run bin/rails -v
  echo "\$ grep -E '^    (rails|activerecord|mysql2) ' Gemfile.lock"; app_run grep -E '^    (rails|activerecord|mysql2) ' Gemfile.lock
  echo "\$ grep -n 'time_zone\|default_timezone' config/application.rb"; app_run grep -n 'time_zone\|default_timezone' config/application.rb
} > "$results/environment.txt" 2>&1
app_run cat Gemfile.lock > "$results/Gemfile.lock" 2>&1

wait_up() {
  local i
  for i in $(seq 240); do
    curl -fs -o /dev/null http://127.0.0.1:3000/up && return 0
    sleep 0.5
  done
  return 1
}

RAILS_PROBE='puts "ENV[\"TZ\"]=#{ENV["TZ"]}"
puts "Time.now.zone=#{Time.now.zone}"
puts "Time.zone.name=#{Time.zone.name}"
puts "ActiveRecord.default_timezone=#{ActiveRecord.default_timezone}"
puts "SELECT @@session.time_zone=#{ActiveRecord::Base.connection.select_value("SELECT @@session.time_zone")}"'

run_condition() {
  local c=$1 out=$results/$1 phase tz dtz line id
  mkdir -p "$out"
  dc down -v -t 1 > /dev/null 2>&1
  dc up -d --wait --wait-timeout 180 mysql > "$out/mysql-up.log" 2>&1 || echo "mysql did not become healthy" >> "$out/invalid.txt"
  printf 'phase\tTZ\tdefault_timezone\tactual\tid\tstatus\tlocation\n' > "$out/rows.tsv"
  while IFS=$'\t' read -r -u 3 phase tz dtz; do
    export APP_TZ=$tz APP_DEFAULT_TIMEZONE=$dtz
    dc up -d --no-deps --force-recreate app > "$out/$phase-app-up.log" 2>&1
    if ! wait_up; then
      echo "$phase: Rails did not answer /up within 120 s" >> "$out/invalid.txt"
      dc logs app > "$out/$phase-app.log" 2>&1
      continue
    fi
    dc exec -T app bin/rails runner "$RAILS_PROBE" > "$out/$phase-rails.txt" 2>&1
    line=$(python3 scripts/client.py create "$c-$phase" 2> "$out/$phase-client.err")
    printf '%s\t%s\t%s\t%s\n' "$phase" "$tz" "$dtz" "$line" >> "$out/rows.tsv"
    id=$(printf '%s' "$line" | cut -f2)
    [ -z "$id" ] || python3 scripts/client.py show "$id" > "$out/$phase-show-at-create.json" 2>> "$out/$phase-client.err"
    sleep 1
    dc exec -T app grep -n 'time_zone\|default_timezone' config/application.rb > "$out/$phase-application-rb.txt" 2>&1
    dc exec -T app cat log/development.log > "$out/$phase-development.log" 2>&1
    grep 'INSERT INTO `orders`' "$out/$phase-development.log" > "$out/$phase-insert.log"
    dc logs app > "$out/$phase-app.log" 2>&1
  done 3< <(awk 'NR > 1' "conditions/$c.tsv")
  for id in $(awk -F'\t' 'NR > 1 && $5 != "" { print $5 }' "$out/rows.tsv"); do
    python3 scripts/client.py show "$id" > "$out/show-$id.json" 2> "$out/show-$id.err"
    mysql_q -t -e "SELECT created_at FROM orders WHERE id = $id" > "$out/sql-$id.txt" 2>&1
    mysql_q -t -e "SELECT CONVERT_TZ(created_at, '+00:00', '+09:00') FROM orders WHERE id = $id" > "$out/convert-$id.txt" 2>&1
  done
  mysql_q -t -e "SELECT @@global.time_zone, @@system_time_zone" > "$out/mysql-time-zone.txt" 2>&1
  dc down -v -t 1 > /dev/null 2>&1
}

rc=0
for j in "${jobs[@]}"; do
  t0=$(date +%s)
  c=$(awk -F'\t' -v n="$j" '$1 == n { print $2 }' jobs.tsv)
  echo "== $j: $c" >&2
  run_condition "$c"
  echo "$j" > "$results/$c/job.txt"
  printf '%s\t%s\n' "$j" "$(( $(date +%s) - t0 ))" >> "$results/timing.tsv"
done
printf '%s\t%s\n' all "$(( $(date +%s) - start_all ))" >> "$results/timing.tsv"

python3 scripts/summary.py "$results" > "$results/summary.md" || rc=1
cat "$results/summary.md"
exit $rc
