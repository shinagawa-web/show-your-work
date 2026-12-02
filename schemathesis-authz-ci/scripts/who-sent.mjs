import { readFileSync, readdirSync } from 'node:fs';

const dir = process.argv[2];
const report = (prefix) => {
  const name = readdirSync(`${dir}/report`).find((f) => f.startsWith(prefix));
  return readFileSync(`${dir}/report/${name}`, 'utf8');
};
const count = (values) => values.reduce((acc, v) => ({ ...acc, [v]: (acc[v] || 0) + 1 }), {});
const mentionsBob = (text) => /bob/i.test(text);

const stdout = readFileSync(`${dir}/run.txt`, 'utf8').split('\n');
const access = readFileSync(`${dir}/run-access.log`, 'utf8').split('\n').filter((l) => / user=bob /.test(l));

const har = JSON.parse(report('har-'));
const entries = har.log.entries;
const header = (entry, name) => entry.request.headers.find((h) => h.name.toLowerCase() === name)?.value;

const vcr = report('vcr-');
const vcrLines = vcr.split('\n');
const vcrAuthorization = vcrLines.flatMap((line, i) => (/^\s+"Authorization":$/.test(line) ? [vcrLines[i + 1].trim().replace(/^- /, '')] : []));

const bobRequests = access.map((line) => {
  const [method, path, , status] = line.split(' ');
  const matching = entries.filter(
    (e) => e.request.method === method && new URL(e.request.url).pathname + new URL(e.request.url).search === path && String(e.response.status) === status.replace('status=', ''),
  );
  return {
    accessLog: line,
    harEntriesWithSameRequestAndStatus: matching.map((e) => ({ authorization: header(e, 'authorization') ?? null, testCaseId: header(e, 'x-schemathesis-testcaseid') ?? null })),
  };
});

console.log(
  JSON.stringify(
    {
      stdout: { lines: stdout.length, linesMentioningBob: stdout.filter(mentionsBob) },
      har: {
        entries: entries.length,
        entriesMentioningBob: entries.filter((e) => mentionsBob(JSON.stringify(e))).length,
        entriesToLogin: entries.filter((e) => new URL(e.request.url).pathname.endsWith('/login')).length,
        authorizationValues: count(entries.map((e) => header(e, 'authorization') ?? '(none)')),
      },
      vcr: {
        interactions: vcrLines.filter((l) => l.startsWith('- id: ')).length,
        linesMentioningBob: vcrLines.filter(mentionsBob),
        authorizationValues: count(vcrAuthorization),
      },
      accessLog: { requestsAsBob: access },
      bobRequestsInHar: bobRequests,
    },
    null,
    2,
  ),
);
