# About page data

## Verified tokens

On December 21, 2026, I could trace **17,311,493,308 tokens** to 119,285 responses
on 113 days. The first record is from May 20. I stopped counting at 4:25 p.m.
Central on December 21, before starting this audit. The count covers my projects
across Claude Code and Codex, including work outside this site.

“Verified against my logs” means I could check individual counters and remove
duplicates. I did the count myself. OpenAI and Anthropic haven't certified it.
Missing logs, browser chats and unexported work leave gaps.

| Evidence | Responses | Tokens |
|---|---:|---:|
| Codex response IDs and thread counters | 104,347 | 14,235,673,737 |
| Older Codex counter changes matched to individual responses | 8,679 | 1,140,127,177 |
| Claude Code messages with distinct request IDs | 6,259 | 1,935,692,394 |
| **Total** | **119,285** | **17,311,493,308** |

The [daily CSV](../assets/data/about-tokens.csv) separates 497,164,552 uncached
input tokens, 65,493,706 cache writes, 16,659,075,644 cache reads and 89,759,406
output tokens. Reading the same text again counts toward usage. Output can
include reasoning and tool calls. This number says nothing about how much of a
finished page I wrote.

### Check the count

[Recalculate total](https://ethanwillingham.com/about.html#verified-tokens) checks
the CSV against the SHA-256 checksum in the page, checks every row and adds up the
two tools separately. You can also sum the last column in a spreadsheet. The
[public checker](../js/about-token-check.js) rejects repeated day and source pairs.
The CSV contains no prompts, conversation text, file paths or session IDs.

The public files let anyone check the arithmetic. They can't authenticate the
private records. I kept a separate snapshot of the counters and hashed identifiers.
The page records its checksum in `data-evidence-hash`, so a later review can check
the same snapshot. The page and CSV are versioned together in Git.

From a checkout, run `node tools/about-token-audit.mjs` for the public check.
On the computer holding the private snapshot, add `--replay` to reproduce the CSV
byte for byte. The [collector](about-usage.mjs) and [audit](about-token-audit.mjs)
read the Mac's saved counters, including compressed Codex sessions and the
September PC import. The audit only accepts individual records with matching
counters. It never adds the earlier estimates, desktop summaries, or amounts
calculated from prices.

- **Codex.** Count each response ID once and check its running thread totals.
  For older threads, use the change between consecutive totals only when all
  five counters match the individual response. Cached input is already in input.
  Reasoning is already in output. See [OpenAI's token counting guide](https://developers.openai.com/api/docs/guides/token-counting).
- **Claude Code.** Keep one final usage record per message, check request IDs for
  duplicates and add uncached input, cache writes, cache reads and output. See
  [Anthropic's cache accounting](https://platform.claude.com/docs/en/build-with-claude/prompt-caching#tracking-cache-performance).

A second calculation in Python reproduced the totals. The Mac's Codex database
agreed with the older running counters for all 809 threads last updated before
the cutoff. Three more threads crossed the cutoff, so I used their timestamped
records. The newer response logs contained 1,141 extra responses worth 262,849,065
tokens. Of those, 1,136 immediately preceded a context compaction, when Codex
summarizes earlier work. Those responses are already in the first row of the table.

I left out the October and November PC supplement of 1,422,973,190 tokens. Its
daily totals survive, but I couldn't check its individual records against the Mac
without the matching PC export. It remains in the older estimate.

## The original estimate

I can reproduce the old **24,581,068,059** through July 22 from archived daily
counts and a rounding decision. Of that period, **939,220,026 tokens** have
individual records I could recount (711,651,839 Codex and 227,568,187 Claude
Code). That amounts to 3.82% of the old estimate. The surviving records and
the early reports cover different machines on some days, so I can't match
every response to an entry in the old chart.

| Step | Tokens |
|---|---:|
| [May 1 to June 16 daily counts](https://github.com/Ethan-Willingham/Portfolio_01/blob/9f96157deaf7915924ca3da370baa08281d5533d/js/git-history.js#L28-L35) | 18,093,306,732 |
| [Rounding the starting number to 18.1 billion](https://github.com/Ethan-Willingham/Portfolio_01/blob/5c88495deea568b2a94053dc5c99bef1ee88729b/tools/update-about.mjs#L231) | +6,693,268 |
| [June 17 to July 22 daily additions](https://github.com/Ethan-Willingham/Portfolio_01/blob/5c88495deea568b2a94053dc5c99bef1ee88729b/tools/update-about.mjs#L266-L272) | +6,481,068,059 |
| [July 22 estimate](https://github.com/Ethan-Willingham/Portfolio_01/blob/809668629cb3813aee8d4b5d07132b1e4b27dc4a/tools/about-stats.json#L1-L6) | **24,581,068,059** |
| Later recorded totals in the November 12 snapshot | +15,302,477,725 |
| [November 12 estimate](https://github.com/Ethan-Willingham/Portfolio_01/blob/150e97e4f/tools/about-stats.json) | **39,883,545,784** |

The early [ccusage chart](https://github.com/Ethan-Willingham/Portfolio_01/blob/8a2d3e13eb52b869fcf4d2456b9c04b88a5ddae7/js/git-usage.js#L1-L5)
combined two computers through May 21. An archived May desktop report totals
3,421,235,008 across 45 sessions. Its first 18 calendar days agree with the chart
exactly, down to the zero on May 15. It lacks individual response IDs, so it
doesn't enter the verified count.

The first 83 daily entries total **24,574,374,791** before rounding. A later
refresh overwrote June 20 and 21 in the chart without changing the estimate.
I restored 1,307,166,587 and 499,562,811 for those days. To reproduce the series,
take the first 73 entries of `daily` in the [July 13 snapshot](https://github.com/Ethan-Willingham/Portfolio_01/blob/3d2f5024f183ea50f5a2493f5e7d4d8de018605f/js/git-history-data.js)
and entries 74 through 83 in the [July 23 snapshot](https://github.com/Ethan-Willingham/Portfolio_01/blob/809668629cb3813aee8d4b5d07132b1e4b27dc4a/js/git-history-data.js).
The chart and per-model badges still refer to the historical estimate. The
incomplete early model breakdown leaves 3,471,000,000 tokens unassigned.

## Refreshing the page

The two figures have separate sources and dates. To refresh the verified count,
use Node with Zstandard support on the computer holding the private ledger and
the previous `~/.local/share/about-usage/audit-<hash>.json` snapshot. Back up
these files privately. The audit checks the old snapshot first and retains its
records when local logs expire.

```sh
node tools/about-token-audit.mjs --write
node tools/about-token-audit.mjs --replay
```

To recount and publish the verified figure with an updated build history, run
`bash tools/update-about-live.sh --audit`. That leaves the priced estimate and
pending PC handoff intact. To update the priced estimate separately, follow the
handoff instructions below. The standard command is

```sh
bash tools/update-about-live.sh
```

The wrapper starts from live `main` in a clean temporary worktree. It collects usage,
refreshes the commit timeline, page attribution and search index, checks the
result, then commits and pushes. A failed collector or validator stops publication.

## November 12, 2026 PC refresh

The total is **39,883,545,784 tokens**, displayed as **39.9B**. Retained PC
Codex logs added **126,870,480 tokens** across November 7 to 9 and November 12,
worth about **$50.11** at standard API list prices. The snapshot ends November 12
at 10:21 AM America/Chicago. The Mac baseline covers logs through October 20.

For the next Mac import, use the private `local-usage-export-<reportHash>.json`
in `~/.local/share/about-usage/`. The current hash is `supplement.reportHash`
in `tools/about-stats.json`.

## October 29, 2026 PC refresh and laptop handoff

The total is **39,756,675,304 tokens**, displayed as **39.8B**. This preserves the
38,460,572,594 tokens published October 20 and adds **1,296,102,710 tokens** from
9,003 retained PC Codex responses. GPT-6 Astra accounts for 1,033,916,642 of those
tokens and GPT-6.1 Sol for 262,186,068. Their API-equivalent cost is $1,432.46.

The PC collection is frozen at October 29, 2026, 11:38 AM America/Chicago, before
this refresh began. Its measured responses run from October 21 through October 28
in that timezone. Every added response is later than the canonical Mac collection's
October 20 cutoff. The collector now reads native `token_usage_record` responses.
It verifies their thread counters, deduplicates response identities, excludes
inherited parent history, and uses older cumulative records only for threads with
no native response records. Legacy notifications missed 56 responses worth
14,089,566 tokens in the retained PC logs.

The PC also recovered a September export containing **689,902,927 older tokens**
from July 25 through September 7 absent from the previously imported PC report.
These remain outside the new headline until the laptop's canonical ledger can
deduplicate them. Another **560,915,291 tokens** survive only as database totals
for 50 pruned chats absent from the retained logs and old exports. They have no
response-level category or pricing evidence and are also excluded. Browser chats
and hidden image-generation usage cannot be reconstructed from these sources.

The desktop writes a private `local-usage-export.json` plus an immutable copy named
with its content hash under `~/.local/share/about-usage/`. The handoff file
`pc-usage-2026-10-29.json` is a copy of that export. Copy it privately to the laptop,
pull the latest `main`, and run:

```sh
node tools/update-about.mjs --write --import-ledger=/private/path/pc-usage-2026-10-29.json
node tools/check-about.mjs
```

The private report contains counters and hashed deduplication identities, with no
prompts or conversation text. Keep it outside the public checkout. It includes the
older recovered response records as well as the newly published PC responses.
The separate database audit in the handoff requires manual reconciliation before
any of its totals can be counted.

`tools/about-usage-refresh.mjs` supports this handoff without replacing the Mac's
private ledger identity. Public `nativeDays` retain the canonical October 20 days;
`supplement` records only the newer PC daily aggregates, coverage and private report
hash. `days` is their checked sum. Repeated desktop refreshes replace the same
supplement. A laptop refresh requires the exact matching private report, merges its
identities into the canonical ledger, and removes the supplement after counting each
response once. A missing or different report stops that refresh. This prevents a
laptop update from losing or duplicating the published PC contribution.

The laptop's concurrent October 29 refresh (commit `268af8ae`) recovered another
29,266,005 tokens on October 22 and 23. Its public counters are preserved in
`pendingCanonical`, outside the headline until the laptop imports the private PC
report. Both computers have GPT-6.1 Sol records on those days, so aggregate totals
alone cannot establish their overlap. The laptop's private ledger already retains
that work; the import deduplicates it with the PC report and clears the pending
snapshot. No laptop counters were discarded during the Git merge.

The recovered July 25 to 26 records include GPT-5.6 Terra and Luna. Their historical
price rows are explicitly marked as estimates: the earlier rates are calculated by
reversing the official July 30 reductions (20% for Terra, 80% for Luna), rather than
applying today's rates backward. The current model pages and reductions were checked
October 29 against the official [Terra page](https://developers.openai.com/api/docs/models/gpt-5.6-terra),
[Luna page](https://developers.openai.com/api/docs/models/gpt-5.6-luna), and
[changelog](https://developers.openai.com/api/docs/changelog). These older records
do not affect this refresh's displayed cost.

Run `node tools/test-about-usage-refresh.mjs` for native-response completeness,
missing notifications, copied history, repeated desktop refreshes, lost ledgers and
exact laptop report imports.

## September 23, 2026 refresh

The total is **26,995,093,658 tokens**, displayed as **27.0B**. It combines the published
estimate through July 22 with 2,414,025,599 recoverable tokens after that date:

| Source | Tokens after July 22 |
|---|---:|
| Mac, retained Claude Code logs | 1,338,666,526 |
| Mac, retained Codex logs | 805,049,807 |
| PC, September 9 to 23 report | 270,309,266 |

The Mac snapshot ends September 23 at 3:15:12 PM America/Chicago and excludes this
refresh's own task. The PC report ends at 2:24:55 PM the same day. No PC session or
Claude message in the report overlapped the retained Mac logs. An independent Python
calculation matched all 39 daily totals and all model totals.

The PC report includes 258,798,678 Sluice tokens. That is a subset of its 270,309,266
total, not another contribution. The headline includes usage across other projects and
personal tasks too. Cached context counts as processing, not as unique text written.

These are retained local counters, not a complete account export. PC usage between
July 23 and September 8 was not supplied. Pruned logs, browser chats and unexported cloud
work cannot be recovered from this collection. The lifetime total still includes the
older estimate. Its per-model breakdown is incomplete and is preserved as published.

## Counting and deduplication

`tools/about-usage.mjs` reads native Claude Code and Codex logs. It does not rely on
`ccusage` totals or its cached prices.

- Claude messages are matched globally by message ID, with request IDs checked when
  present. Streaming and copied snapshots contribute the final, largest output count
  once. Input, cache writes, cache reads and output are separate categories.
- Codex snapshots are merged within the original task's cumulative stream. Unchanged
  notifications are discarded and deltas are recalculated in timestamp order. Counter
  resets start a new segment. The first session metadata identifies a child task;
  inherited parent history before its recorded boundary is excluded.
- Cached input is already included in Codex input. Reasoning is already included in
  output. Neither is added twice.
- Daily grouping uses America/Chicago, including daylight saving time. The daily fuel
  line uses the same durable totals as the headline. The old timeline remains intact.

The collector checks each Codex delta against the response counter before pricing it.
A gap that prevents per-response pricing stops the refresh rather than inventing a cost.

## What is stored

`tools/about-stats.json` holds the public legacy estimate, daily token categories, costs,
collection cutoff and content hashes of imported reports. Its `retainedDays` preserve the
pre-native snapshot if original logs disappear. All of that snapshot's token totals were
recoverable in this refresh.

The private counter ledger lives at `~/.local/share/about-usage/native-ledger.json`.
It retains deduplication identities and counters across imports and log pruning. It is
not committed or served by the website. Back it up and transfer it privately when moving
the updater to another computer. The public ledger records its hashed identity; a missing
or mismatched private ledger stops the next refresh.

To import a new canonical event file, extract the report outside the repository and run:

```sh
node tools/update-about.mjs --write --import-usage=/private/path/usage-events.jsonl
node tools/check-about.mjs
```

Only `usage-events.jsonl` is imported. Daily summaries, native evidence and the Sluice
subset are alternate views, not additional usage. Reimporting the same data is harmless.
The September archive's present payloads passed their SHA-256 checks. Its manifest also
listed two scripts absent from the zip; neither script was needed or executed.

## API-equivalent cost

The displayed **~$27,700** is a standard API list-price estimate, not an invoice or a
subscription charge. It excludes service-tier premiums, tool fees, taxes and discounts.
Claude cache writes use their recorded five-minute or one-hour duration; missing durations
use the five-minute rate. Codex responses receive the model's long-context multiplier
when their input crosses its threshold.

One Claude snapshot reported zero cache writes with a stale one-hour breakdown of 1,689
tokens. The top-level zero is retained; that duration breakdown contributes no charge.
The public collection metadata records the discrepancy count.

Rates and effective dates live in `tools/about-models.json`. They were checked September
23 against [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing),
[OpenAI pricing](https://developers.openai.com/api/docs/pricing), the official
[GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra) and
[GPT-5.6 Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna) model pages, and
the [OpenAI changelog](https://developers.openai.com/api/docs/changelog). GPT-5.6 Sol's
August 21 price reduction is a new dated row. Claude Sonnet 5's introductory rate became
its standard rate, so the previously scheduled September increase was corrected.

The validator refuses publication when the pricing review is more than 45 days old.
Review the official sources and add dated rows before advancing `verified`.

## Per-page attribution

The About page counts every known post and project, including unlisted and removed
pages. The homepage, collection pages, archive index and archive folders supply new
entries. Existing timeline topics and cards preserve the older entries. A moved page
keeps its original identity; deleting a page changes its status to `removed` and clears
its active link. Its title, recorded changes, model credit and commit history remain.
Historical page text in Git supplies a word count when the file has been removed.
Posts without a surviving edit transcript still have a card, labeled "No edit log."
The October refresh also recovered five removed posts absent from the original
topic list: The Quran: A Guided Reading, The Worst Pain in Medicine, Colophon,
Every Push and Every Token, and Nobody Has Ever Explained Gravity. Their own file
histories supply the build facts without changing the old timeline's commit rows.

The change count is **commits**, not push events. One push can carry several commits.
The append-only timeline retains its published snapshot from before the May history
rewrite. It is not regenerated from only the commits that still exist in Git.

The older estimate and model badges cover consumption across all projects including input,
cache writes, cache reads and output. The page cards show **recorded file changes**,
with each model's share. Their detail panels retain commit counts, build dates,
word counts and the existing prompt archive.

Claude Edit/Write operations and successful Codex file-change records supply the edit
counts. The durable hashed edit ledger preserves older credit after transcripts disappear.
A refresh skips new credit from its own session while retaining any previously
published credit from that session. Shell rewrites without file-change records
can be absent. These counts describe recorded
activity, not a complete measure of effort or authorship.

Full token consumption cannot be reliably reconstructed for most individual pages, so
page cards do not display token totals or token-based rankings. The existing output-token
fields remain in the attribution ledger for compatibility and are not rendered as usage.

The optional `tools/build-project-usage.mjs` recovery tool is a private audit, separate
from the normal update and publication flow. It preserves assignments in
`~/.local/share/about-usage/project-ledger.json` and writes its summary to
`project-summary.json` in the same private directory. No project usage dataset is served
by the site. Back up these files alongside the native ledger to retain the recovered work.

Run `node tools/test-about-usage.mjs` for duplicate, overlap, reset, inheritance, cache
pricing, date-boundary and persistence checks. `node tools/test-project-usage.mjs` covers
the optional private audit. `node tools/check-about.mjs` validates the published totals,
models, links, freshness dates and generated datasets without needing private logs.

Run `node tools/test-about-post-history.mjs` for deletion, repeated refreshes, archive
moves, unlisting, restoration and retained credit. The publication check also requires
every historical post topic to have a card with the same status.

GPT-6 Sol and GPT-6.1 Sol rates were checked October 4 against their official
[GPT-6 Sol](https://developers.openai.com/api/docs/models/gpt-6-sol) and
[GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) pages. Each
registry entry records its source and review date. The earlier models keep their
September 23 review date.
