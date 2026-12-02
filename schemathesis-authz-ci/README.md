# schemathesis-authz-ci

Schemathesis reads the OpenAPI definition of a small orders API and runs two checks against an Express server that implements it: `ignored_auth`, which sends requests without credentials, and `object_level_authorization`, which repeats one user's reads as another user. Each condition removes one authentication or owner check from the server.

## Run

`.github/workflows/schemathesis-authz-ci.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab. Each job is named after the section of the article it supplies.

| Job | What it runs |
|---|---|
| `s3` | `./run-all.sh 3`: the base server with every default check, and the base server, A1 and A2 with the two checks, once each |
| `report` | Merges the results of the other jobs into `results/summary.md` |

Each job writes its part of `results/summary.md` to its job summary and uploads `results/` as an artifact named `schemathesis-authz-ci-<job>`. The `report` job writes the merged summary to its job summary, to a comment on the open pull request for the branch (the same comment is overwritten on every run), and to the `schemathesis-authz-ci-summary` artifact. A job fails when Schemathesis cannot be installed, a server does not start, a change cannot be applied, or a Schemathesis run ends with an exit code other than 0 or 1. `results/summary.md` then holds a `RUN INVALID` line.

## Conditions

`before/` holds the definition, the server and the Schemathesis configuration before the fixes. `fixes/` holds the eight fixes as patches, numbered in the order they are applied. Every run copies `before/` and `auth.json` into a new directory under `results/work/` and applies the patches with `patch -p1`.

`FLAWS` in `run-all.sh` turns on the changes in `server.mjs`.

| Condition | What changes from the base |
|---|---|
| A1 | `GET /invoices` does not require authentication |
| A2 | `GET /orders/{id}` does not check the owner |

The base server requires a bearer token on every operation except `GET /products/{id}`, which the definition marks with `security: []`, and lets only the owner read or change an order, its items, invoices and refunds. `POST /v1/login`, which is not in the definition, returns a new token for alice or bob. At start the server has two products and one order of bob. Each line of its access log has the method, the path, the user the bearer token belongs to (`-` without a token, `invalid` for a token it did not issue), the status and the `X-Schemathesis-TestCaseId` header.

`auth.json` logs in alice and bob through `loginEndpointAuth`. `schemathesis.toml` lists alice and bob as `peers` and sets no `user`, so each operation starts as alice, the first entry of `auth.json`. It also gives `productId` the two product IDs, sets `continue-on-failure` so a scenario keeps running after a failure, and turns off the cache and the example database. Every run starts a new server and copies the files into a new directory under `results/work/`.

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `<condition>/run.txt` | Schemathesis output, ending with its exit code |
| `<condition>/run-access.log` | Access log of the server during the Schemathesis run |
| `section3-base/all-checks.txt` | Schemathesis output of the base run with every default check, ending with its exit code |
| `section3-base/all-checks-access.log` | Access log of the server during that run |
| `section3-base/operations.md` | Requests of that run by operation: 2xx to alice, and the requests without credentials, with invalid credentials and sent as bob, with their statuses |
| `summary.md` | The tables of the summary |

## Pinned versions

Schemathesis and Python in `run-all.sh`, Express in `package.json` with a lockfile, and Node and uv in `.github/workflows/schemathesis-authz-ci.yml`.

Schemathesis sources at the tag `v4.34.4`:

- `src/schemathesis/specs/openapi/object_authorization.py`: which reads are repeated as another peer, and when a repeated read counts as a failure
- `src/schemathesis/wfc/escalation.py`: which identity each operation uses when `user` is not set
