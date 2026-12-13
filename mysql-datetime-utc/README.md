# mysql-datetime-utc

Creates a Rails 8.1 application with `rails new --database=mysql` and `bin/rails generate scaffold Order name:string`, changes only `config.time_zone = "Tokyo"`, and runs it against the official MySQL 8.4 image with its default settings. It creates one order through the scaffold form and records the time the create request was sent, `created_at` in the JSON that Rails returns, `SELECT created_at` with the `mysql` CLI, and the same value through `CONVERT_TZ(created_at, '+00:00', '+09:00')`. It does the same with `TZ=Asia/Tokyo` for the Rails process, with `config.active_record.default_timezone = :local`, and with both, where one order is created before the change and one after.

## Run

`.github/workflows/mysql-datetime-utc.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab.

Each job runs `./run-all.sh <job>`, which builds the application image and runs the condition listed for that job in `jobs.tsv`. Job names start with the article sections that use their numbers.

| Job | Condition |
|---|---|
| `s2-baseline` | `baseline` |
| `s4-tz-tokyo` | `tz-tokyo` |
| `s4-default-timezone-local` | `default-timezone-local` |
| `s4-local-and-tz-tokyo` | `local-and-tz-tokyo` |

Each job writes `results/summary.md` to its job summary and uploads `results/` as the `mysql-datetime-utc-<job>` artifact. The `report` job merges the artifacts, runs `scripts/summary.py` on all of them, and writes the merged `results/summary.md` to its job summary, to a comment on the open pull request of the branch (the same comment is overwritten on every run), and to the `mysql-datetime-utc-report` artifact.

A run fails with a `RUN INVALID` line at the end of the summary when an order was not created, a value could not be read, the Rails process did not run with the time zone and `default_timezone` of its condition, or MySQL did not run with `time_zone` SYSTEM on a UTC system time zone.

## Setup

`app/Dockerfile` builds the application: `rails new shop --database=mysql` with the defaults, the `rails` gem pinned to the version that generated it, `bin/rails generate scaffold Order name:string`, and `config.time_zone = "Tokyo"` added to `config/application.rb`.

`docker-compose.yml` defines two services:

- `mysql`: the official image with `MYSQL_ALLOW_EMPTY_PASSWORD` and a health check over TCP, nothing else changed
- `app`: the application image, with `DB_HOST=mysql` and `TZ` from the condition, running `scripts/start-app.sh`, which adds `config.active_record.default_timezone = :local` when the condition asks for it, runs `bin/rails db:prepare` and starts `bin/rails server` in development

`scripts/client.py` creates an order as a browser does: it opens `/orders/new`, posts the form with its authenticity token, takes the order id from the redirect, and records the time just before the post in JST to the second. It also reads `/orders/<id>.json`.

## Conditions

Each condition is `conditions/<condition>.tsv`, one line per Rails start: the `TZ` of the Rails process and `default_timezone`. One order is created after each start. After the last start, every order of the condition is read again from Rails and from MySQL.

| Condition | What changes from `baseline` |
|---|---|
| `baseline` | Nothing |
| `tz-tokyo` | `TZ=Asia/Tokyo` |
| `default-timezone-local` | `config.active_record.default_timezone = :local` |
| `local-and-tz-tokyo` | Starts with the `baseline` settings, then restarts with both changes |

## Outputs

`results/<condition>/` holds `rows.tsv` (per order: the settings it was created with, the time the create request was sent, the order id and the response status), `show-<id>.json` (the JSON read after the last start), `sql-<id>.txt` and `convert-<id>.txt` (the `mysql` CLI output), and `mysql-time-zone.txt` (`@@global.time_zone` and `@@system_time_zone`). Per start, `<phase>-rails.txt` holds `TZ`, `Time.now.zone`, `Time.zone.name`, `ActiveRecord.default_timezone` and the session `time_zone` seen by `bin/rails runner`, `<phase>-insert.log` the `INSERT` from `log/development.log`, `<phase>-application-rb.txt` the time zone lines of `config/application.rb`, and `<phase>-show-at-create.json` the JSON read right after the order was created. `results/environment.txt` and `results/Gemfile.lock` hold the versions, and `results/timing.tsv` the seconds for the image build and per job.

## Pinned versions

The `mysql` image tag in `docker-compose.yml` and `run-all.sh`, and the `ruby` image tag and the `rails` gem version in `app/Dockerfile`. `results/environment.txt` records the `mysql` image digest, and `results/Gemfile.lock` the other gems.
