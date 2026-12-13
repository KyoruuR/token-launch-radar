# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/KyoruuR/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/KyoruuR/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: every protocol in the competition snapshot that records
no token yet, ranked by what its token would be worth if the protocol's record
stayed as it is. The implied value is calibrated from the snapshot itself —
each category's multiple is the median market-cap/TVL of that category's own
live-token protocols, shrunk toward the global median by peer count, and a
chain multiple applies the same calibration over each protocol's primary
chain. A sublinear size factor, `(TVL / $100M)^-0.15`, then keeps value from
scaling one-for-one with TVL: it is 1 at $100M, richer below that base and
leaner above it, matching the snapshot's live-token pattern of smaller bases
carrying higher market-cap/TVL ratios than the largest ones. Seven-day TVL
growth and age adjust the result last. The dashboard
shows the ranked board with the model's arithmetic per row, a detail view with
the full breakdown and a seven-step farm plan per protocol, filters and sorts,
and a separate live-token view priced by the market, never by the model.

Model `radar-4` is
`TVL x category multiple x chain multiple x (TVL / $100M)^-0.15 x growth factor x maturity factor`.
On the snapshot's live-token protocols, scored without using each protocol's
own market cap as an input, the size factor improved the local median
`|log10(implied / actual)|` on both fixed halves (tune 0.4276 to 0.3812,
holdout 0.4084 to 0.3910) and under leave-one-out calibration (tune 0.6740 to
0.6275, holdout 0.6505 to 0.5635); the share priced within 2x rose from 32.8%
to 41.4%, with the board's top five unchanged. The full experiment log is in
`GRADELOG.md`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

`main.ts` (Node 22, standard library only, no network) reads the sealed
snapshot, writes `board.json` and `data.js`, copies `dashboard/` and
`screenshots/` into the output directory, and writes `dossier.json` last.
Open `out/dashboard/index.html` to read the board.

---

<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
