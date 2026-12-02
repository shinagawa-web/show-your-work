import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
const has = (path) => existsSync(`${dir}/${path}`);

const between = (text, start, end) => {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => start.test(l));
  if (from < 0) return [];
  const to = lines.findIndex((l, n) => n > from && end.test(l));
  return lines.slice(from, to < 0 ? undefined : to);
};
const RULE = /^=+ [A-Z][A-Z ]+ =+$/;
const HEADING = /^_+ (.+?) _+$/;

const result = (name) => {
  const text = readFileSync(`${dir}/${name}/run.txt`, 'utf8');
  const failures = between(text, /^=+ FAILURES =+$/, RULE);
  const warnings = between(text, /^=+ WARNINGS =+$/, RULE);
  const found = [];
  let operation = '';
  for (const line of failures) {
    const heading = line.match(HEADING);
    if (heading) operation = heading[1];
    const code = line.match(/^- (ST\d+) /);
    if (code) found.push(`${operation} ${code[1]}`);
  }
  let warning = '';
  for (const line of warnings) {
    const title = line.match(/^(\S[^:]+): /);
    if (title) warning = title[1];
    const op = line.match(/^ {2}- (.+)$/);
    if (op && warning) found.push(`${warning}: ${op[1]}`);
  }
  return {
    text,
    exitCode: Number(text.match(/^exit code: (\d+)$/m)?.[1] ?? NaN),
    seed: text.match(/^Seed: (\d+)$/m)?.[1] ?? '',
    found: [...new Set(found)],
    codes: [...new Set(found.filter((f) => / ST\d+$/.test(f)).map((f) => f.split(' ').at(-1)))],
    recorded: text.match(/^ {2}Recorded: (\d+)$/m)?.[1] ?? '',
    failures,
    warnings,
    summary: between(text, /^=+ SUMMARY =+$/, /^exit code: /),
  };
};

const block = (lines) => ['```text', ...lines, '```'].join('\n');
const list = (items) => items.map((i) => `\`${i}\``).join('<br>');

const out = [];
const invalid = [];
const load = (name) => {
  const r = result(name);
  if (![0, 1].includes(r.exitCode) || !r.seed) invalid.push(`${name} did not finish (exit code ${r.exitCode})`);
  return r;
};

const steps = [
  ['0-before', 'Before the fixes'],
  ['1-document-statuses', '1. Document the 400, 401, 404, 409 and 422 responses'],
  ['2-refund-amount-minimum', '2. `minimum: 1` on the refund amount'],
  ['3-quantity-maximum', '3. Maximum of 100 on `quantity`, in the definition and the server'],
  ['4-refund-amount-integer', '4. The server accepts any integer refund amount from 1'],
  ['5-method-not-allowed', '5. 405 with `Allow` for methods the definition does not list'],
  ['6-product-ids', '6. Product IDs for `GET /products/{id}` in `schemathesis.toml`'],
  ['7-order-items', '7. Items with their IDs in the order'],
  ['8-product-id-example', '8. A product ID as the example of `productId`'],
];

if (has('section4')) {
  const runs = steps.map(([name]) => load(`section4/${name}`));
  const before = runs[0];
  const after = runs.at(-1);

  out.push('## Section 4 (job `4`)', '');
  out.push('### Before the fixes', '');
  out.push('The operation and failure code lines of the FAILURES section, as printed:', '');
  out.push(block(before.failures.filter((l) => HEADING.test(l) || /^- ST\d+ /.test(l))), '');
  out.push('The WARNINGS and SUMMARY sections:', '');
  out.push(block([...before.warnings, ...before.summary].map((l) => l.trimEnd())), '');

  out.push('### Each fix', '');
  out.push(
    'Each row is one `schemathesis run` with every default check, against the definition, server and configuration before the fixes with that fix and all the fixes above it applied. Disappeared and New compare its failures (operation and code) and warnings (warning and operation) with the row above.',
    '',
  );
  out.push('| Fix | Disappeared | New | Exit code |', '|---|---|---|--:|');
  runs.forEach((r, i) => {
    const prev = i ? runs[i - 1].found : [];
    out.push(`| ${steps[i][1]} | ${list(prev.filter((f) => !r.found.includes(f)))} | ${list(r.found.filter((f) => !prev.includes(f)))} | ${r.exitCode} |`);
  });
  out.push('');

  out.push('### After the eight fixes', '');
  out.push(block(after.summary.map((l) => l.trimEnd())), '');
}

const conditions5 = [
  ['fail-on-off', 'After the fixes except 6, without `fail-on`', 0],
  ['fail-on-on', 'After the fixes except 6, with `[warnings] fail-on = true`', 1],
  ['baseline-1-record', 'Before the fixes, `--continue-on-failure --baseline-update`, no baseline file yet', 1],
  ['baseline-2-record-again', 'Before the fixes, `--continue-on-failure --baseline-update` again', ''],
  ['baseline-3-check', 'Before the fixes, `--baseline`', 0],
  ['baseline-4-invoices-no-auth', 'Before the fixes, `GET /invoices` without authentication, `--baseline`', 1],
  ['baseline-fail-on', 'Before the fixes, `--baseline` and `[warnings] fail-on = true`', 1],
  ['invoices-no-auth', 'After the eight fixes, `GET /invoices` without authentication', 1],
  ['get-order-no-owner', 'After the eight fixes, `GET /orders/{id}` without the owner check', 1],
];

const entry = (r, code) => {
  const lines = r.failures;
  const at = lines.findIndex((l) => l.startsWith(`- ${code} `));
  if (at < 0) return [`(no ${code} in the output)`];
  let from = at;
  while (from > 0 && !/^\d+\. Test Case ID: /.test(lines[from])) from -= 1;
  let heading = from;
  while (heading > 0 && !HEADING.test(lines[heading])) heading -= 1;
  let to = at + 1;
  while (to < lines.length && !/^\d+\. Test Case ID: /.test(lines[to]) && !HEADING.test(lines[to])) to += 1;
  return [lines[heading], ...lines.slice(from, to)].map((l) => l.trimEnd());
};

if (has('section5')) {
  const runs = Object.fromEntries(conditions5.map(([name]) => [name, load(`section5/${name}`)]));

  out.push('## Section 5 (job `5`)', '');
  out.push(
    'Each row is one `schemathesis run` with every default check. The predicted exit code was written before the run; the failure codes are those in the FAILURES section of its output, and Recorded is the `Recorded:` line of its Baseline summary. The four baseline rows run in order on one copy of the code before the fixes and share its `baseline.json`; the `fail-on` row with `--baseline` uses that file after the second recording.',
    '',
  );
  out.push('| Condition | Predicted exit code | Exit code | Failure codes | Recorded |', '|---|--:|--:|---|--:|');
  for (const [name, label, predicted] of conditions5) {
    const r = runs[name];
    out.push(`| ${label} | ${predicted} | ${r.exitCode} | ${r.codes.join(', ')} | ${name.startsWith('baseline-') && name !== 'baseline-fail-on' ? r.recorded : ''} |`);
  }
  out.push('');

  out.push('### After the eight fixes, `GET /invoices` without authentication: ST401', '');
  out.push(block(entry(runs['invoices-no-auth'], 'ST401')), '');
  out.push('### After the eight fixes, `GET /orders/{id}` without the owner check: ST402', '');
  out.push(block(entry(runs['get-order-no-owner'], 'ST402')), '');
}

for (const reason of invalid) out.push(`RUN INVALID: ${reason}`);
writeFileSync(`${dir}/summary.md`, out.join('\n'));
if (invalid.length) process.exit(1);
