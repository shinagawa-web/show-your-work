# schemathesis-authz-ci

Schemathesis reads the OpenAPI definition of a small orders API and runs two checks against an Express server that implements it: `ignored_auth`, which sends requests without credentials, and `object_level_authorization`, which repeats one user's reads as another user. Each condition removes one authentication or owner check from the server, or changes the Schemathesis configuration. Tests written with `node:test` send the writes, the list request and a read of an order as the other user, for the same conditions.

## Run

`.github/workflows/schemathesis-authz-ci.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab. Each job is named after the section of the article it supplies.

| Job | What it runs |
|---|---|
| `s3` | `./run-all.sh 3`: the base server (with a VCR report), A1, A2 and B4, once each, and one more base run with HAR and VCR reports |
| `s4` | `./run-all.sh 4`: A3, A4, B1 and B2, once each, and the tests in `tests/` against the base server and each of these conditions |
| `report` | Merges the results of the other jobs into `results/summary.md` |

Each job writes its part of `results/summary.md` to its job summary and uploads `results/` as an artifact named `schemathesis-authz-ci-<job>`. The `report` job writes the merged summary to its job summary, to a comment on the open pull request for the branch (the same comment is overwritten on every run), and to the `schemathesis-authz-ci-summary` artifact. A job fails when Schemathesis cannot be installed, a server does not start, a change cannot be applied, a Schemathesis run ends with an exit code other than 0 or 1, or not every test runs. `results/summary.md` then holds a `RUN INVALID` line.

## Conditions

`FLAWS` in `run-all.sh` turns on the changes in `server.mjs`, and `scripts/patch.mjs` changes the copy of `openapi.yaml` or `schemathesis.toml` a run uses.

| Condition | What changes from the base |
|---|---|
| A1 | `GET /invoices` does not require authentication |
| A2 | `GET /orders/{id}` does not check the owner |
| A3 | `POST /orders/{id}/cancel` does not check the owner |
| A4 | `POST /refunds` does not check the owner of the order |
| B1 | A2, and `GET /orders` returns every user's orders |
| B2 | A2, and the order has `canCancel` (true for the owner), in the server and in the definition |
| B4 | A2, and `schemathesis.toml` has no dictionary for `productId` |

The base server requires a bearer token on every operation except `GET /products/{id}`, which the definition marks with `security: []`, and lets only the owner read or change an order, its items, invoices and refunds. `POST /v1/login`, which is not in the definition, returns a new token for alice or bob. At start the server has two products and one order of bob. Each line of its access log has the method, the path, the user the bearer token belongs to (`-` without a token, `invalid` for a token it did not issue), the status and the `X-Schemathesis-TestCaseId` header.

`auth.json` logs in alice and bob through `loginEndpointAuth`. `schemathesis.toml` lists alice and bob as `peers` and sets no `user`, so each operation starts as alice, the first entry of `auth.json`. It also gives `productId` the two product IDs, and turns off the cache and the example database. Every run starts a new server and copies the files into a new directory under `results/work/`.

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `<condition>/run.txt` | Schemathesis output, ending with its exit code |
| `<condition>/run-access.log` | Access log of the server during the Schemathesis run |
| `<condition>/tests.txt` | TAP output of `node --test`, ending with its exit code |
| `<condition>/tests-access.log` | Access log of the server during the tests |
| `section3-base/vcr.yaml` | VCR report of the base run |
| `section3-base/requests.md` | Requests of the base run: counts by operation and sender, the requests sent as bob after the last request sent as alice before each, and every request in the order the server received it with its phase, method, path and query, body, sender, status and the checks run on it |
| `section3-who-sent/report/` | HAR and VCR reports of the extra base run |
| `section3-who-sent/who-sent.json` | Lines that mention bob in the output and the reports, the `Authorization` values in the reports, and the reads sent as bob in the access log |
| `summary.md` | The tables of the summary |

## Pinned versions

Schemathesis and Python in `run-all.sh`, Express in `package.json` with a lockfile, and Node and uv in `.github/workflows/schemathesis-authz-ci.yml`.

Schemathesis sources at the tag `v4.34.4`:

- `src/schemathesis/specs/openapi/object_authorization.py`: which reads are repeated as another peer, and when a repeated read counts as a failure
- `src/schemathesis/wfc/escalation.py`: which identity each operation uses when `user` is not set
