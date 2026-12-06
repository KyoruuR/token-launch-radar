# Grade log — token-radar-01

Local proxy grade (the kit has no local grade; the server grades entries):
median |log10(implied / actual mcap)| over live-token protocols with a real
market cap, implied computed without their mcap. Split by slug hash into
tune (n=69) and holdout (n=59). Lower is better. Tool:
`tools-local/variants.mjs` (outside the repo), run 2026-12-06.

| # | Change (one at a time) | Tune | Holdout | Decision |
|---|---|---|---|---|
| 1 | Baseline: TVL x global median mcap/TVL (0.205) x growth x maturity | 0.6693 | 0.7268 | baseline |
| 2 | + per-category multiples (median mcap/TVL per category, shrunk to the global median by peer count, clamped 0.04..1.25) | 0.5696 | 0.5273 | KEPT — improves both halves |
| 3 | + breadth premium (+3% per extra chain, up to 5) | 0.5787 | 0.5474 | REVERTED — worse on both halves; `breadth_per_chain` set to 0 |
| 4 | Ablation: category model without the growth factor | 0.5639 | 0.5506 | Growth KEPT — removing it hurts the holdout (0.5273 with it) |

Final model (radar-2): implied = TVL x categoryMultiple x growthFactor x
maturityFactor. Full-model error after step 3's revert: tune 0.5696,
holdout 0.5273, 29.0% / 27.1% of live protocols priced within 2x.

Pipeline checks are appended below as the build proceeds.

## Pipeline grade (2026-12-06, local)
- Run: 0.63 s wall on this machine (budget 120 s), one pass, no network.
- Determinism: two full runs, `diff -r` clean — outputs byte-identical.
- Gate self-check (all 7 rows re-implemented from RULES.txt): PASS
  dashboard_files (3 files, 19,269 bytes), board_file (178 rows),
  sorted_by_value, coverage 40/40, farm_steps (7 per row), screenshots
  (181 KB / 301 KB / 154 KB, 1440x1000), dossier_matches (868,065 bytes).
- Screenshots opened and read by eye: board, Steakhouse Financial detail
  (model breakdown + 7-step farm plan), Lending filtered view — all legible
  and showing the model's own numbers.
