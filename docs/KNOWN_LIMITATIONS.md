# KNOWN_LIMITATIONS.md — NEXUS EXPLOSION RADAR

Honest accounting of what this platform does NOT do (per SECTION 01: never fake completeness).

## Data coverage limitations

1. **Wallet deep-history (funding-source tracing, full PnL)** — requires archival/paid APIs (Arkham, Nansen, Etherscan Pro, Helius). Our wallet intelligence is built **only from swaps we observe ourselves** via public RPC logs (top EVM pairs, ≥$10K). Coverage grows over time from zero at launch. Funding-source wallet-graph edges are labeled DATA UNAVAILABLE; CO_TRADED edges (≥2 shared tokens) are behavioral, confidence-scored, and never claim common ownership.
2. **GoPlus security is EVM-only** — the reachable GoPlus domain does not expose Solana security. Solana tokens get derived heuristics only (liquidity, age, turnover, wash patterns, pump/dump magnitude), and their assessments are marked `derived` with lower coverage.
3. **Whale detection coverage is sampled** — 3 EVM pairs per 2-minute cycle rotate through the top-60 by volume (≈90 pair-checks/hour). Wallets are attributed to the swap **recipient** (heuristic, confidence 0.7), which is usually the EOA beneficiary but can be a router in multi-hop trades.
4. **Solana whale flows are proxies** — shown from DEX-aggregate transaction counts, clearly labeled (no per-wallet Solana data until tx indexing is added).
5. **OKX liquidation USD values are estimates** — forced-order `size` is in contracts; USD ≈ price × size (contract multiplier approximated). Clusters and relative sizes are correct; absolute USD is approximate.
6. **Binance futures derivatives are unavailable** (geo-blocked) — funding/OI/liquidations come from OKX SWAP (USDT-margined) only.
7. **GeckoTerminal 404s on some DEX Screener pool addresses** — a fraction of pools aren't indexed by GT; their structure analysis/backtests correctly report DATA UNAVAILABLE.

## Engine limitations

8. **ML models need accumulated candles** — training starts only when ≥250 real labeled samples per target exist (candle universe builds via Tier-2 rotation, ~12 pools/5min). Until then the ML center honestly reports COLLECTING DATA with live progress counters. Logistic regression is deliberately simple and interpretable; no deep learning claims.
9. **Backtests are candle-resolution** — entries/exits evaluated on 1h candles with fee+slippage model; intrabar TP/SL fills use the candle's high/low (standard approximation). Past performance ≠ future results (shown as disclaimer in UI).
10. **Signal thresholds (65/80, families 2/3) are the documented initial values** — the prompt requires backtest-based tuning; outcome tracking (MFE/MAE/hit-rate + autopsy) is in place to support that tuning as data accumulates.
11. **Whale/Smart-Money win rates** are computed from observed 6h-forward returns after whale buys (self-collected). Early in operation, few wallets meet the ≥2-observations threshold — coverage grows with runtime.

## Operational limitations

12. **Single-machine SQLite (WAL)** — right-sized for this deployment (capped token universe, 72h snapshot retention, pruned events). The schema is portable to PostgreSQL/TimescaleDB when scale demands (SECTION 17 note honored: SQLite is not forced onto high-volume hot paths — candles are cached, snapshots pruned).
13. **Dev-mode restarts** reset in-memory cursors (circuit-breaker state, token0/decimals caches); DB-persisted cursors make the scanner resume correctly. In production (`next start`) the engine runs uninterrupted.
14. **Alert channels** — in-app + sound are live; Telegram bot requires a bot token (env `TELEGRAM_BOT_TOKEN` + chat id) — the alert payload spec is implemented in the signal structure, delivery is a config away. Web push/email not implemented (notified, not faked).

## What will NEVER be faked

Per SECTION 01/31: unavailable data renders as `DATA UNAVAILABLE`, stale as `STALE DATA`, unverifiable as `LOW CONFIDENCE SOURCE`, insufficient as `NOT ENOUGH DATA`. No synthetic prices, no random scores, no demo trading presented as live.
