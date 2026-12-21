// Recount only individual usage records. Never seed this total from a chart,
// a priced daily summary, the second machine's supplement or the estimate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { codexUsage, localDay, readUsageLedger } from './about-usage.mjs';
import { header, readTotals } from '../js/about-token-check.js';

const sha = data => createHash('sha256').update(data).digest('hex');
const csvFile = 'assets/data/about-tokens.csv';
const privateDir = join(homedir(), '.local/share/about-usage');
const snapshotFile = digest => join(privateDir, 'audit-' + digest + '.json');
const num = n => n.toLocaleString('en-US');

export function dailyCSV(ledger, cutoff) {
  assert.equal(new Date(cutoff).toISOString(), cutoff);
  const days = new Map(), requests = new Set();
  function add(timestamp, source, counts) {
    assert.ok(Number.isFinite(Date.parse(timestamp)) && Date.parse(timestamp) <= Date.parse(cutoff), 'Record outside the audit window');
    assert.ok(counts.every(n => Number.isSafeInteger(n) && n >= 0), 'Invalid token counter');
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total) return;
    const key = localDay(timestamp) + ',' + source;
    const row = days.get(key) || [0, 0, 0, 0, 0, 0];
    row[0]++;
    counts.forEach((n, i) => { row[i + 1] += n; });
    row[5] += total;
    days.set(key, row);
  }
  for (const m of Object.values(ledger.claude)) {
    assert.ok(m.request && !requests.has(m.request), 'Missing or duplicate Claude request');
    requests.add(m.request);
    add(m.timestamp, 'claude_message', [m.input, m.cacheWrite, m.cacheRead, m.output]);
  }
  for (const p of codexUsage(ledger)) {
    if (!p.session) assert.deepEqual(p.usage, p.last, 'Codex delta lacks a matching individual counter');
    const [input, cached, writes, output, reasoning] = p.usage;
    assert.ok(Number.isSafeInteger(reasoning) && reasoning >= 0 && reasoning <= output);
    add(p.timestamp, p.session ? 'codex_response' : 'codex_delta', [input - cached - writes, writes, cached, output]);
  }
  return [header, ...[...days.keys()].sort().map(key => key + ',' + days.get(key).join(','))].join('\n') + '\n';
}

function render(html, csv, digest, cutoff) {
  const report = readTotals(csv);
  const longDate = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US',
    { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const { total, records, sources, days, reads, early, output } = report;
  const values = {
    total: num(total), records: num(records), days: num(days), early: num(early),
    claude: num(sources.claude_message), codex: num(sources.codex_response + sources.codex_delta),
    cached: (100 * reads / total).toFixed(1) + '%', output: num(output),
    dates: longDate(report.first) + ' to ' + longDate(report.last)
  };
  const replace = (re, value) => {
    assert.equal(html.match(re)?.length, 1, 'Missing or duplicate audit marker ' + re);
    html = html.replace(re, (_, a, b) => a + value + b);
  };
  for (const [key, value] of Object.entries(values)) {
    replace(new RegExp('(<span data-count="' + key + '">)[^<]*(</span>)', 'g'), value);
  }
  replace(/(data-csv-hash=")[^"]*(")/g, sha(csv));
  replace(/(data-evidence-hash=")[^"]*(")/g, digest);
  replace(/(data-audit-cutoff=")[^"]*(")/g, cutoff);
  replace(/(href="assets\/data\/about-tokens.csv\?v=)[^"]*(")/g, sha(csv).slice(0, 12));
  return html;
}

function auditMetadata(html) {
  const digest = html.match(/data-evidence-hash="([a-f0-9]{64})"/)?.[1];
  const cutoff = html.match(/data-audit-cutoff="([^"]+)"/)?.[1];
  assert.ok(digest && new Date(cutoff).toISOString() === cutoff, 'Missing audit metadata');
  return { digest, cutoff };
}

export function checkAudit(html, replay = false) {
  const { digest, cutoff } = auditMetadata(html);
  const csv = readFileSync(csvFile, 'utf8');
  assert.ok(render(html, csv, digest, cutoff) === html, 'Recheck the About token counts and CSV checksum');
  if (replay) {
    const bytes = readFileSync(snapshotFile(digest));
    assert.equal(sha(bytes), digest, 'The private counters have changed');
    assert.ok(dailyCSV(JSON.parse(bytes), cutoff) === csv, 'The private counters differ from the public report');
  }
  return readTotals(csv);
}

if (import.meta.main) {
  let html = readFileSync('about.html', 'utf8');
  const write = process.argv.includes('--write');
  if (write) {
    const stats = JSON.parse(readFileSync('tools/about-stats.json'));
    const cutoff = process.env.ABOUT_USAGE_CUTOFF || new Date().toISOString();
    const previous = existsSync(csvFile) ? auditMetadata(html) : null;
    const ledgerImports = previous ? [snapshotFile(previous.digest)] : [];
    if (previous) {
      assert.ok(cutoff >= previous.cutoff, 'Refusing to move the audit cutoff backwards');
      checkAudit(html, true);
    }
    const { ledger } = await readUsageLedger({ stats, cutoff, ledgerImports });
    const csv = dailyCSV(ledger, cutoff);
    if (previous) assert.ok(readTotals(csv).total >= readTotals(readFileSync(csvFile, 'utf8')).total, 'Missing prior counters');
    const snapshot = JSON.stringify(ledger) + '\n';
    const digest = sha(snapshot);
    if (!existsSync(snapshotFile(digest))) writeFileSync(snapshotFile(digest), snapshot, { flag: 'wx', mode: 0o600 });
    assert.equal(sha(readFileSync(snapshotFile(digest))), digest);
    html = render(html, csv, digest, cutoff);
    writeFileSync(csvFile, csv);
    writeFileSync('about.html', html);
  }
  console.log(checkAudit(html, write || process.argv.includes('--replay')));
}
