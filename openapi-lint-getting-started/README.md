# openapi-lint-getting-started

This adds Redocly CLI to an existing OpenAPI definition of a small orders API, step by step: lint with no config, ignore the existing findings, and add a configurable rule. After the ignore file and after the rule, it lints changes on top of the ignore file.

## Run

`.github/workflows/openapi-lint-getting-started.yml` runs it on GitHub Actions, on a push that changes this folder or from Run workflow in the Actions tab.

The `s3-s5` job (named after the article sections that use its output) runs `./run-all.sh`, writes `results/summary.md` to the job summary and to a comment on the open pull request of the branch (the same comment is overwritten on every run), and uploads `results/` as the `openapi-lint-getting-started-results` artifact.

The job fails when the verification cannot be done (an install fails, no ignore file is generated, or a lint with a generated ignore file does not pass). `results/summary.md` then holds a `RUN INVALID` line.

## Steps

`run-all.sh` runs these in order. Each step runs in its own directory under `results/work/`, so the folder itself has no ignore file. Section 5 starts from the directory section 4 leaves, so it runs only together with section 4.

| Step | What it does |
|---|---|
| Section 3 | Lints `openapi.yaml` with no config file |
| Section 4 | Generates `.redocly.lint-ignore.yaml` with no config file and lints again with it. Then, each on its own copy, applies one change from `scripts/patch.mjs` (`GET /orders/{id}/receipt` without its path parameter, or a string `quantity` example) and lints |
| Section 5 | Copies `section5/redocly.yaml` into the section 4 directory and lints, regenerates `.redocly.lint-ignore.yaml` and lints again, then applies one change from `scripts/patch.mjs` (`updated_at` in `Order`) and lints |

`openapi.yaml` has these findings on purpose: a path parameter that is not defined, a duplicated `operationId`, an `enum` value that does not match its type, an example value that does not match its schema, an operation without a 4xx response, and a snake_case property in `Order`.

## Outputs

Under `results/`:

| File | What it records |
|---|---|
| `section3-lint.txt`, `section3-lint.json` | Lint output with no config file |
| `section4-generate.txt` | Output of `--generate-ignore-file` |
| `section4-lint-ignore.yaml` | The generated ignore file |
| `section4-lint.txt`, `section4-lint.json` | Lint output with the ignore file |
| `section4-undefined-path-parameter.txt`, `section4-undefined-path-parameter.json` | Lint output after `GET /orders/{id}/receipt` without its path parameter is added |
| `section4-warn-only.txt` | Lint output after the string `quantity` example is added |
| `section5-lint.txt`, `section5-lint.json` | Lint output after `redocly.yaml` is added to the section 4 directory |
| `section5-generate.txt` | Output of `--generate-ignore-file` with `redocly.yaml` |
| `section5-lint-ignore.yaml` | The regenerated ignore file |
| `section5-regenerated-lint.txt` | Lint output with the regenerated ignore file |
| `section5-updated-at-in-order.txt`, `section5-updated-at-in-order.json` | Lint output after `updated_at` is added to `Order` |
| `summary.md` | The tables of the summary |

Every `.txt` lint output ends with the exit code of the command.

## Pinned versions

Redocly CLI in `package.json`, with a lockfile. Node in `.github/workflows/openapi-lint-getting-started.yml`.
