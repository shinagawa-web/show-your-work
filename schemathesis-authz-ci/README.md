# schemathesis-authz-ci

Schemathesis reads the OpenAPI definition of a small orders API and runs every default check against an Express server that implements it. The definition, the server and the Schemathesis configuration start with mistakes that Schemathesis reports as failures and warnings. Eight fixes remove them one at a time. Further runs show which settings make a run fail in CI: `fail-on` for warnings, a baseline of known failures, and a server that lost an authentication or owner check.

## Run

`.github/workflows/schemathesis-authz-ci.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab. Each job is named after the section of the article it supplies.

| Job | What it runs |
|---|---|
| `4` | `./run-all.sh 4`: the code before the fixes, then each fix applied on top of the ones before it, once each |
| `5` | `./run-all.sh 5`: `fail-on`, the baseline runs, and the code after the fixes with one check removed from the server, once each |
| `report` | Merges the results of the other jobs into `results/summary.md` |

Each job writes its part of `results/summary.md` to its job summary and uploads `results/` as an artifact named `schemathesis-authz-ci-<job>`. The `report` job writes the merged summary to its job summary, to a comment on the open pull request for the branch (the same comment is overwritten on every run), and to the `schemathesis-authz-ci-summary` artifact. A job fails when Schemathesis cannot be installed, a server does not start, a fix cannot be applied, or a Schemathesis run ends with an exit code other than 0 or 1. `results/summary.md` then holds a `RUN INVALID` line.

Locally, `.lima/vm-run.sh schemathesis-authz-ci` runs both jobs in the VM that `lima.yaml` describes.

## The code under test

`before/` holds the definition, the server and the Schemathesis configuration before the fixes. `fixes/` holds the eight fixes as patches, numbered in the order they are applied. Every run copies `before/` and `auth.json` into a new directory under `results/work/`, applies the patches it needs with `patch -p1`, and starts a new server from that directory.

| Patch | What it changes |
|---|---|
| `1-document-statuses` | The definition documents the 400, 401, 404, 409 and 422 responses the server returns |
| `2-refund-amount-minimum` | The refund amount has `minimum: 1` in the definition |
| `3-quantity-maximum` | `quantity` has a maximum of 100 in the definition and in the server |
| `4-refund-amount-integer` | The server accepts any integer refund amount from 1, as the definition does |
| `5-method-not-allowed` | The server answers 405 with an `Allow` header to methods the definition does not list |
| `6-product-ids` | `schemathesis.toml` gives the product IDs to the path parameter of `GET /products/{id}` |
| `7-order-items` | The order carries its items with their IDs, in the server and in the definition |
| `8-product-id-example` | The definition has an existing product ID as the example of `productId` |

The server requires a bearer token on every operation except `GET /products/{id}`, which the definition marks with `security: []`, and lets only the owner read or change an order, its items, invoices and refunds. `FLAWS=invoices-no-auth` removes the authentication of `GET /invoices`, and `FLAWS=get-order-no-owner` the owner check of `GET /orders/{id}`. `POST /v1/login`, which is not in the definition, returns a new token for alice or bob. At start the server has two products and one order of bob. Each line of its access log has the method, the path, the user the bearer token belongs to (`-` without a token, `invalid` for a token it did not issue), the status and the `X-Schemathesis-TestCaseId` header.

`auth.json` logs in alice and bob through `loginEndpointAuth`. `schemathesis.toml` lists alice and bob as `peers`, gives `productId` in the request body the two product IDs, sets `continue-on-failure` so a scenario keeps running after a failure, and turns off the cache and the example database.

## Runs

| Run | Code | Server | Options and configuration |
|---|---|---|---|
| `section4/0-before` | Before the fixes | | |
| `section4/<n>-<fix>` | Patches 1 to n | | |
| `section5/fail-on-off` | Patches 1 to 5, 7 and 8 | | |
| `section5/fail-on-on` | Patches 1 to 5, 7 and 8 | | `[warnings] fail-on = true` |
| `section5/baseline-1-record` | Before the fixes | | `--baseline baseline.json --continue-on-failure --baseline-update`, no baseline file yet |
| `section5/baseline-2-record-again` | The same copy | | The same options again |
| `section5/baseline-3-check` | The same copy | | `--baseline baseline.json` |
| `section5/baseline-4-invoices-no-auth` | The same copy | `invoices-no-auth` | `--baseline baseline.json` |
| `section5/baseline-fail-on` | Before the fixes, with `baseline.json` after the second recording | | `--baseline baseline.json` and `[warnings] fail-on = true` |
| `section5/invoices-no-auth` | All eight patches | `invoices-no-auth` | |
| `section5/get-order-no-owner` | All eight patches | `get-order-no-owner` | |

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `<run>/run.txt` | Schemathesis output, ending with its exit code |
| `<run>/run-access.log` | Access log of the server during the run |
| `section5/baseline-1-record/baseline.json`, `section5/baseline-2-record-again/baseline.json` | The baseline file after each recording |
| `section4/8-product-id-example/operations.md` | Requests of the run after the eight fixes by operation: 2xx to alice, and the requests without credentials, with invalid credentials and sent as bob, with their statuses |
| `summary.md` | The tables of the summary |

## Pinned versions

Schemathesis and Python in `run-all.sh`, Express in `package.json` with a lockfile, Node and uv in `lima.yaml` and in `.github/workflows/schemathesis-authz-ci.yml`.
