# NEXUS_2_0_CHANGELOG.md

All notable changes to NEXUS EXPLOSION RADAR during the 2.0 upgrade (dates UTC).

## 2026-12-02 (session 3 — completion pass)

### Fixed — data integrity (SECTION 01 violations found and repaired)
- **Whale USD amounts (CRITICAL):** v1-era `whaleActivity` rows stored raw wei amounts as token amounts (no 10^decimals division), producing absurd values (up to $2.4e23) that poisoned whale views, consensus totals and wallet aggregates. Repair: timestamped DB backup → live `decimals()` via RPC for all 3 affected tokens (all 18) → rescale `amountToken`/`amountUsd` → 558 rows below the $10K whale threshold deleted (never qualified), 1 genuine $21K whale swap corrected → 1 poisoned SmartMoneyConsensus event deleted → all 115 wallet stats/classifications recomputed from clean data (all honestly UNKNOWN — insufficient clean history; classifications must be re-earned). Scripts: `scripts/repair-whale-usd.ts`, `scripts/recompute-wallets.ts`. Verified: 0 rows >$1B remain; consensus API returns sane totals.
- **False Signal Autopsy (§14) was dead code:** `autopsySignal`/`classifyFailure` existed but were never invoked. Now wired into the SIGNALS lifecycle cycle: at resolution time (INVALIDATED or EXPIRED) the engine persists a full autopsy (verdict WIN/LOSS/EXPIRED_FLAT, MFE/MAE/final, hit10/hit20/hitMinus15, analysis strings, dominant drivers) plus a failure class from the 13-class taxonomy using real context (manipulation score, liquidity before/after from snapshots, whale net flow, market median change, staleness). Includes a 48h backfill for signals resolved before the wiring. First 2 autopsies classified: LOW_LIQUIDITY_DISTORTION, MODEL_ERROR.
- **Backtest 1970 dates:** `/api/nexus/backtest` built `candleFrom/To` from GeckoTerminal epoch-SECOND timestamps without ×1000. Fixed with a defensive `toIso()` rescaler (seconds vs milliseconds).
- **Signal perf summary undercounted:** `perf` in `/api/nexus/signals` only counted status RESOLVED; now includes INVALIDATED (both are terminal states with outcomes).

### Added — 13 real views (replaced every remaining placeholder; §19 "no decorative pages" now fully honored)
- `views/prepump.tsx` — Pre-Pump Radar (pattern leaderboard with expandable per-pattern evidence/invalidation cards, pattern frequency strip) + Buyer Growth Radar (buy/sell ratios, buy share, growth vs daily pace, wash flags).
- `views/intelligence.tsx` — Smart Money Consensus (events + evidence-based wallet leaderboard with confidence labels) + Manipulation Detector (flagged tokens, severity pills, GoPlus-vs-derived source attribution) + Short Squeeze Radar (funding/OI/liquidations, drivers/warnings) + Liquidity Magnet Map (top-3 highlight cards + full table).
- `views/market.tsx` — Market Regime (hero card: regime/volatility/risk-appetite/leadership + evidence + history) + Capital Rotation Radar (sector inflow/outflow with net-flow bars).
- `views/replay.tsx` — Pre-Pump Replay Lab (aggregate pre-move features, pattern→outcome hit rates, no-look-ahead captions) + False Signal Autopsy (perf stats + per-signal verdict cards with failure classes) + Missed Opportunities (gate analysis: which thresholds blocked detection).
- `views/alerts.tsx` — Alert Center (category/stage filter chips with stable counts, deduped feed) + Signal History (full lifecycle table incl. terminal states, expandable evidence/autopsy).

### Changed
- `/api/nexus/signals` now returns the persisted autopsy (with failureClass) when present, falling back to live derivation.
- Dev server + realtime service restarted with detached sessions (`setsid`) so the scanner picks up engine changes; scanner resumed from persisted cursors without data loss.

### Verified
- `bunx tsc --noEmit`: 0 project errors (1 pre-existing unrelated error in `skills/`).
- `bun run lint`: 0 errors.
- Scanner cycles all green post-restart (TIER1/2/3, CEX, DERIVATIVES, NEWS, ML, SIGNALS incl. `autopsied` counter, PREPUMP, CONSENSUS, REGIME, FORECAST, REPLAY, PRUNE, HEALTH).
- Browser E2E: all rebuilt views render real data in fa + en; expandable rows, token profile drawer, filters verified.

## 2026-12-02 (sessions 1–2 — summarized; full detail in git history and NEXUS_2_0_INITIAL_AUDIT.md)

- Phase 0 audit; DB backup; v2 schema (additive: Signal stage/category/autopsy, PrePumpPattern, SmartMoneyConsensus, ReplayEvent, MissedOpportunity, AlertEvent, MarketRegime, SectorMetric, Forecast, named score columns on Token, age/sector/market-category classification).
- Engines v2: consensus (wallet performance + 10 classes + independence), prepump (10 patterns), squeeze (short/long + magnet), manipulation, regime + rotation, forecast (multi-threshold × multi-horizon grid + HIT/MISS evaluation), replay + missed-opportunity analysis, scoring (12 named scores, coverage-aware).
- Scanner v2 cycles, alert engine (15 categories × 6 stages, dedup + cooldowns), i18n fa/en for all 42 views, asset intelligence profile drawer, realtime alert push.
