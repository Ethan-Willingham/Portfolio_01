import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { readTotals } from '../js/about-token-check.js';
import { dailyCSV } from './about-token-audit.mjs';
import { readUsageLedger } from './about-usage.mjs';

const cutoff = '2026-12-21T22:25:00.000Z';
const timestamp = '2026-07-23T04:59:00.000Z';
const usage = [100, 80, 5, 10, 3];
const point = { timestamp, cumulative: usage, last: usage };
const claude = { input: 2, cacheWrite: 5, cacheRead: 200, output: 6, request: 'request', timestamp };
const ledger = {
  claude: { message: claude },
  codex: { one: { a: point }, two: { a: point, b: point } },
  responses: { response: { timestamp, session: 'one', usage, cumulative: usage } }
};
const csv = dailyCSV(ledger, cutoff);
const report = readTotals(csv);
assert.deepEqual(report.sources, { claude_message: 213, codex_delta: 110, codex_response: 110 });
assert.equal(report.total, 433);
assert.equal(report.records, 3);
assert.equal(report.early, 433);
assert.equal(report.days, 1);
assert.equal(report.reads, 360);
assert.equal(report.output, 26);
assert.ok(!csv.includes('request'));
assert.throws(() => readTotals(csv + csv.split('\n')[1] + '\n'), /repeated/);
assert.throws(() => readTotals(csv.replace('213', '214')), /disagree/);
assert.throws(() => readTotals(csv.replace('claude_message', 'other')), /Invalid/);
assert.throws(() => dailyCSV(ledger, '2026-07-22T12:00:00.000Z'), /window/);
assert.throws(() => dailyCSV({ ...ledger, claude: { a: claude, b: claude } }, cutoff), /duplicate/);
assert.throws(() => dailyCSV({ ...ledger, codex: { two: { a: { ...point, last: null } } } }, cutoff), /individual/);
const dir = mkdtempSync(join(tmpdir(), 'audit-'));
try {
  const line = (type, payload) => JSON.stringify({ type, timestamp, payload });
  const log = [
    line('session_meta', { id: 'one' }),
    line('turn_context', { turn_id: 'turn', model: 'new-unpriced-model' }),
    line('token_usage_record', { thread_id: 'one', turn_id: 'turn', response_id: 'r',
      usage: { input_tokens: 100, output_tokens: 10 }, thread_token_usage: { input_tokens: 100, output_tokens: 10 } })
  ].join('\n');
  const collect = async () => (await readUsageLedger({ stats: { methodology: {} }, privateFile: join(dir, 'none'),
    codexRoots: [dir], claudeRoots: [], cutoff })).ledger;
  writeFileSync(join(dir, 'one.jsonl.zst'), zstdCompressSync(log));
  const first = dailyCSV(await collect(), cutoff);
  assert.equal(readTotals(first).total, 110);
  writeFileSync(join(dir, 'copy.jsonl'), log);
  assert.equal(dailyCSV(await collect(), cutoff), first);
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log('About token audit checks passed.');
