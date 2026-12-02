import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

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
const CASE = /^\d+\. Test Case ID: /;
const REQUEST = /^\s+curl /;
const STATEFUL = 'Stateful tests';

const OPERATIONS = [
  'POST /orders',
  'GET /orders',
  'GET /orders/{id}',
  'POST /orders/{id}/cancel',
  'GET /orders/{id}/items/{itemId}',
  'POST /refunds',
  'GET /invoices',
  'GET /products/{id}',
];
const operationOf = (request) => {
  const method = request.match(/ -X (\S+)/)?.[1];
  const url = request.match(/'?(https?:\/\/[^'\s]+)'?\s*$/)?.[1];
  if (!method || !url) return request.trim();
  const path = new URL(url).pathname.replace(/^\/v1/, '');
  const operation = OPERATIONS.find((op) => {
    const [m, p] = op.split(' ');
    return m === method && new RegExp(`^${p.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(path);
  });
  return operation ?? `${method} ${path}`;
};

const parseCases = (failures) => {
  const cases = [];
  let heading = '';
  let current = null;
  for (const line of failures) {
    const h = line.match(HEADING);
    if (h) {
      heading = h[1];
      current = null;
      continue;
    }
    if (CASE.test(line)) {
      current = { heading, lines: [], codes: [], requests: [] };
      cases.push(current);
    }
    if (!current) continue;
    current.lines.push(line.trimEnd());
    const code = line.match(/^- (ST\d+) /);
    if (code) current.codes.push(code[1]);
    if (REQUEST.test(line)) current.requests.push(line.trim());
  }
  for (const c of cases) c.operation = c.heading === STATEFUL && c.requests.length ? operationOf(c.requests.at(-1)) : c.heading;
  return cases;
};

const result = (name) => {
  const text = readFileSync(`${dir}/${name}/run.txt`, 'utf8');
  const failures = between(text, /^=+ FAILURES =+$/, RULE);
  const warnings = between(text, /^=+ WARNINGS =+$/, RULE);
  const cases = parseCases(failures);
  const found = [];
  for (const c of cases) {
    const where = c.heading === STATEFUL ? `${STATEFUL}, ${c.operation}` : c.heading;
    for (const code of c.codes) found.push(`${where} ${code}`);
  }
  const warned = [];
  let warning = '';
  for (const line of warnings) {
    const title = line.match(/^(\S[^:]+): /);
    if (title) warning = title[1];
    const op = line.match(/^ {2}- (.+)$/);
    if (op && warning) warned.push(`${warning}: ${op[1]}`);
  }
  found.push(...warned);
  return {
    text,
    exitCode: Number(text.match(/^exit code: (\d+)$/m)?.[1] ?? NaN),
    seed: text.match(/^Seed: (\d+)$/m)?.[1] ?? '',
    cases,
    found: [...new Set(found)],
    warned: [...new Set(warned)],
    codes: [...new Set(cases.flatMap((c) => c.codes))],
    recorded: text.match(/^ {2}Recorded: (\d+)$/m)?.[1] ?? '',
    failures,
    warnings,
    summary: between(text, /^=+ SUMMARY =+$/, /^exit code: /),
  };
};

const access = (name) =>
  readFileSync(`${dir}/${name}/run-access.log`, 'utf8').split('\n')
    .map((line) => line.match(/^(\S+) (\S+) user=(\S+) status=(\d+) case=(\S+)$/)).filter(Boolean)
    .map(([, method, path, user, status]) => ({ method, path: path.split('?')[0], user, status: Number(status) }));
const requestsTo = (log, operation) => {
  const [method, path] = operation.split(' ');
  const pattern = new RegExp(`^/v1${path.replace(/\{[^}]+\}/g, '[^/]+')}$`);
  return log.filter((r) => r.method === method && pattern.test(r.path));
};

const block = (lines) => ['```text', ...lines, '```'].join('\n');
const list = (items) => items.map((i) => `\`${i}\``).join('<br>');
const uniq = (items) => [...new Set(items)];

const out = [];
const invalid = [];
const load = (name) => {
  const r = result(name);
  if (![0, 1].includes(r.exitCode) || !r.seed) invalid.push(`${name} did not finish (exit code ${r.exitCode})`);
  return r;
};

const statefulBlocks = (entries) => {
  for (const [label, r] of entries) {
    const cases = r.cases.filter((c) => c.heading === STATEFUL);
    if (!cases.length) continue;
    out.push(`#### ${label}`, '');
    out.push(
      block(cases.flatMap((c) => [
        ...c.lines.filter((l) => CASE.test(l) || /^- ST\d+ /.test(l) || /^\[\d{3}\] /.test(l) || REQUEST.test(l)).map((l) => l.trim()),
        `  operation of the last request: ${c.operation}`,
      ])),
      '',
    );
  }
};

const steps = [
  ['0-before', 'Before the fixes'],
  ['1-required-auth', '1. `GET /orders/{id}/items/{itemId}` behind `authenticate`'],
  ['2-quantity-minimum', '2. `quantity` from 1'],
  ['3-quantity-maximum', '3. `quantity` up to 100'],
  ['4-method-not-allowed', '4. 405 with `Allow` for methods the definition does not list'],
  ['5-refund-order-id-type', '5. `POST /refunds` checks that `orderId` is a string'],
  ['6-json-error-handler', '6. Errors answered in JSON'],
  ['7-amount-number', '7. `amount` of an order as a number'],
];

const DECLARED = new Set(OPERATIONS);
const undeclaredMethods = (r) => uniq(r.cases.map((c) => c.heading).filter((h) => /^[A-Z]+ \/(orders|refunds|invoices)$/.test(h) && !DECLARED.has(h)));
const leaks = [
  ['`GET /orders/{id}/items/{itemId}` is registered before `authenticate`, with `optionalAuthenticate`', 'ST401 on `GET /orders/{id}/items/{itemId}`', () => ['GET /orders/{id}/items/{itemId}']],
  ['`POST /orders` accepts a `quantity` of 0 (`quantity < 0`)', 'ST201 on `POST /orders`', () => ['POST /orders']],
  ['`POST /orders` rejects a `quantity` of 100 (`quantity >= 100`)', 'ST202 on `POST /orders`', () => ['POST /orders']],
  ['No 405 for methods the definition does not list', 'ST204 on `/orders`, `/refunds` and `/invoices`', undeclaredMethods],
  ['`POST /refunds` calls `orderId.toLowerCase()` without checking that `orderId` is a string', 'ST101 and ST103 on `POST /refunds`', () => ['POST /refunds']],
  ['No JSON error handler: the default error handler of Express answers', 'ST105 on `POST /orders` and `POST /refunds`', () => ['POST /orders', 'POST /refunds']],
  ['`orderView` returns `amount` as a string', 'ST108 on `POST /orders`, `GET /orders`, `GET /orders/{id}` and `POST /orders/{id}/cancel`', () => ['POST /orders', 'GET /orders', 'GET /orders/{id}', 'POST /orders/{id}/cancel']],
];
const codesOn = (r, operations, stateful) => {
  const lines = operations.map((op) => {
    const codes = uniq(r.cases.filter((c) => (c.heading === STATEFUL) === stateful && c.operation === op).flatMap((c) => c.codes));
    return codes.length ? `\`${op}\`: ${codes.join(', ')}` : '';
  }).filter(Boolean);
  return lines.length ? lines.join('<br>') : 'none';
};

if (has('section4')) {
  const runs = steps.map(([name]) => load(`section4/${name}`));
  const before = runs[0];
  const after = runs.at(-1);

  out.push('## Section 4 (job `4`)', '');
  out.push('### Before the fixes', '');
  out.push(
    'The leaks put into the server, the failures predicted before the run, and the failure codes the run reported on the operations of each leak: under the heading of the operation in the FAILURES section, and under `Stateful tests` where the last request of the failed test case is to that operation.',
    '',
  );
  out.push('| Leak | Predicted | Codes under the operation | Codes in Stateful tests |', '|---|---|---|---|');
  for (const [leak, predicted, operations] of leaks) {
    const ops = operations(before);
    out.push(`| ${leak} | ${predicted} | ${codesOn(before, ops, false)} | ${codesOn(before, ops, true)} |`);
  }
  out.push('');

  const items = requestsTo(access('section4/0-before'), 'GET /orders/{id}/items/{itemId}');
  out.push('Requests to `GET /orders/{id}/items/{itemId}` in the API server access log of the run before the fixes:', '');
  out.push('| Sender | 2xx |', '|---|--:|');
  out.push(`| alice | ${items.filter((r) => r.user === 'alice' && r.status >= 200 && r.status < 300).length} |`, '');

  out.push('The operation and failure code lines of the FAILURES section, as printed:', '');
  out.push(block(before.failures.filter((l) => HEADING.test(l) || /^- ST\d+ /.test(l))), '');
  out.push('The WARNINGS and SUMMARY sections:', '');
  out.push(block([...before.warnings, ...before.summary].map((l) => l.trimEnd())), '');

  out.push('### Each fix', '');
  out.push(
    'Each row is one `schemathesis run` with every default check, against the server before the fixes with that fix and all the fixes above it applied. The definition and the configuration are the same in every row. Disappeared and New compare its failures (operation and code; for `Stateful tests`, the operation of the last request of the test case) and warnings (warning and operation) with the row above.',
    '',
  );
  out.push('| Fix | Disappeared | New | Exit code |', '|---|---|---|--:|');
  runs.forEach((r, i) => {
    const prev = i ? runs[i - 1].found : [];
    out.push(`| ${steps[i][1]} | ${list(prev.filter((f) => !r.found.includes(f)))} | ${list(r.found.filter((f) => !prev.includes(f)))} | ${r.exitCode} |`);
  });
  out.push('');

  out.push('### Failures in Stateful tests', '');
  out.push('The test case, failure code, response status and request lines of each failure under `Stateful tests`, as printed, with the operation of the last request:', '');
  statefulBlocks(runs.map((r, i) => [steps[i][1], r]));

  out.push('### After the seven fixes', '');
  out.push(block(after.summary.map((l) => l.trimEnd())), '');
}

const REMOVED = 'product ID example and dictionary removed';
const records = has('section5')
  ? readdirSync(`${dir}/section5`).filter((d) => /^baseline-fail-on-record-\d+$/.test(d)).map((d) => Number(d.split('-').at(-1))).sort((a, b) => a - b)
  : [];
const conditions5 = [
  ['fail-on-off', `After the seven fixes, ${REMOVED}, without \`fail-on\``, 0],
  ['fail-on-on', `After the seven fixes, ${REMOVED}, with \`[warnings] fail-on = true\``, 1],
  ['baseline-1-record', 'Before the fixes, `--continue-on-failure --baseline-update`, no baseline file yet', 1],
  ['baseline-2-record-again', 'Before the fixes, `--continue-on-failure --baseline-update` again', ''],
  ['baseline-3-check', 'Before the fixes, `--baseline`', 0],
  ['baseline-4-invoices-no-auth', 'Before the fixes, `GET /invoices` without authentication, `--baseline`', 1],
  ...records.map((n) => [`baseline-fail-on-record-${n}`, `Before the fixes, ${REMOVED}, \`--continue-on-failure --baseline-update\`, recording ${n}`, n === 1 ? 1 : '']),
  ['baseline-fail-on', `Before the fixes, ${REMOVED}, \`--baseline\` and \`[warnings] fail-on = true\``, 1],
  ['invoices-no-auth', 'After the seven fixes, `GET /invoices` without authentication', 1],
  ['get-order-no-owner', 'After the seven fixes, `GET /orders/{id}` without the owner check', 1],
];
const removedRuns = ['fail-on-off', 'fail-on-on', ...records.map((n) => `baseline-fail-on-record-${n}`), 'baseline-fail-on'];

const entry = (r, code) => {
  const lines = r.failures;
  const at = lines.findIndex((l) => l.startsWith(`- ${code} `));
  if (at < 0) return [`(no ${code} in the output)`];
  let from = at;
  while (from > 0 && !CASE.test(lines[from])) from -= 1;
  let heading = from;
  while (heading > 0 && !HEADING.test(lines[heading])) heading -= 1;
  let to = at + 1;
  while (to < lines.length && !CASE.test(lines[to]) && !HEADING.test(lines[to])) to += 1;
  return [lines[heading], ...lines.slice(from, to)].map((l) => l.trimEnd());
};

if (has('section5')) {
  const runs = Object.fromEntries(conditions5.map(([name]) => [name, load(`section5/${name}`)]));

  out.push('## Section 5 (job `5`)', '');
  out.push(
    `Each row is one \`schemathesis run\` with every default check. The predicted exit code was written before the run; the failure codes are those in the FAILURES section of its output, the warnings those in its WARNINGS section, and Recorded is the \`Recorded:\` line of its Baseline summary. The four baseline rows without \`fail-on\` run in order on one copy of the code before the fixes and share its \`baseline.json\`. In the rows marked ${REMOVED}, the copy has no \`example\` on \`productId\` of \`OrderInput\` in \`openapi.yaml\`, and no \`[dictionaries.products]\` or \`[parameters]\` in \`schemathesis.toml\`. The recordings with them run on their own copy until one records 0 (the second was predicted to), and the \`fail-on\` row then uses that \`baseline.json\`.`,
    '',
  );
  out.push('| Condition | Predicted exit code | Exit code | Failure codes | Warnings | Recorded |', '|---|--:|--:|---|---|--:|');
  for (const [name, label, predicted] of conditions5) {
    const r = runs[name];
    out.push(`| ${label} | ${predicted} | ${r.exitCode} | ${r.codes.join(', ')} | ${list(r.warned)} | ${r.recorded} |`);
  }
  out.push('');

  out.push(`### Runs with the ${REMOVED}: WARNINGS and SUMMARY`, '');
  for (const name of removedRuns) {
    const [, label] = conditions5.find(([n]) => n === name);
    out.push(`#### ${label}`, '');
    out.push(block([...runs[name].warnings, ...runs[name].summary, `exit code: ${runs[name].exitCode}`].map((l) => l.trimEnd())), '');
  }

  out.push('### After the seven fixes, `GET /invoices` without authentication: ST401', '');
  out.push(block(entry(runs['invoices-no-auth'], 'ST401')), '');
  out.push('### After the seven fixes, `GET /orders/{id}` without the owner check: ST402', '');
  out.push(block(entry(runs['get-order-no-owner'], 'ST402')), '');

  out.push('### Failures in Stateful tests', '');
  out.push('The test case, failure code, response status and request lines of each failure under `Stateful tests`, as printed, with the operation of the last request:', '');
  statefulBlocks(conditions5.map(([name, label]) => [label, runs[name]]));
}

const definition = readFileSync(new URL('../before/openapi.yaml', import.meta.url), 'utf8');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const withoutExample = (() => {
  const lines = definition.split('\n');
  const from = lines.indexOf('    OrderInput:');
  const at = lines.findIndex((l, i) => i > from && /^ +example: /.test(l));
  const end = lines.findIndex((l, i) => i > from && /^    [^ ]/.test(l));
  return from < 0 || at < 0 || (end >= 0 && at > end) ? null : lines.filter((_, i) => i !== at).join('\n');
})();
const compare = (data) => {
  if (sha256(data) === sha256(definition)) return 'yes';
  if (withoutExample !== null && sha256(data) === sha256(withoutExample)) return 'no (product ID example removed)';
  return 'no';
};
const copies = ['section4', 'section5']
  .filter((s) => has(`work/${s}`))
  .flatMap((s) => readdirSync(`${dir}/work/${s}`).sort().map((d) => `${s}/${d}`))
  .filter((d) => has(`work/${d}/openapi.yaml`));
if (copies.length) {
  out.push('## Definition used by each run', '');
  out.push('Whether the sha256 of `openapi.yaml` in the copy each run used is the same as that of `before/openapi.yaml`. Where it differs, whether it is the same as `before/openapi.yaml` with only the `example` of `productId` in `OrderInput` removed. The four baseline runs without `fail-on` share the copy `section5/baseline`, and the recordings and the check with `fail-on` share `section5/baseline-fail-on`.', '');
  out.push('| Copy | Same as `before/openapi.yaml` |', '|---|---|');
  for (const d of copies) out.push(`| \`${d}\` | ${compare(readFileSync(`${dir}/work/${d}/openapi.yaml`, 'utf8'))} |`);
  out.push('');
}

for (const reason of invalid) out.push(`RUN INVALID: ${reason}`);
writeFileSync(`${dir}/summary.md`, out.join('\n'));
if (invalid.length) process.exit(1);
