import { readFileSync, writeFileSync } from 'node:fs';

const [dir] = process.argv.slice(2);
const access = readFileSync(`${dir}/all-checks-access.log`, 'utf8').split('\n')
  .map((line) => line.match(/^(\S+) (\S+) user=(\S+) status=(\d+) case=(\S+)$/)).filter(Boolean)
  .map(([, method, path, user, status]) => ({ method, path: path.split('?')[0], user, status: Number(status) }));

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
const matches = ([method, path]) => {
  const pattern = new RegExp(`^/v1${path.replace(/\{[^}]+\}/g, '[^/]+')}$`);
  return (r) => r.method === method && pattern.test(r.path);
};
const statuses = (rs) => {
  const counts = new Map();
  for (const r of rs) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a - b).map(([s, n]) => `${s}: ${n}`).join(', ');
};
const pair = (rs) => [rs.length, statuses(rs)];

const rows = operations.map((op) => {
  const rs = access.filter(matches(op));
  const by = (user) => rs.filter((r) => r.user === user);
  const alice2xx = by('alice').filter((r) => r.status >= 200 && r.status < 300).length;
  return `| ${op.join(' ')} | ${alice2xx} | ${[...pair(by('-')), ...pair(by('invalid')), ...pair(by('bob'))].join(' | ')} |`;
});

writeFileSync(
  `${dir}/operations.md`,
  [
    '# Requests by operation, base run with every default check',
    '',
    'Counted from the API server access log. The sender comes from the bearer token: no `Authorization` header, a token the server did not issue, or the user the token belongs to. Statuses are given as `status: requests`.',
    '',
    '| Operation | 2xx to alice | Without credentials | Statuses without credentials | Invalid credentials | Statuses with invalid credentials | Sent as bob | Statuses sent as bob |',
    '|---|--:|--:|---|--:|---|--:|---|',
    ...rows,
    '',
  ].join('\n'),
);
