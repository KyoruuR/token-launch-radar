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

## Iteration 2 (2026-12-06, after the first submission scored 0.856380)

Method: a parameterized replica of the model (`tools-local/experiments.mjs`)
was first verified to reproduce radar-2 exactly (0.5696 / 0.5273), then each
idea was tested one at a time on the same tune/holdout split. A second,
leave-one-out (LOO) grade — the scored protocol's own ratio removed from
every calibration pool — was added as a cross-check, because the standard
grade's pools include the scored protocol itself, which flatters low
shrinkage. LOO base (radar-2 as submitted): tune 0.7331, holdout 0.6981.

| # | Change (one at a time, from radar-2 unless noted) | Tune | Holdout | LOO tune | LOO holdout | Decision |
|---|---|---|---|---|---|---|
| 5 | Shrinkage sweep shrink_peers 12 / 8 / 6 / 3 / 2 / 1.5 / 1 / 0.5 / 0 | 0.6414..0.4990 range | 0.6414..0.3737 range | — | — | Monotone: less shrinkage grades better on the standard grade, all the way to 0. But LOO shows the low end is partly self-inclusion (see #7), so the sweep alone does not choose the value |
| 6 | shrink_peers 4 → 2 alone | 0.5173 | 0.4448 | 0.7537 | 0.6694 | Improves both halves on the standard grade; LOO holdout improves, LOO tune worsens — not kept on its own, kept only as part of #8 |
| 7 | shrink_peers 4 → 0 / 0.5 / 1 alone | 0.4990 / 0.5065 / 0.5013 | 0.3737 / 0.3969 / 0.4156 | 0.8150 / 0.8059 / 0.8018 | 0.5700 / 0.5993 / 0.6200 | REVERTED as a standalone direction — LOO tune degrades steadily as shrinkage vanishes; the standard-grade gain at 0 is largely the scored protocol pricing itself in small categories |
| 8 | shrink_peers 4 → 2, then + primary-chain multiple (median mcap/TVL of live protocols on the protocol's primary chain, shrunk with 8 pseudo-peers, expressed as a ratio to the global median, clamped 0.5..2) | 0.4276 | 0.4084 | 0.6740 | 0.6505 | KEPT — beats radar-2 on both halves under BOTH grades (standard 0.5696/0.5273, LOO 0.7331/0.6981), and dominates the chain-only variant (#9) on both halves under both grades |
| 9 | + primary-chain multiple alone (shrinkage left at 4) | 0.4682 | 0.4883 | 0.6820 | 0.6544 | Improves both halves under both grades, but is dominated by #8 — not shipped separately |
| 10 | Chain shrinkage variants on top of #8's base: chain_shrink 4 / 6 / 16 | 0.4246 / 0.4261 / 0.4638 | 0.4114 / 0.4099 / 0.4595 | — | — | 8 (as in #8) sits on a plateau with 4 and 6; 16 over-shrinks. Kept 8 |
| 11 | Chain clamp tightened to 0.67..1.5 on #8 | 0.4459 | 0.4534 | — | — | REVERTED — worse on both halves; the wide clamp carries real signal |
| 12 | Maturity variants: linear shape / days 730 / days 2920 / base-span 0.75-0.25 / 0.60-0.40 | 0.5601 / 0.5696 / 0.5491 / 0.5696 / 0.5643 | 0.5431 / 0.5235 / 0.5450 / 0.5207 / 0.5349 | — | — | REVERTED (all) — each trades one half against the other; none improves both. The sqrt shape and 1460-day span stand |
| 13 | Growth variants: weight 0.4 / 0.8 / clip [-30,50] / floor 0.70 | 0.5645 / 0.5688 / 0.5696 / 0.5696 | 0.5263 / 0.5458 / 0.5143 / 0.5273 | — | — | REVERTED (all) — none improves both halves; the clip's holdout gain vanishes on top of #8 (0.4084 with or without it) |
| 14 | Calibration pool statistic: geometric mean instead of median | 0.6022 | 0.5810 | — | — | REVERTED — worse on both halves |
| 15 | unknown_age_factor 0.85 → 1.0 | 0.5601 | 0.5476 | — | — | REVERTED — holdout worsens |

Final model (radar-3): implied = TVL x categoryMultiple (shrink 2) x
chainFactor (primary chain, shrink 8, ratio to global, clamp 0.5..2) x
growthFactor x maturityFactor. Verified on the real entry code
(`tools-local/analyze.mjs` against `entry/lib/model.ts`): tune 0.4276,
holdout 0.4084 (radar-2: 0.5696 / 0.5273); within-2x 33.3% / 32.2%
(radar-2: 29.0% / 27.1%). The chain factor is a different mechanism from
step 3's reverted breadth premium: which chain a protocol lives on, not
how many chains it spans.

## Pipeline grade (iteration 2, local)
- Run: 0.33 s wall (budget 120 s), one pass, no network.
- Determinism: two full runs of the final code, `diff -r` clean.
- Gate self-check (all rows): PASS dashboard_files (3 files, 19,616 bytes),
  board_file (178 rows), sorted_by_value, coverage 40/40, farm_steps,
  screenshots (178 KB / 299 KB / 152 KB, 1440x1000), dossier_matches
  (858,626 bytes).
- Screenshots retaken from the radar-3 dashboard (board values and the
  detail breakdown changed) and opened and read by eye: board,
  Steakhouse Financial detail now showing the chain multiple line
  (Base, 7 live peers, x1.045) with arithmetic that reconciles
  (2.75B x 1.145 x 1.045 x 0.987 x 0.875 = 2.84B), Lending filtered view.

## Final pass (2026-12-13, before the 14 Dec deadline)

One further mechanism was audited against radar-3: a sublinear TVL size
factor, `(TVL / $100M)^-0.15`, applied after the category and chain
multiples. It is exactly 1 at $100M of TVL, above 1 below that base and
below 1 above it, so implied value rises with TVL but not one-for-one.
Verified on the real entry code (`tools-local/final-grade.mjs` against
`entry/lib/model.ts`, same tune/holdout split and LOO method as iteration 2):

| Model | Tune | Holdout | LOO tune | LOO holdout | Within 2x |
|---|---|---|---|---|---|
| radar-3 | 0.4276 | 0.4084 | 0.6740 | 0.6505 | 32.8% |
| radar-4 (+ size factor) | 0.3812 | 0.3910 | 0.6275 | 0.5635 | 41.4% |

KEPT — it improves all four grades, and the board's top five is unchanged
(Steakhouse Financial, Gauntlet, Nonce Capital, RockawayX, Hive Protocol).
Final model (radar-4): implied = TVL x categoryMultiple (shrink 2) x
chainFactor (primary chain, shrink 8, ratio to global, clamp 0.5..2) x
sizeFactor ((TVL / $100M)^-0.15) x growthFactor x maturityFactor. The
dashboard formula, detail breakdown and footer state the factor in words,
and the breakdown carries its numeric line per protocol.

## Pipeline grade (final pass, local)
- Run: 0.40 s wall (budget 120 s), one pass, no network.
- Determinism: two full runs of the final code, `diff -r` clean.
- Gate self-check (all rows): PASS dashboard_files (3 files, 19,979 bytes),
  board_file (178 rows), sorted_by_value, coverage 40/40, farm_steps,
  screenshots (187 KB / 304 KB / 160 KB, 1440x1000), dossier_matches
  (889,931 bytes).
- Screenshots retaken from the radar-4 dashboard and opened and read by
  eye: board formula naming the size factor, Steakhouse Financial detail
  showing its size line (x0.608 at $2.75B TVL) with arithmetic that
  reconciles to the $1.73B implied value, Lending filtered view.
