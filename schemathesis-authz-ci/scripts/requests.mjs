import { readFileSync, writeFileSync } from 'node:fs';

const [dir] = process.argv.slice(2);
const access = readFileSync(`${dir}/run-access.log`, 'utf8')
  .split('\n')
  .map((line) => line.match(/^(\S+) (\S+) user=(\S+) status=(\d+) case=(\S+)$/))
  .filter(Boolean);

const unquote = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(1, -1);
  }
};

const records = new Map();
for (const chunk of readFileSync(`${dir}/vcr.yaml`, 'utf8').split('\n- id: ').slice(1)) {
  const id = chunk.slice(0, chunk.indexOf('\n')).replaceAll("'", '');
  const [meta, rest = ''] = chunk.split('\n  request:\n');
  const request = rest.split('\n  response:\n')[0];
  const body = request.match(/\n    body:\n      encoding: '[^']*'\n      string: (".*")$/m);
  const checks = [...meta.matchAll(/\n    - name: '([^']+)'\n      status: '([^']+)'/g)].map((m) => `${m[1]}: ${m[2]}`);
  const entry = { phase: meta.match(/\n  phase:\n    name: '([^']+)'/)?.[1] ?? '?', body: body ? unquote(body[1]) : '', checks };
  records.set(id, [...(records.get(id) ?? []), entry]);
}

const senders = { alice: 'alice', bob: 'bob', '-': 'no auth', invalid: 'invalid auth' };
const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
const short = (text) => (text.length > 80 ? `${text.slice(0, 80)}...` : text);

const operations = [
  ['POST', '/orders'],
  ['GET', '/orders'],
  ['GET', '/orders/{id}'],
  ['POST', '/orders/{id}/cancel'],
  ['GET', '/orders/{id}/items/{itemId}'],
  ['POST', '/refunds'],
  ['GET', '/invoices'],
  ['GET', '/products/{id}'],
];
const pattern = (path) => new RegExp(`^/v1${path.replace(/\{[^}]+\}/g, '[^/]+')}$`);
const UNDEFINED_METHOD = 'Methods the definition does not have, on its paths';
const OUTSIDE = 'Paths outside the definition (logins, the request before the phases)';
const operationOf = (method, path) => {
  const bare = path.split('?')[0];
  const matching = operations.filter(([, p]) => pattern(p).test(bare));
  if (!matching.length) return OUTSIDE;
  const exact = matching.find(([m]) => m === method);
  return exact ? `${exact[0]} ${exact[1]}` : UNDEFINED_METHOD;
};

const requests = access.map(([, method, path, user, status, id]) => {
  const record = id === '-' ? undefined : records.get(id)?.shift();
  return {
    phase: id === '-' ? '(no test case)' : (record?.phase ?? '(not in the VCR report)'),
    method,
    path,
    user,
    status: Number(status),
    body: record?.body ?? '',
    checks: record?.checks ?? [],
    operation: operationOf(method, path),
  };
});

const row = (r) =>
  `| ${r.phase} | ${r.method} | \`${cell(r.path)}\` | ${r.body ? `\`${cell(short(r.body))}\`` : ''} | ${senders[r.user] ?? r.user} | ${r.status} | ${cell(r.checks.join(', '))} |`;
const header = ['| Phase | Method | Path and query | Body | Sender | Status | Checks |', '|---|---|---|---|---|--:|---|'];

const groups = [...operations.map(([m, p]) => `${m} ${p}`), UNDEFINED_METHOD, OUTSIDE];
const counts = groups.map((group) => {
  const rs = requests.filter((r) => r.operation === group);
  const n = (f) => rs.filter(f).length;
  return `| ${group} | ${rs.length} | ${n((r) => r.user === 'alice' && r.status >= 200 && r.status < 300)} | ${n((r) => r.user === '-' && r.checks.length > 0 && r.phase === 'coverage')} | ${n((r) => r.user === '-' && r.checks.length > 0 && r.phase !== 'coverage')} | ${n((r) => r.user === '-' && r.checks.length === 0 && r.phase !== '(no test case)')} | ${n((r) => r.user === 'invalid')} | ${n((r) => r.user === 'bob')} |`;
});

const bobRows = requests.flatMap((r, i) => {
  if (r.user !== 'bob') return [];
  const alice = requests.slice(0, i).findLast((x) => x.user === 'alice');
  return [...(alice ? [row(alice)] : []), row(r)];
});

writeFileSync(
  `${dir}/requests.md`,
  [
    '# Requests of the base run',
    '',
    'Every request the API server received during the base run. The sender comes from the bearer token in the access log, the phase, body and checks from the VCR report entry with the same `X-Schemathesis-TestCaseId`. Requests without that header belong to no test case: the logins and the request Schemathesis sends to the server before the phases.',
    '',
    '## Requests by operation',
    '',
    'Requests without credentials are split into test cases sent without `Authorization` (a check ran on the response) and requests a check sent again without credentials (no check ran on the response). The coverage cases are the ones named "Missing `Authorization` at header". The fuzzing and stateful cases are those whose headers were generated in negative mode, which leaves out the required `Authorization` header.',
    '',
    '| Operation | Requests | 2xx to alice | Coverage cases without `Authorization` | Fuzzing and stateful cases without `Authorization` | Sent again without credentials | Invalid credentials | Sent as bob |',
    '|---|--:|--:|--:|--:|--:|--:|--:|',
    ...counts,
    `| Total | ${requests.length} | | | | | | |`,
    '',
    '## Requests sent as bob',
    '',
    'Each request sent as bob, after the last request sent as alice before it.',
    '',
    ...header,
    ...bobRows,
    '',
    '## All requests',
    '',
    'In the order the server received them.',
    '',
    ...header,
    ...requests.map(row),
    '',
  ].join('\n'),
);
