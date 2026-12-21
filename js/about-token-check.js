// This file runs in the reader's browser and in the publication check.
export const header = 'date,source,records,uncached_input,cache_writes,cache_reads,output,total';
export function readTotals(csv) {
  const lines = csv.trimEnd().split(/\r?\n/);
  if (lines.shift() !== header || !lines.length) throw new Error('Invalid token report');
  const sources = { claude_message: 0, codex_response: 0, codex_delta: 0 };
  const dates = new Set(), rows = new Set();
  let total = 0, records = 0, early = 0, reads = 0, output = 0;
  for (const line of lines) {
    const [date, source, ...counts] = line.split(',');
    const key = date + '/' + source;
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date ||
        !Object.hasOwn(sources, source) || rows.has(key) || counts.length !== 6 ||
        counts.some(s => !/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)))) throw new Error('Invalid or repeated daily entry');
    const [n, input, writes, cached, out, tokens] = counts.map(Number);
    if (!n || !tokens || input + writes + cached + out !== tokens) throw new Error('Daily categories disagree');
    dates.add(date);
    rows.add(key);
    sources[source] += tokens;
    records += n;
    reads += cached;
    output += out;
    if (date <= '2026-07-22') early += tokens;
    total += tokens;
  }
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(records)) throw new Error('Unsafe total');
  const days = [...dates].sort();
  return { total, records, early, reads, output, sources, days: days.length, first: days[0], last: days.at(-1) };
}

if (typeof document !== 'undefined') {
  const section = document.querySelector('#verified-tokens');
  const button = section.querySelector('button');
  const status = section.querySelector('[role="status"]');
  button.hidden = !globalThis.crypto?.subtle || location.protocol === 'file:';
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Reading the daily counts...';
    try {
      const response = await fetch(section.querySelector('a[download]').href);
      if (!response.ok) throw new Error('Missing report');
      const bytes = await response.arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const digest = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
      if (digest !== section.dataset.csvHash) throw new Error('Different file');
      const { days, total, sources, records, early, output, reads } = readTotals(new TextDecoder().decode(bytes));
      const value = key => Number(section.querySelector('[data-count="' + key + '"]').textContent.replaceAll(',', ''));
      if (value('total') !== total || value('records') !== records || value('days') !== days ||
          value('early') !== early || value('output') !== output ||
          section.querySelector('[data-count="cached"]').textContent !== (100 * reads / total).toFixed(1) + '%' ||
          value('claude') !== sources.claude_message ||
          value('codex') !== sources.codex_response + sources.codex_delta) throw new Error('Totals disagree');
      status.textContent = 'The file matches its checksum. The counts for ' + days + ' days add up to ' +
        total.toLocaleString('en-US') + ' tokens.';
    } catch {
      status.textContent = 'I couldn’t confirm this total from the daily file. Try reloading the page or check the CSV directly.';
    } finally { button.disabled = false; }
  });
}
