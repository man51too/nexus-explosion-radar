# ARCHITECTURE.md — NEXUS EXPLOSION RADAR

```
┌───────────────────────────── Machine (2 vCPU / 4 GB) ─────────────────────────────┐
│                                                                                   │
│  Browser (user)                                                                   │
│    │  https via Caddy gateway (:81)                                               │
│    ▼                                                                              │
│  ┌─────────────────────────────┐      ┌──────────────────────────────────┐        │
│  │ Next.js 16 app  (port 3000) │      │ mini-services/realtime (:3003)   │        │
│  │  ├─ /            SPA shell  │◄────►│  socket.io server (path "/")     │        │
│  │  │  27 views, fa/en, RTL    │  WS  │  reads DB (WAL) every 4s:        │        │
│  │  ├─ /api/nexus/* REST API   │      │  pulse / signals:new / whale:new │        │
│  │  └─ instrumentation.ts      │      └───────────────┬──────────────────┘        │
│  │      └─ SCANNER (24/7) ─────┼──────────────────────┼───────────────┐           │
│  └──────────┬──────────────────┘                      │               │           │
│             │ Prisma (writes)                Prisma (reads, WAL)      │           │
│             ▼                                                             ▼           │
│  ┌─────────────────────────── SQLite (db/custom.db, WAL) ─────────────────────┐  │
│  │  Token/Snapshot/Pair · SecurityAssessment · StructureAnalysis · Signal     │  │
│  │  WhaleActivity · Wallet · LiquidationEvent · Derivative · OrderBookSnapshot│  │
│  │  NewsItem · MlModel/Prediction · OhlcvCache · Paper* · ApiSource · …       │  │
│  └───────────────────────────────────────────────────────────────────────────┘  │
│                                                                                   │
│  Scanner cycles (all inside Next.js Node process, single-instance guarded):       │
│   TIER1 (2m)  discovery: DS search/boosts/profiles + GT new-pools (rotating 3)   │
│   TIER2 (5m)  deep: GoPlus security + GT 1h candles → structure analysis         │
│   TIER3 (2m)  top-36 rescan + EVM whale-swap logs via public RPC                 │
│   CEX (1m)    Binance 24h tickers                                                │
│   DERIV (2m)  OKX funding/OI + real liquidation orders (BTC/ETH + rotating)      │
│   SIGNALS(2m) score top-450 → early/confirmed lifecycle → outcomes/autopsy/missed│
│   NEWS (10m)  RSS fetch → dedupe → catalyst categorize → token match             │
│   ML (30m)    candle-feature logistic regression (walk-forward) + predictions    │
│   HEALTH(1m)  DefiLlama chains, Paprika global, wallet stats, paper MTM          │
│   PRUNE (15m) retention windows, stale deactivation, token cap                   │
└───────────────────────────────────────────────────────────────────────────────────┘
```

## Key decisions

1. **Scanner in-process** (`src/instrumentation.ts` → `src/lib/nexus/scanner.ts`) — survives as long as the server runs; restart-safe (cursors persisted in `Setting` table); avoids multi-process SQLite write contention (only the Next.js process writes).
2. **Realtime as a separate mini-service** — read-only DB access (WAL allows concurrent reader), pushes `pulse`, `signals:new`, `whale:new`, `missed:opportunity` over socket.io. Frontend connects via gateway: `io('/?XTransformPort=3003')`.
3. **One page, 27 views** — the platform constraint (only `/` is user-visible) is satisfied with a client-side view registry (`src/components/nexus/registry.tsx`) + token-profile overlay.
4. **Honest data layer** — every external call goes through `nexusFetch` (retry × exponential backoff × circuit breaker × per-source health persisted to `ApiSource`). Unavailable data surfaces as `DATA UNAVAILABLE` / `STALE DATA` in the UI, never as zeros or fabricated numbers.
5. **Engine purity** — analysis engines (`src/lib/nexus/engines/*`) are pure functions of (token, history, market context) so every score is reproducible and auditable.

## API surface (prefix `/api/nexus`)

`overview` · `tokens` (+`tokens/{id}`, `tokens/{id}/candles`) · `signals` (+`signals/{id}`) · `whales` · `wallets` · `liquidity` · `orderbook` · `cex` · `news` · `ml` · `backtest` (POST) · `paper` (GET/POST) · `watchlist` (GET/POST/DELETE) · `sources` · `health` · `scan` (POST manual cycle trigger)
