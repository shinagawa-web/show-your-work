# openapi-lint-getting-started

This adds Redocly CLI to an existing OpenAPI definition of a small orders API, step by step: lint with no config, ignore the existing findings, and add a configurable rule. After the ignore file and after the rule, it lints one change at a time on top of the ignore file.

## Run

`.github/workflows/openapi-lint-getting-started.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab.

The `s3-s5` job (named after the article sections that use its output) runs `./run-all.sh`, writes `results/summary.md` to the job summary and to a comment on the open pull request of the branch (the same comment is overwritten on every run), and uploads `results/` as the `openapi-lint-getting-started-results` artifact.

The job fails when the verification cannot be done (an install fails, no ignore file is generated, or the lint with the ignore file does not pass). `results/summary.md` then holds a `RUN INVALID` line.

## Steps

`run-all.sh` runs these in order. Each lint runs in its own copy of `openapi.yaml` under `results/work/`, so the folder itself has no ignore file.

| Step | What it does |
|---|---|
| Section 3 | Lints `openapi.yaml` with no config file |
| Section 4 | Generates `.redocly.lint-ignore.yaml` with `redocly.yaml`, lints again with it, then applies one change from `scripts/patch.mjs` (a string `quantity` example) and lints |
| Section 5 | Lints with `redocly.yaml` and no ignore file, then applies one change from `scripts/patch.mjs` (`updated_at` in `Order`) on top of the ignore file and lints |

`openapi.yaml` has these findings on purpose: an example value that does not match its schema, a duplicated `operationId`, a path parameter that is not defined, operations without `summary`, no `license` in `info`, and a snake_case property in `Order`.

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `section3-lint.txt`, `section3-lint.json` | Lint output with no config file |
| `section4-generate.txt` | Output of `--generate-ignore-file` |
| `section4-lint-ignore.yaml` | The generated ignore file |
| `section4-lint.txt`, `section4-lint.json` | Lint output with the ignore file |
| `section4-warn-only.txt` | Lint output after the string `quantity` example is added |
| `section5-lint.txt`, `section5-lint.json` | Lint output with `redocly.yaml` and no ignore file |
| `section5-error-in-excluded-schema.txt` | Lint output after `updated_at` is added to `Order` |
| `summary.md` | The tables of the summary |

Every `.txt` lint output ends with the exit code of the command.

## Pinned versions

Redocly CLI in `package.json`, with a lockfile. Node in `.github/workflows/openapi-lint-getting-started.yml`.
