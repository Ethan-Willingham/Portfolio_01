#!/usr/bin/env node
/* Strict consistency check for every generated dataset used by about.html.
   update-about.mjs and update-about-live.sh run this before anything is pushed. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkAudit } from './about-token-audit.mjs';
import { addUsageDays } from './about-usage-refresh.mjs';

const REPO = process.cwd();
const errors = [];
const check = (ok, message) => { if (!ok) errors.push(message); };
const today = new Date().toISOString().slice(0, 10);
const json = path => JSON.parse(readFileSync(join(REPO, path), 'utf8'));
const data = path => {
  const raw = readFileSync(join(REPO, path), 'utf8');
  const match = raw.match(/window\.[A-Z_]+\s*=\s*(\{[\s\S]*\})\s*;?\s*$/m);
  if (!match) throw new Error(`cannot parse ${path}`);
  return JSON.parse(match[1]);
};
const sum = values => values.reduce((a, b) => a + b, 0);
const daysOld = day => Math.floor((Date.now() - Date.parse(day + 'T12:00:00')) / 86400000);
const generatedDaysOld = ts => (Date.now() / 1000 - ts) / 86400;

const models = json('tools/about-models.json');
const stats = json('tools/about-stats.json');
const ledger = json('tools/about-attribution-ledger.json');
const attr = data('js/git-attribution-data.js');
const hist = data('js/git-history-data.js');
const about = readFileSync(join(REPO, 'about.html'), 'utf8');

check(models.version === 1, 'tools/about-models.json has an unsupported version');
check(daysOld(models.verified) <= models.maxVerificationAgeDays,
  `API prices were last verified ${models.verified}; recheck the official sources and update tools/about-models.json`);
check(/^https:\/\/platform\.claude\.com\//.test(models.sources.anthropic || ''), 'Anthropic pricing source is not an official platform.claude.com URL');
check(/^https:\/\/developers\.openai\.com\//.test(models.sources.openai || ''), 'OpenAI pricing source is not an official developers.openai.com URL');
for (const [id, model] of Object.entries(models.models)) {
  check(Array.isArray(model.prices) && model.prices.length > 0, `${id} has no price schedule`);
  const currentPrices = (model.prices || []).filter(p => p.from <= today && (!p.through || today <= p.through));
  check(currentPrices.length === 1, `${id} does not have exactly one price row for ${today}`);
  for (const p of model.prices || []) {
    check(p.from && Number.isFinite(p.input) && Number.isFinite(p.cacheWrite5m) && Number.isFinite(p.cacheRead) && Number.isFinite(p.output), `${id} has an incomplete price row`);
  }
}

check(stats.version === 2, 'tools/about-stats.json must use the durable v2 schema');
check(stats.methodology?.pricingVerified === models.verified, 'usage ledger and model registry disagree on the pricing verification date');
check(stats.legacy?.through && stats.days && stats.legacy?.models, 'usage ledger is missing its legacy baseline or daily records');
if (stats.collection) {
  check(stats.collection.timezone === 'America/Chicago', 'usage grouping must use America/Chicago');
  check(stats.collection.ledgerId === stats.methodology.usageLedgerId, 'private ledger identity differs between collection and methodology');
  check(/^[a-f0-9]{64}$/.test(stats.collection.ledgerId), 'private ledger identity must be hashed');
  for (const [id, row] of Object.entries(stats.collection.imports || {})) {
    check(/^[a-f0-9]{64}$/.test(id), 'import provenance must be a SHA-256 content hash');
    check(row.tokens >= 0 && row.events > 0 && row.first <= row.last && row.last <= stats.collection.cutoff, 'invalid import coverage');
  }
  check(!/\/Users\/|[A-Z]:\\\\Users\\\\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(JSON.stringify(stats)), 'public usage data contains a private path or raw session ID');
}
if (stats.supplement) {
  const s = stats.supplement;
  check(s.version === 1 && Boolean(stats.nativeDays), 'usage supplement is missing its canonical baseline');
  check(/^[a-f0-9]{64}$/.test(s.ledgerId || '') && /^[a-f0-9]{64}$/.test(s.reportHash || ''), 'usage supplement identities must be hashed');
  check(s.after === stats.collection.cutoff && s.after <= s.cutoff, 'usage supplement overlaps the canonical collection');
  check(s.collection?.ledgerId === s.ledgerId && s.collection?.cutoff === s.cutoff, 'usage supplement evidence disagrees with its coverage');
  check(s.totalTokens === sum(Object.values(s.days || {}).map(d => d.totalTokens)), 'usage supplement token total does not sum');
  check(Math.abs(s.cost - sum(Object.values(s.days || {}).map(d => d.cost))) < 1e-8, 'usage supplement cost does not sum');
  try {
    const combined = addUsageDays(stats.nativeDays, s.days);
    check(JSON.stringify(combined) === JSON.stringify(stats.days), 'published usage differs from canonical days plus its supplement');
  } catch (error) { check(false, error.message); }
} else check(!stats.nativeDays, 'canonical baseline remains without a usage supplement');
if (stats.pendingCanonical) {
  const p = stats.pendingCanonical;
  check(Boolean(stats.supplement), 'a pending canonical refresh must be reconciled when its supplement is absorbed');
  check(p.collection?.ledgerId === stats.collection.ledgerId && p.collection.cutoff >= stats.collection.cutoff, 'pending canonical refresh has incompatible provenance');
  check(p.totalTokens === sum(Object.values(p.days || {}).map(d => d.totalTokens)), 'pending canonical token total does not sum');
  check(Math.abs(p.cost - sum(Object.values(p.days || {}).map(d => d.cost))) < 1e-8, 'pending canonical cost does not sum');
  try { addUsageDays(p.days); } catch (error) { check(false, error.message); }
}
for (const [day, row] of Object.entries(stats.days || {})) {
  check(day > stats.legacy.through, `${day} overlaps the frozen legacy baseline`);
  const rows = Object.entries(row.models || {});
  check(row.totalTokens === sum(rows.map(([, m]) => m.totalTokens)), `${day} token total does not equal its model rows`);
  check(Math.abs(row.cost - sum(rows.map(([, m]) => m.cost))) < 1e-8, `${day} cost does not equal its model rows`);
  for (const [id, m] of rows) {
    check(Boolean(models.models[id]), `${day} contains unknown model ${id}`);
    check(m.totalTokens === sum([m.input, m.cacheWrite, m.cacheRead, m.output]), `${day} ${id} token categories do not sum`);
    check(m.totalTokens >= 0 && m.cost >= 0, `${day} ${id} has a negative value`);
    check((m.cacheWrite1h || 0) <= m.cacheWrite, `${day} ${id} one-hour writes exceed all writes`);
    if (m.longContext) {
      const rate = models.models[id]?.prices.find(p => p.from <= day && (!p.through || day <= p.through));
      for (const [key, value] of Object.entries(m.longContext)) check(value >= 0 && value <= m[key], `${day} ${id} invalid long-context ${key}`);
      if (rate) {
        const oneHour = m.cacheWrite1h || 0;
        const extra = m.longContext;
        const inputExtra = rate.longContext ? rate.longContext.inputMultiplier - 1 : 0;
        const outputExtra = rate.longContext ? rate.longContext.outputMultiplier - 1 : 0;
        const expectedCost = (m.input * rate.input + (m.cacheWrite - oneHour) * rate.cacheWrite5m + oneHour * (rate.cacheWrite1h || rate.cacheWrite5m) + m.cacheRead * rate.cacheRead + m.output * rate.output + inputExtra * (extra.input * rate.input + extra.cacheWrite * rate.cacheWrite5m + extra.cacheRead * rate.cacheRead) + outputExtra * extra.output * rate.output) / 1e6;
        check(Math.abs(m.cost - expectedCost) < 1e-7, `${day} ${id} cost does not match registered rates and context categories`);
      }
    }
  }
}
const dayRows = Object.values(stats.days || {});
const displayTokens = stats.legacy.tokens + sum(dayRows.map(d => d.totalTokens));
const displayCost = stats.legacy.cost + sum(dayRows.map(d => d.cost));
const displayPeak = Math.max(stats.legacy.peakTokens, ...dayRows.map(d => d.totalTokens));
const expectedStats = {
  tokens: (displayTokens / 1e9).toFixed(1) + 'B',
  peak: (displayPeak / 1e9).toFixed(2) + 'B',
  cost: '~$' + (Math.round(displayCost / 100) * 100).toLocaleString('en-US')
};
for (const [key, value] of Object.entries(expectedStats)) {
  const matches = [...about.matchAll(new RegExp(`<span class="n" data-about-stat="${key}">([^<]*)</span>`, 'g'))];
  check(matches.length === 1, `about.html must contain exactly one ${key} stat marker`);
  if (matches.length === 1) check(matches[0][1] === value, `about.html ${key} shows ${matches[0][1]}, expected ${value}`);
}
check((about.match(/<p data-about-freshness>/g) || []).length === 1, 'about.html must contain exactly one freshness marker');
const freshnessDate = new Date(stats.updated + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
check(about.includes(`<p data-about-freshness>Updated ${freshnessDate} `) || about.includes(`<p data-about-freshness>Updated ${freshnessDate}.`), 'about.html freshness date does not match the usage ledger');
checkAudit(about);
check(about.includes(`<span data-about-estimate>${expectedStats.tokens}</span>`), 'About estimate summary differs from the ledger');
check(about.includes(`<p data-about-token-total>My estimate of ${displayTokens.toLocaleString('en-US')} tokens includes`), 'about.html exact token total disagrees with the usage ledger');

check(ledger.version === 2 && ledger.residualsInitialized, 'attribution ledger migration is incomplete');
const ledgerText = JSON.stringify(ledger);
check(!/\/Users\/|\\\\Users\\\\/.test(ledgerText), 'attribution ledger contains a local path');
check(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(ledgerText), 'attribution ledger contains a raw session UUID');
for (const [id, session] of Object.entries(ledger.sessions || {})) {
  check(/^(claude|codex):[0-9a-f]{16}$/.test(id), `attribution session key is not a provider-prefixed hash: ${id}`);
  check(['claude', 'codex'].includes(session.provider), `${id} has an unknown provider`);
  for (const [model, posts] of Object.entries(session.models || {})) for (const [key, row] of Object.entries(posts)) {
    check(Boolean(models.models[model]), `${id} contains unknown model ${model}`);
    check(row.edits >= 0 && row.tokens >= 0, `${id} ${model}/${key} has a negative counter`);
  }
}

const attrModels = new Map(attr.models.map(m => [m.id, m]));
check(attrModels.size === attr.models.length, 'attribution model IDs are not unique');
for (const model of attr.models) {
  const config = models.models[model.id];
  check(Boolean(config?.showInAttribution), `attribution includes unregistered or hidden model ${model.id}`);
  if (config) check(model.label === config.label && model.short === config.short && model.color === config.color, `${model.id} display metadata differs from the model registry`);
}
const postKeys = new Set();
for (const post of attr.posts) {
  check(!postKeys.has(post.key), `duplicate attribution post key ${post.key}`);
  postKeys.add(post.key);
  if (post.kind === 'removed') {
    check(post.href === null, `${post.key} is removed but still has an active link`);
    check(Boolean(post.historicalHref) && !existsSync(join(REPO, post.historicalHref)), `${post.key} has no missing historical page to explain its removed status`);
  } else check(Boolean(post.href) && existsSync(join(REPO, post.href)), `${post.key} points to a missing page: ${post.href}`);
  const rows = Object.values(post.models || {});
  check(post.edits === sum(rows.map(m => m.edits)), `${post.key} edit total does not equal its model rows`);
  check(post.tokens === sum(rows.map(m => m.tokens)), `${post.key} token total does not equal its model rows`);
  for (const id of Object.keys(post.models || {})) check(attrModels.has(id), `${post.key} uses model ${id}, which has no visible model definition`);
  for (const row of post.history || []) check(row.length === 3 && row.every(n => Number.isSafeInteger(n) && n >= 0), `${post.key} has invalid recovered Git history`);
}
for (const model of attr.models) {
  const credited = attr.posts.filter(p => p.models?.[model.id]);
  check(model.posts === credited.length, `${model.id} post count is wrong`);
  check(model.edits === sum(credited.map(p => p.models[model.id].edits)), `${model.id} edit count is wrong`);
  const base = stats.legacy.models[model.id] || { tokens: 0, cost: 0 };
  const daily = dayRows.map(d => d.models?.[model.id]).filter(Boolean);
  check(model.tokens === Math.round(base.tokens + sum(daily.map(d => d.totalTokens))), `${model.id} fuel tokens disagree with the usage ledger`);
  check(model.cost === Math.round(base.cost + sum(daily.map(d => d.cost))), `${model.id} fuel cost disagrees with the usage ledger`);
}
check(generatedDaysOld(attr.generated) < 2, 'attribution data is more than two days old');

check(new Set(hist.topics.map(t => t.key)).size === hist.topics.length, 'git-history topic keys are not unique');
for (const topic of hist.topics) if (['post', 'archived', 'removed'].includes(topic.kind)) {
  const post = attr.posts.find(p => p.key === topic.key);
  check(Boolean(post), `${topic.key} has disappeared from the post history`);
  if (post) check(post.kind === topic.kind && post.href === topic.href, `${topic.key} status disagrees between its card and timeline`);
}
check(sum(hist.daily.slice(0, 47)) === 18093306732 && sum(hist.daily.slice(47, 83)) === 6481068059,
  'historical daily totals no longer match the archived reports');
check(stats.legacy.tokens === sum(hist.daily.slice(0, 83)) + 6693268, 'legacy estimate does not reconcile after rounding');
check(Array.isArray(hist.daily) && hist.daily.length > 0, 'git-history fuel line is missing');
check(hist.dailyMax >= Math.max(...hist.daily), 'git-history dailyMax is smaller than a daily token value');
for (const [day, row] of Object.entries(stats.days)) {
  const index = Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(stats.daily.t0 + 'T00:00:00Z')) / 86400000);
  check(hist.daily[index] === row.totalTokens, `${day} timeline tokens disagree with the durable usage ledger`);
}
for (const commit of hist.commits) {
  check(Number.isInteger(commit[5]) && commit[5] >= 0 && commit[5] < hist.topics.length, `commit ${commit[0]} has an invalid topic index`);
}
check(generatedDaysOld(hist.generated) < 2, 'git-history data is more than two days old');

if (errors.length) {
  console.error(`About data check failed (${errors.length}):`);
  for (const error of errors) console.error('  - ' + error);
  process.exit(1);
}
console.log(`About data check passed: ${attr.posts.length} attributed pages, ${hist.commits.length} commits, ${Object.keys(stats.days).length} durable usage day(s).`);
