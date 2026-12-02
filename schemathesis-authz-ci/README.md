# schemathesis-authz-ci

Schemathesis reads the OpenAPI definition of a small orders API and runs every default check against an Express server that implements it. The definition and the Schemathesis configuration stay the same in every run except those that check `fail-on`, which remove what tells Schemathesis an existing product ID. The server starts with seven places where it departs from the definition, and seven fixes remove them one at a time. Further runs show which settings make a run fail in CI: `fail-on` for warnings, a baseline of known failures, and a server that lost an authentication or owner check.

## Run

`.github/workflows/schemathesis-authz-ci.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab. Each job is named after the section of the article it supplies.

| Job | What it runs |
|---|---|
| `4` | `./run-all.sh 4`: the server before the fixes, then each fix applied on top of the ones before it, once each |
| `5` | `./run-all.sh 5`: `fail-on`, the baseline runs, and the server after the fixes with one check removed, once each |
| `report` | Merges the results of the other jobs into `results/summary.md` |

Each job writes its part of `results/summary.md` to its job summary and uploads `results/` as an artifact named `schemathesis-authz-ci-<job>`. The `report` job writes the merged summary to its job summary, to a comment on the open pull request for the branch (the same comment is overwritten on every run), and to the `schemathesis-authz-ci-summary` artifact. A job fails when Schemathesis cannot be installed, a server does not start, a fix cannot be applied, or a Schemathesis run ends with an exit code other than 0 or 1. `results/summary.md` then holds a `RUN INVALID` line.

Locally, `.lima/vm-run.sh schemathesis-authz-ci` runs both jobs in the VM that `lima.yaml` describes.

## The code under test

`before/` holds the definition, the server before the fixes and the Schemathesis configuration. `fixes/` holds the seven fixes as patches to `server.mjs`, numbered in the order they are applied. Every run copies `before/` and `auth.json` into a new directory under `results/work/`, applies the patches it needs with `patch -p1`, and starts a new server from that directory.

| Patch | Before the patch | After the patch |
|---|---|---|
| `1-required-auth` | `GET /orders/{id}/items/{itemId}` is registered before `authenticate`, with `optionalAuthenticate`, which lets a request without a valid token through | The operation requires a bearer token like the other operations |
| `2-quantity-minimum` | `POST /orders` accepts a `quantity` from 0 | From 1, as the definition says |
| `3-quantity-maximum` | `POST /orders` accepts a `quantity` below 100 | Up to 100, as the definition says |
| `4-method-not-allowed` | Methods the definition does not list fall through to the 404 for unknown routes | 405 with an `Allow` header |
| `5-refund-order-id-type` | `POST /refunds` calls `orderId.toLowerCase()` without checking that `orderId` is a string | 400 when `orderId` is not a string, and the order is looked up by `orderId` as sent |
| `6-json-error-handler` | Errors such as a request body that is not valid JSON go to the default error handler of Express | An error handler answers them with a JSON body |
| `7-amount-number` | Orders carry `amount` as a string | As a number, as the definition says |

After the fixes, the server requires a bearer token on every operation except `GET /products/{id}`, which the definition marks with `security: []`, and lets only the owner read or change an order, its items, invoices and refunds. `FLAWS=invoices-no-auth` removes the authentication of `GET /invoices`, and `FLAWS=get-order-no-owner` the owner check of `GET /orders/{id}`. `POST /v1/login`, which is not in the definition, returns a new token for alice or bob. At start the server has two products and one order of bob. Each line of its access log has the method, the path, the user the bearer token belongs to (`-` without a token, `invalid` for a token it did not issue), the status and the `X-Schemathesis-TestCaseId` header.

`auth.json` logs in alice and bob through `loginEndpointAuth`. `schemathesis.toml` lists alice and bob as `peers`, gives the two product IDs to `productId` in the request body, sets `continue-on-failure` so a scenario keeps running after a failure, and turns off the cache and the example database.

## Runs

| Run | Code | Server | Options and configuration |
|---|---|---|---|
| `section4/0-before` | Before the fixes | | |
| `section4/<n>-<fix>` | Patches 1 to n | | |
| `section5/fail-on-off` | All seven patches, without the product IDs | | |
| `section5/fail-on-on` | All seven patches, without the product IDs | | `[warnings] fail-on = true` |
| `section5/baseline-1-record` | Before the fixes | | `--baseline baseline.json --continue-on-failure --baseline-update`, no baseline file yet |
| `section5/baseline-2-record-again` | The same copy | | The same options again |
| `section5/baseline-3-check` | The same copy | | `--baseline baseline.json` |
| `section5/baseline-4-invoices-no-auth` | The same copy | `invoices-no-auth` | `--baseline baseline.json` |
| `section5/baseline-fail-on-record-<n>` | Before the fixes, without the product IDs | | `--baseline baseline.json --continue-on-failure --baseline-update`, repeated on one copy until a recording records 0, at most five times |
| `section5/baseline-fail-on` | The same copy, with `baseline.json` after the last recording | | `--baseline baseline.json` and `[warnings] fail-on = true` |
| `section5/invoices-no-auth` | All seven patches | `invoices-no-auth` | |
| `section5/get-order-no-owner` | All seven patches | `get-order-no-owner` | |

Without the product IDs means that the copy has no `example` on `productId` of `OrderInput` in `openapi.yaml` (the examples of the responses keep theirs), and no `[dictionaries.products]` or `[parameters]` in `schemathesis.toml`. `run-all.sh` checks that none of the three is left and stops otherwise.

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `<run>/run.txt` | Schemathesis output, ending with its exit code |
| `<run>/run-access.log` | Access log of the server during the run |
| `section5/baseline-1-record/baseline.json`, `section5/baseline-2-record-again/baseline.json`, `section5/baseline-fail-on-record-<n>/baseline.json` | The baseline file after each recording |
| `section4/7-amount-number/operations.md` | Requests of the run after the seven fixes by operation: 2xx to alice, and the requests without credentials, with invalid credentials and sent as bob, with their statuses |
| `summary.md` | The tables of the summary |

## Pinned versions

Schemathesis and Python in `run-all.sh`, Express in `package.json` with a lockfile, Node and uv in `lima.yaml` and in `.github/workflows/schemathesis-authz-ci.yml`.
