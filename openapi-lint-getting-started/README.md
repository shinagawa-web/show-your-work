# openapi-lint-getting-started

This adds Redocly CLI to an existing OpenAPI definition of a small orders API, step by step: lint with no config, fix the existing findings, and add a configurable rule with an ignore file for the property that is not renamed. After the fixes and after the ignore file, it lints changes on top of them.

## Run

`.github/workflows/openapi-lint-getting-started.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab.

The `s3-s5` job (named after the article sections that use its output) runs `./run-all.sh`, writes `results/summary.md` to the job summary and to a comment on the open pull request of the branch (the same comment is overwritten on every run), and uploads `results/` as the `openapi-lint-getting-started-results` artifact.

The job fails when the verification cannot be done (an install fails, the fixes cannot be applied or do not pass the lint, no ignore file is generated, or a lint with the generated ignore file does not pass). `results/summary.md` then holds a `RUN INVALID` line.

## Steps

`run-all.sh` runs these in order. Each step runs in its own directory under `results/work/`, so the folder itself has no ignore file. Section 5 starts from the fixed definition section 4 leaves, so it runs only together with section 4.

| Step | What it does |
|---|---|
| Section 3 | Lints `openapi.yaml` with no config file |
| Section 4 | Fixes the five findings of section 3 with `fix-existing-findings` from `scripts/patch.mjs` and lints with no config file. Then, on a copy, adds a string `quantity` example and lints |
| Section 5 | Copies `section5/redocly.yaml` into the section 4 directory and lints, generates `.redocly.lint-ignore.yaml` and lints again, then adds `updated_at` to `Order` with `scripts/patch.mjs` and lints |

`openapi.yaml` has these findings on purpose: a path parameter that is not defined, a duplicated `operationId`, an `enum` value that does not match its type, an example value that does not match its schema, an operation without a 4xx response, and a snake_case property in `Order`.

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `section3-lint.txt`, `section3-lint.json` | Lint output with no config file |
| `section4-fixed.txt` | Lint output after the five findings are fixed |
| `section4-warn-only.txt` | Lint output after the string `quantity` example is added |
| `section5-lint.txt`, `section5-lint.json` | Lint output after `redocly.yaml` is added to the section 4 directory |
| `section5-generate.txt` | Output of `--generate-ignore-file` with `redocly.yaml` |
| `section5-lint-ignore.yaml` | The generated ignore file |
| `section5-ignore-lint.txt` | Lint output with the ignore file |
| `section5-updated-at-in-order.txt`, `section5-updated-at-in-order.json` | Lint output after `updated_at` is added to `Order` |
| `summary.md` | The tables of the summary |

Every `.txt` lint output ends with the exit code of the command.

## Pinned versions

Redocly CLI in `package.json`, with a lockfile. Node in `.github/workflows/openapi-lint-getting-started.yml`.
