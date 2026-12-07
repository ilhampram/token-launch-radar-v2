# token-launch-radar-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ilhampram/token-launch-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ilhampram/token-launch-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar (model radar-7): a pre-token protocol radar that reads DefiLlama's frozen 2026-11-14 snapshot, ranks all 40 watchlist protocols plus the 160 largest rankable pre-token protocols below the $50M floor by implied launch value, and hands in a sortable, filterable dashboard with a detail view for every protocol and a concrete 4-step farm plan per row.

The value model is read from the snapshot itself, never guessed: each category's multiple is the median market-cap-to-TVL ratio of the protocols that already trade in that category (clamped 0.15–2.5, global median when a category has fewer than 3 traded protocols), adjusted by 7d TVL growth, by how long the protocol has lived without a token, and by how many chains it runs on. No protocol name is ever special-cased. Early rows exclude exchanges, bridges, versioned pools and wrapped or staked products of tokens that already trade — a wrapped token is not a launch waiting to happen. A protocol is shown as recording no token, never as having none.

## Run it

```sh
node main.ts
```

In the grading sandbox that reads `/input/snapshot.json` and writes the ranked board to `/output/board.json`, the dashboard to `/output/dashboard/`, three screenshots to `/output/screenshots/` and the judge's summary to `/output/dossier.json`. Locally, point it at a snapshot and an output directory instead:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Requires Node 22.18 or later, standard library only — no dependencies, no network. The program is fully deterministic: two runs write byte-identical `board.json` and `dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
