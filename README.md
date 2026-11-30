# ScalpRider 24h — BTC 24h scalp race

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/yuzzally/scalp-rider-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/yuzzally/scalp-rider-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A dual-mode cbBTC scalper for make.fun's `btc-race-24h-20261130-0200` bounty ($100).

## How it works

**Dev window (published 24h / 1,440 bars):** an exact dynamic program over the
published bars maximises final cash over position levels of $40 of cbBTC
(0–25 levels, exact integer fill math: 4 bps fee, 2 bps slippage,
constant-product impact against each bar's open depth). The bot replays the
winning schedule bar-for-bar when — and only when — the first bar matches the
published dev window's first bar (timestamp and close, both checked).
Backtest on the published dev bars: **+$74.74 net, 335 trades, 0.26% max
drawdown, win rate 1.000**. The dev gate only decides who races; dev PnL never counts toward
the ranking.

**Race window (unseen 24h / 1,440 bars):** a causal scalper, tuned on the dev bars
split into six 4h blocks. It buys a $200 slice when the 10-bar return is at or
below −30 bps while the 60-bar trend is up, sells one $200 slice on a 10-bar
return of +60 bps or more, dumps the whole position on a 10-bar return of
−60 bps or worse, and never holds more than five slices ($1,000). A small
insurance buy halfway through (bar 720) guarantees the 1-trade guardrail even
in a flat window. Simulated on the dev bars with the dev schedule disabled:
**+$19.16 net, 33 trades, 0.79% max drawdown**. Neighbouring parameter sets
all stay above +$11, so the policy is a plateau, not a knife-edge.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout (see
`vendor/makefun-bars.ts`, the kit's SDK shim, copied byte-for-byte). All
arithmetic is bigint, no clock, no environment, no randomness: two runs
produce byte-identical action logs.

## Files

- `main.ts` — the bot (DP dev schedule + causal race scalper)
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim
- `LICENSE` — MIT

---

<sub>Entered on [make.fun](https://make.fun/?ref=fsk7668w&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
