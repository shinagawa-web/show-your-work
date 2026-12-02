import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
const read = (path) => readFileSync(`${dir}/${path}`, 'utf8');
const has = (path) => existsSync(`${dir}/${path}`);

const result = (name) => {
  const text = read(`${name}/run.txt`);
  const access = read(`${name}/run-access.log`).split('\n');
  return {
    text,
    exitCode: Number(text.match(/^exit code: (\d+)$/m)?.[1] ?? NaN),
    codes: [...new Set([...text.matchAll(/^- (ST\d+) /gm)].map((m) => m[1]))],
    seed: text.match(/^Seed: (\d+)$/m)?.[1] ?? '',
    bobOrderReads: access.filter((l) => /^GET \/v1\/orders\/[^/\s?]+ user=bob /.test(l)).length,
  };
};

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
];
const label = (list, name) => list.find(([n]) => n === name)[1];

const out = [];
const invalid = [];

const load = (list) => {
  const all = Object.fromEntries(list.map(([name]) => [name, result(name)]));
  for (const [name, r] of Object.entries(all)) {
    if (![0, 1].includes(r.exitCode) || !r.seed) invalid.push(`${name} did not finish (exit code ${r.exitCode})`);
  }
  return all;
};

if (has('section3-base')) {
  const all = load(conditions3);
  const first = (name) => all[name];

  out.push('## Section 3 (job `s3`)', '');
  out.push(
    'Each condition runs `schemathesis run` with `--checks ignored_auth,object_level_authorization` against its own server.',
    '',
  );

  out.push('### Base: end of the output', '');
  out.push(block(section(first('section3-base').text, '=== SUMMARY ===')), '');

  for (const name of ['section3-a1-invoices-no-auth', 'section3-a2-get-order-no-owner']) {
    out.push(`### ${label(conditions3, name)}: failures`, '');
    out.push(block([section(first(name).text, '=== FAILURES ===', '=== WARNINGS ==='), '', `exit code: ${first(name).exitCode}`].join('\n')), '');
  }

  out.push('### Exit code and `GET /orders/{id}` sent as bob', '');
  out.push('`GET /orders/{id}` sent as bob counts the `GET /v1/orders/<id>` lines with `user=bob` in the access log of the API server during the run.', '');
  out.push('| Condition | Exit code | `GET /orders/{id}` sent as bob |', '|---|--:|--:|');
  for (const [name, text] of conditions3) {
    out.push(`| ${text} | ${first(name).exitCode} | ${first(name).bobOrderReads} |`);
  }
  out.push('');

}

for (const reason of invalid) out.push(`RUN INVALID: ${reason}`);
writeFileSync(`${dir}/summary.md`, out.join('\n'));
if (invalid.length) process.exit(1);
