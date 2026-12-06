# Token Radar — project notes

Skill in use: `token_radar_competition` (custom) + make-fun skill + kit RULES.txt (read word for word).

## The task in one paragraph
`main.ts` (Node 22, stdlib only, no network) reads the sealed snapshot at
`/input/snapshot.json`, ranks pre-token protocols by an implied token value, writes
`/output/board.json`, writes the dashboard data (`data.js`) into `/output`, copies
`dashboard/` and `screenshots/` to `/output`, and writes `/output/dossier.json` via
`buildDossier` from `vendor/makefun-board.ts`. A sealed server gate checks 7 rows
(dashboard files, board file, sorted-by-value, watchlist coverage, farm steps,
screenshots, dossier match); an AI judge then compares valid entries pairwise on:
working radar > value model (from snapshot figures, no hardcoded names) > farm plans
(concrete, with cost and time) > dashboard (sortable/filterable, detail views) > looks.

## Snapshot schema (inspected, kit/input/snapshot.json)
- `as_of` 2026-11-14, `floor_usd` 50,000,000, source DefiLlama /protocols.
- 758 protocols, each exactly: slug, name, category|null, chains[], tvl_usd,
  change_7d|null (percent), mcap_usd|null, listed_at|null (day), gecko_id|null, symbol|null.
- `watchlist`: 40 slugs (TVL >= floor, records no token, not a wrapped/staked/bridged
  product, no versioned name, no exchange prefix). Board must cover all 40 and hold
  100..4000 rows, so >= 60 rows come from outside the watchlist.
- Pre-token (mcap, gecko_id, symbol all null): 342. Live (records a token): 416.
- Only fields the snapshot carries may feed the model: no yield, no points, no
  airdrop flag exists in the data. Anything else would be invention.

## What the data shows (measured 2026-12-06)
- Live protocols with both mcap and TVL (n=129): mcap/TVL median 0.205, p25 0.044,
  p75 1.043 — wide spread, so a single global multiple is a weak model and
  per-category calibration has real signal.
- Per-category median mcap/TVL (n>=4): Cross Chain Bridge 1.22, Canonical Bridge 0.75,
  Basis Trading 0.65, Bridge 0.56, Dexs 0.34, RWA 0.28, Lending 0.13,
  Yield Aggregator 0.15, Yield 0.18, Liquid Staking 0.04, CEX 0.08.
- Pre-token categories are heavy in CEX (42), Liquid Staking (38), Risk Curators (34),
  Bridge (28) — categories the house rule itself treats as non-launch products, so the
  early board needs the same wrapped/staked/versioned/exchange exclusions the
  watchlist rule uses, or it fills with products that will never issue their own token.

## Local grade (no server grade exists for practice)
The kit states there is no local grade: the server grades every entry. The local
proxy grade used here, logged in GRADELOG.md:
1. Gate self-check: all 7 gate rows re-implemented against `out/`.
2. Determinism: run twice, byte-diff every output.
3. Timing: full run wall time (budget 120 s; target < 5 s).
4. Value-model error: for live-token protocols, compare the model's implied value
   (computed from TVL, category, growth, age — never from their mcap) against the
   actual mcap, as median |log10(implied/actual)|. Split by slug into tune/holdout
   halves; a change is kept only if it does not hurt the holdout.
