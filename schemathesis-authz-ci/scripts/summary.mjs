import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
const read = (path) => readFileSync(`${dir}/${path}`, 'utf8');
const has = (path) => existsSync(`${dir}/${path}`);

const runs = (name) =>
  readdirSync(`${dir}/${name}`)
    .filter((f) => /^run-\d+\.txt$/.test(f))
    .map((f) => Number(f.match(/\d+/)[0]))
    .sort((a, b) => a - b)
    .map((i) => {
      const text = read(`${name}/run-${i}.txt`);
      const access = read(`${name}/run-${i}-access.log`).split('\n');
      return {
        i,
        text,
        exitCode: Number(text.match(/^exit code: (\d+)$/m)?.[1] ?? NaN),
        codes: [...new Set([...text.matchAll(/^- (ST\d+) /gm)].map((m) => m[1]))],
        seed: text.match(/^Seed: (\d+)$/m)?.[1] ?? '',
        bobReads: access.filter((l) => /^GET \S+ user=bob /.test(l)).length,
        bobOrderReads: access.filter((l) => /^GET \/v1\/orders\/[^/\s?]+ user=bob /.test(l)).length,
      };
    });

const section = (text, start, end) => {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.includes(start));
  if (from < 0) return '';
  const to = end ? lines.findIndex((l, n) => n > from && l.includes(end)) : -1;
  return lines.slice(from, to < 0 ? undefined : to).join('\n').trimEnd();
};
const block = (text) => ['```text', text, '```'].join('\n');

const conditions3 = [
  ['section3-base', 'Base'],
  ['section3-a1-invoices-no-auth', 'A1: `GET /invoices` without authentication'],
  ['section3-a2-get-order-no-owner', 'A2: `GET /orders/{id}` without the owner check'],
  ['section3-b3-no-user', 'B3: A2, and no `user` under `[auth.wfc]`'],
  ['section3-b4-no-product-dictionary', 'B4: A2, and no dictionary for `productId`'],
];
const conditions4 = [
  ['section4-a3-cancel-no-owner', 'A3: cancel without the owner check'],
  ['section4-a4-refund-no-owner', 'A4: refund without the owner check of the order'],
  ['section4-b1-list-all-orders', "B1: A2, and `GET /orders` returns every user's orders"],
  ['section4-b2-can-cancel', 'B2: A2, and `canCancel` in the order (true for the owner, false for others)'],
];
const label = (list, name) => list.find(([n]) => n === name)[1];

const out = [];
const repeatsFile = [];
const invalid = [];

const repeatLines = (name, rs) => {
  for (const r of rs) {
    if (![0, 1].includes(r.exitCode) || !r.seed) invalid.push(`${name} run ${r.i} did not finish (exit code ${r.exitCode})`);
  }
  repeatsFile.push(`## ${name}`, 'run exit_code codes bob_reads bob_order_reads seed');
  for (const r of rs) repeatsFile.push(`${r.i} ${r.exitCode} ${r.codes.join(',') || '-'} ${r.bobReads} ${r.bobOrderReads} ${r.seed}`);
  repeatsFile.push('');
};

if (has('section3-base')) {
  const all = Object.fromEntries(conditions3.map(([name]) => [name, runs(name)]));
  for (const [name] of conditions3) repeatLines(name, all[name]);
  const first = (name) => all[name][0];

  out.push('## Section 3 (job `s3`)', '');
  out.push(
    'Each condition runs `schemathesis run` with `--checks ignored_auth,object_level_authorization` against its own server. The outputs below are from run 1 of each condition.',
    '',
  );

  out.push('### Base: end of the output', '');
  out.push(block(section(first('section3-base').text, '=== SUMMARY ===')), '');

  for (const name of ['section3-a1-invoices-no-auth', 'section3-a2-get-order-no-owner']) {
    out.push(`### ${label(conditions3, name)}: failures`, '');
    out.push(block([section(first(name).text, '=== FAILURES ===', '=== WARNINGS ==='), '', `exit code: ${first(name).exitCode}`].join('\n')), '');
  }

  out.push('### B3 and B4: exit code and reads sent as bob', '');
  out.push('Reads sent as bob are the `GET` lines with `user=bob` in the access log of the API server during the run.', '');
  out.push('| Condition | Exit code | Reads sent as bob |', '|---|--:|--:|');
  for (const name of ['section3-b3-no-user', 'section3-b4-no-product-dictionary']) {
    out.push(`| ${label(conditions3, name)} | ${first(name).exitCode} | ${first(name).bobReads} |`);
  }
  out.push('');

  if (!has('section3-who-sent/who-sent.json')) invalid.push('the base run with HAR and VCR reports left no who-sent.json');
  if (has('section3-who-sent/who-sent.json')) {
    const w = JSON.parse(read('section3-who-sent/who-sent.json'));
    const values = (o) => Object.entries(o).map(([k, v]) => `${k.replaceAll('"', '')}: ${v}`).join(', ');
    out.push('### Where a request sent as bob can be seen', '');
    out.push('One more base run, with `--report har,vcr`. For each place, the lines that mention bob and the `Authorization` values recorded.', '');
    out.push('| Place | Requests recorded | Lines mentioning bob | `Authorization` values |', '|---|--:|--:|---|');
    out.push(`| Schemathesis output | | ${w.stdout.linesMentioningBob.length} | |`);
    out.push(`| HAR report | ${w.har.entries} | ${w.har.entriesMentioningBob} | ${values(w.har.authorizationValues)} |`);
    out.push(`| VCR report | ${w.vcr.interactions} | ${w.vcr.linesMentioningBob.length} | ${values(w.vcr.authorizationValues)} |`);
    out.push(`| API server access log | | ${w.accessLog.requestsAsBob.length} | |`);
    out.push('');
    out.push('Requests sent as bob in the access log, and the HAR entries with the same method, path, query and status:', '');
    out.push('| Access log line | HAR entries | Their `Authorization` values |', '|---|--:|---|');
    for (const r of w.bobRequestsInHar) {
      const auth = [...new Set(r.harEntriesWithSameRequestAndStatus.map((e) => e.authorization ?? '(none)'))].join(', ');
      out.push(`| \`${r.accessLog}\` | ${r.harEntriesWithSameRequestAndStatus.length} | ${auth} |`);
    }
    out.push('');
  }

  out.push('### Repeated runs', '');
  out.push('Each condition runs the number of times below, each with a new server, a new working directory and the seed Schemathesis picks.', '');
  out.push(
    '| Condition | Runs | Exit code 0 | Exit code 1 | Runs that reported ST401 | Runs that reported ST402 | Runs that sent `GET /orders/{id}` as bob at least once |',
    '|---|--:|--:|--:|--:|--:|--:|',
  );
  for (const [name, text] of conditions3) {
    const rs = all[name];
    const n = (f) => rs.filter(f).length;
    out.push(`| ${text} | ${rs.length} | ${n((r) => r.exitCode === 0)} | ${n((r) => r.exitCode === 1)} | ${n((r) => r.codes.includes('ST401'))} | ${n((r) => r.codes.includes('ST402'))} | ${n((r) => r.bobOrderReads > 0)} |`);
  }
  out.push('');
}

const tests = (name) => {
  const text = read(`${name}/tests.txt`);
  return {
    pass: Number(text.match(/^# pass (\d+)$/m)?.[1] ?? NaN),
    fail: Number(text.match(/^# fail (\d+)$/m)?.[1] ?? NaN),
    failed: [...text.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1]),
  };
};

if (has('section4-base')) {
  const all = Object.fromEntries(conditions4.map(([name]) => [name, runs(name)]));
  for (const [name] of conditions4) repeatLines(name, all[name]);

  out.push('## Section 4 (job `s4`)', '');
  out.push('### Schemathesis', '');
  out.push('`schemathesis run` with `--checks ignored_auth,object_level_authorization`, repeated for each condition.', '');
  out.push('| Condition | Runs | Exit code 0 | Runs that reported ST402 |', '|---|--:|--:|--:|');
  for (const [name, text] of conditions4) {
    const rs = all[name];
    out.push(`| ${text} | ${rs.length} | ${rs.filter((r) => r.exitCode === 0).length} | ${rs.filter((r) => r.codes.includes('ST402')).length} |`);
  }
  out.push('');

  out.push('### Own tests', '');
  out.push('`node --test tests/authz.test.mjs` against a new server for each condition. Each test sends requests as bob to an order alice created.', '');
  out.push('| Condition | Passed | Failed | Failed tests |', '|---|--:|--:|---|');
  for (const [name, text] of [['section4-base', 'Base'], ...conditions4]) {
    const t = tests(name);
    if (Number.isNaN(t.pass) || Number.isNaN(t.fail) || t.pass + t.fail !== 3) invalid.push(`the tests in ${name} did not all run`);
    out.push(`| ${text} | ${t.pass} | ${t.fail} | ${t.failed.join('<br>')} |`);
  }
  out.push('');
}

for (const reason of invalid) out.push(`RUN INVALID: ${reason}`);
writeFileSync(`${dir}/summary.md`, out.join('\n'));
writeFileSync(`${dir}/repeats.txt`, repeatsFile.join('\n'));
if (invalid.length) process.exit(1);
