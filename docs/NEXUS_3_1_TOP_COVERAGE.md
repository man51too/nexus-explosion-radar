# NEXUS_3_1_TOP_COVERAGE.md

**NEXUS EXPLOSION RADAR v3.1.0 — "Top-2000 Active" upgrade session** · 2026-12-02
User directive: active token count must be much higher, the top-2000 cryptocurrencies must be actively monitored, the platform must become more advanced and professional, incomplete parts completed professionally, and a professional gap analysis delivered.

## 1. What changed (all measured, nothing fabricated)

### A. Top-2000 activation (the core directive)
| Change | Before | After |
|---|---|---|
| CG markets rotation | 8 pages × 250 (top 2,000), 1 page/cycle | **80 pages × 50 (top 4,000), 4 pages/cycle, 3s inter-page pacing**; full top-2000 refresh ≈ every 25 min |
| CG page size | per_page=250 (started receiving 429s — measured 2026-12-02: CG public API now rejects per_page>50 / heavy bursts from this IP) | **per_page=50 (validated 200 OK)**, `retries: 0` so a 429 never doubles pressure |
| Rotation cursor | advanced even on failed fetch (page silently skipped) | **advances only on success** — failed pages retry next cycle |
| External assets (no tracked-chain contract) | `isActive: false` forever — CG-served majors were invisible in the active set | **`isActive: true`** — CG market data = active asset; prune cycle explicitly excludes externals from DEX-rotation caps |
| dsFresh guard | blocked full CG updates for the only source an external has | **never applies to externals** — they always receive full updates |
| 7d change / ATH / supply | not collected | `priceChangeD7`, `athUsd`, `athChangePct`, `circulatingSupply`, `totalSupply` stored on Token; 7d/ATH updated even when DEX data is fresher (DEX sources stop at 24h) |
| Rank-gap accounting | invisible | `measureTopNCoverage()` measures unique CG ids, fresh(2h/24h), active, scored, distinct ranks and **rank gaps** (CG-side omissions) every discovery cycle, persisted to `Setting.topn_coverage` |

### B. Scoring scale-up (professional depth)
| Change | Before | After |
|---|---|---|
| Engine scoring (opportunity/anomaly/accumulation/liquidity/risk/whale/catalyst/RS) | top 450 by volume, ~6 queries per token | **every active asset with market data** (bounded at 6,000/cycle) via **batched windowed SQL** — one query per context table (snapshots, security, structure, consensus, whale flows, news catalysts) |
| Anomaly events | created per token per cycle unconditionally | batched, deduped per token within 6h |
| Alert cooldown dedup | per-alert `findFirst` | one batched lookup, in-memory cooldown filtering |
| Signal creation dedup | per-token `findFirst` | live-signals map preloaded once |

Measured after ~30 min of runtime: **2,316 assets scored** (from 450), deep-analysis set **588** (from ~174), active tokens growing as the 16-page wheel activates externals.

### C. Deep-analysis engine upgrade (TIER 2)
- Throughput 12 → **24 assets per 5-min cycle**, fair rotation by `lastDeepScanAt` (new column), 6h rescan delay.
- Candidates no longer DEX-only: **top-500 by CG rank qualify** (majors included, external assets too).
- **Structure analysis survives GeckoTerminal outages**: Binance klines (1h×240, real volume, cached for ML) → GeckoTerminal pool OHLCV → CoinGecko OHLC (budgeted 1 call/cycle, 4h candles, analysis-only — NOT cached for ML because CG OHLC has no volume; honest data-quality boundary).
- Binance-kline caches stored as `binance:{PAIR}:1h` in OhlcvCache — the ML candle universe now grows from CEX data even with GT down.

### D. Market-data breadth
| Source | Before | After |
|---|---|---|
| Binance CEX tickers | > $2M quote volume → ~139 tracked | > $250K → **596 tracked** |
| OKX derivatives rotation | 23 majors, 4/cycle | **45 majors, 6/cycle** |
| News feeds | 2 (Cointelegraph, Decrypt) | **5** (+ CoinDesk, CryptoSlate, The Block) — 67 items/refresh, 3,035+ symbols indexed |
| Snapshots | top 700 every 2 min | **top 2,400 every 10 min** — 3.4× asset coverage with FEWER rows/hour |

### E. Support-level model (honest L4 semantics)
L4 ("liquidity+activity confirmed") now also accepts **sustained snapshot history + real 24h volume > $250K** for CG-served majors without a DEX liquidity field — CEX tradability stands in for pool liquidity. This lets top-ranked majors reach DEEP_ANALYSIS legitimately.

### F. New surfaces
- **`/api/nexus/top`** — professional leaderboard API: server-side pagination (≤250/page), 10 sort keys × asc/desc, search, rank bands, freshness filters, **CSV export** (≤4,000 rows), and a **measured** coverage block (per-band tracked/fresh/scored/active + rank gaps).
- **Top Crypto 2000 view** (`nav.top`): coverage KPI cards, band strip with progress bars, sortable 12-column table (rank, asset, price, 1h/24h/7d %, volume, mcap, from-ATH, opportunity, support, freshness), filters, pagination, CSV export.
- **Dashboard**: 3 new KPI cards (Top-2000 Active, Scored Assets, Deep Analysis) + measured coverage inline row.
- **Coverage view**: "Top-2000 Coverage by Rank Band" panel (4 bands × tracked/scored/active/deep + measured footer).
- **Overview API**: `topN` block + `universe.withScores` / `universe.deepAnalyzed`.

## 2. Bugs found and fixed during this session (root causes, not symptoms)

1. **SQLite date comparison bug (critical, silent)**: Prisma stores DateTime as **epoch-millisecond INTEGERs**; comparing against `strftime(...)` strings in raw SQL is *always false* (SQLite orders INTEGER < TEXT). All raw queries converted to epoch-ms comparisons (`strftime('%s','now','-X') * 1000`). This silently returned 0 for every "fresh" metric before the fix.
2. **BigInt mixing crash**: Prisma raw queries return BigInt for INTEGER/COUNT columns; `number += BigInt` throws. All raw-query results now coerced at the mapping boundary.
3. **CG page-cursor burn**: rotation advanced the page even when the fetch failed — failed pages were silently skipped until the next wheel. Cursor now advances only on success.
4. **External assets trapped inactive**: `dsFresh` guard (designed for DEX-served tokens) blocked the only update path externals have; they could never become active regardless of code setting `isActive: true`.
5. **7d change never populated for DEX-tracked majors**: 7d is CG-only data but sat inside the `!dsFresh` branch — moved to the unconditional update section.
6. **Nested `<button>` hydration errors** (pre-existing in markets/research views, replicated in the new view): `TokenCell` renders a `<button>` and was wrapped in another `<button>`. Fixed by passing `onClick` to `TokenCell` directly (top, markets, research views).
7. **Interactive-transaction deadlock (attempted optimization, reverted)**: batching writes into `db.$transaction(async tx => ...)` chunks to reduce write churn **deadlocked SQLite** — concurrent transaction callbacks (rotation + signals + CEX cycles) exhausted the connection pool ("Socket timeout", API >60s). Reverted to plain per-op updates with `.catch`; availability wins over burst latency. Documented in code comments so it is not reintroduced. DB verified `integrity_check: ok` after the incident.
8. **activeScanCap fought the activation (architectural)**: the prune cycle's 2,500-token "active DEX rotation cap" deactivated platform assets whenever the CG rotation activated more than 2,500 chain-bound tokens — silently undoing the top-2000 activation (measured: USDT rows freshly updated yet `isActive: false`). Fix: the cap and the 6h lastSeenAt deactivation now apply **only to pure DEX-discovered assets (`coingeckoId: null`)**; CG-served assets (the whole top-4000) are platform-active and owned by the markets rotation heartbeat. "Active" is a platform concept; DEX-scan eligibility is enforced by the dispatcher's priority queue, not by deactivation.
9. **dsFresh self-perpetuation (architectural)**: "DEX data is fresher" was judged by `lastUpdated < 30 min` — but every CG pass auto-touches `lastUpdated` via Prisma `@updatedAt`, so tokens updated only by CG looked "DS-fresh" forever and never received CG full updates (price + activation). Fix: dsFresh now requires the DEX scanner's own heartbeat (`lastScanAt < 30 min`).

## 3. Honest limitations (unchanged policy: gaps stated, never hidden)

- **Rank gaps**: CoinGecko itself omits some ranks (measured: 3-7 gaps in top-2000 at various times). Counted and displayed, not fabricated.
- **CG free-tier rate limits**: intermittent 429s slow the 16-page wheel (circuit breaker + retry-on-same-page handle it); worst case the full top-2000 refresh takes ~40 min instead of ~20.
- **CG OHLC fallback has no volume** → used for structure analysis only, never fed to the ML candle universe.
- **Whale/on-chain intelligence** still covers only EVM pairs observed by our RPC scanner — L5 stays thin for CG-served majors without tracked contracts.
- **`lastUpdated` artifact note**: the schema migration table-rebuild bumped `lastUpdated` on pre-existing rows once; the effect is confined to rows with no price data (excluded from every freshness metric) and self-heals within 24h. Documented for honesty.
- Token-unlock feed, Telegram/email delivery: still NOT IMPLEMENTED / NOT_CONFIGURED (unchanged from prior reports — will not fake).

## 4. Measured end-state of this session (14:20, wheel still turning)

| Metric | Session start | At report time | Trajectory |
|---|---|---|---|
| Distinct top-2000 coins tracked | 2,007 | **2,004** (CG rank churn) | stable |
| Distinct top-2000 coins fresh (≤2h) | n/a (metric was broken — always 0) | **2,004 / 100%** | steady |
| Distinct top-2000 coins ACTIVE | 13 | **868** | climbing to ~2,000 as the 80-page wheel re-touches chain-bound pages (monotonic; nothing deactivates CG-served assets anymore) |
| Distinct top-2000 coins SCORED | ~450 tokens (top-N only, any rank) | **898** | climbing with the wheel |
| Platform assets with engine scores | 450 | **4,842** | steady-state (every active asset) |
| Deep-analysis set (L4+) | ~174 | **1,853** | steady rotation |
| ACTIVE_MONITORING profile | 3,844 (incl. unpriced) | **2,928** (priced actives only) | honest recount |
| Binance CEX tickers tracked | 139 | **596** | steady |
| OKX derivatives rotation | 23 symbols | **45 majors** | steady |
| News feeds / items per refresh | 2 feeds / 33 | **5 feeds / 67** | steady |
| Structure-analysis candle source | GeckoTerminal (DOWN) | **Binance klines primary** + GT + CG fallback | ML candle universe grew 61,854 samples (was 16k) |
| Snapshots coverage | top 700 / 2 min | **top 2,400 / 10 min** (fewer rows/hour than before) | steady |

Remaining honest gap: the last ~1,100 distinct top-2000 coins (chain-bound rows on tracked chains) activate as the wheel reaches their pages — automatic, no operator action needed; CG per-IP rate limiting sets the pace (minutes to ~1 hour). The Coverage view / Top view / dashboard show live progress instead of promising completion.

## 5. Rollback

Backup taken before the session: `db/custom.db.backup_pre31_*`. Schema changes are additive (6 Token columns + 1 index); revert = restore backup + `git checkout` of `src/lib/nexus/*`, `src/app/api/nexus/*`, view files listed above. No destructive migrations.

## 6. Files touched

- `prisma/schema.prisma` (additive Token fields: priceChangeD7, athUsd, athChangePct, circulatingSupply, totalSupply, lastDeepScanAt, index [cgRank,lastUpdated])
- `src/lib/nexus/config.ts` · `discovery.ts` · `scanner.ts` · `scanner-v3.ts` · `connectors/coingecko.ts` · `connectors/misc.ts`
- `src/app/api/nexus/top/route.ts` (new) · `overview/route.ts` · `coverage/route.ts`
- `src/components/nexus/store.ts` · `registry.tsx` · `app-shell.tsx` · `api.ts` · `i18n.ts` · `views/top.tsx` (new) · `views/dashboard.tsx` · `views/coverage.tsx`
