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
  const body = request.match(/\n    body:\n      encoding: '[^']*'\n      string: (".*")\n/);
  const checks = [...meta.matchAll(/\n    - name: '([^']+)'\n      status: '([^']+)'/g)].map((m) => `${m[1]}: ${m[2]}`);
  const entry = { phase: meta.match(/\n  phase:\n    name: '([^']+)'/)?.[1] ?? '?', body: body ? unquote(body[1]) : '', checks };
  records.set(id, [...(records.get(id) ?? []), entry]);
}

const senders = { alice: 'alice', bob: 'bob', '-': 'no auth', invalid: 'invalid auth' };
const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
const short = (text) => (text.length > 80 ? `${text.slice(0, 80)}...` : text);

const rows = access.map(([, method, path, user, status, id]) => {
  const record = id === '-' ? undefined : records.get(id)?.shift();
  const phase = id === '-' ? '(no test case)' : (record?.phase ?? '(not in the VCR report)');
  return `| ${phase} | ${method} | \`${cell(path)}\` | ${record?.body ? `\`${cell(short(record.body))}\`` : ''} | ${senders[user] ?? user} | ${status} | ${cell(record?.checks.join(', ') ?? '')} |`;
});

writeFileSync(
  `${dir}/requests.md`,
  [
    '# Requests of the base run',
    '',
    'Every request the API server received during the base run, in the order it received them. The sender comes from the bearer token in the access log, the phase, body and checks from the VCR report entry with the same `X-Schemathesis-TestCaseId`. Requests without that header belong to no test case: the logins and the request Schemathesis sends to the server before the phases.',
    '',
    '| Phase | Method | Path and query | Body | Sender | Status | Checks |',
    '|---|---|---|---|---|--:|---|',
    ...rows,
    '',
  ].join('\n'),
);
