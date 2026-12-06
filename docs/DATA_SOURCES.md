# DATA_SOURCES.md — NEXUS EXPLOSION RADAR

All sources are **free public APIs — no API keys required**. Live health: System → API & Data Sources view (`/api/nexus/sources`).

## Active sources

| # | Source | Category | What we use | Rate behavior | Notes |
|---|---|---|---|---|---|
| 1 | **DEX Screener** `api.dexscreener.com` | DEX | search, token-boosts, latest profiles, batch token data (30/req): price, volume m5–h24, buy/sell txns, liquidity, mcap/FDV, pair age, logos | 300 req/min — our budget ≈20/2min | Primary discovery + live metrics |
| 2 | **GeckoTerminal** `api.geckoterminal.com` | DEX | new_pools (10 networks, rotating 3/cycle), OHLCV candles (1h/15m/4h/1d) | 30 req/min, burst-sensitive — requests spaced 1.5s | Candles power structure/backtest/ML |
| 3 | **GoPlus Security** `api.gopluslabs.io` | SECURITY | EVM token security: honeypot, mintable, proxy, freeze, taxes, LP lock, holder concentration, creator share | ~30 req/min | EVM chains only (see limitations) |
| 4 | **Binance Spot** `api.binance.com` | CEX | all 24h tickers (1 request), live order-book depth (≤1000 levels), klines | weight-based 6000/min — negligible usage | Futures API geo-blocked (418) |
| 5 | **OKX v5 public** `www.okx.com` | DERIVATIVES | SWAP funding rates, open interest, **real liquidation orders** (forced fills with price/size/side/time) | 4 symbols/cycle rotation | Liquidation heatmap + squeeze context |
| 6 | **DefiLlama** `api.llama.fi` | DEFI | chain TVL | generous | Chain coverage stats |
| 7 | **CoinPaprika** `api.coinpaprika.com` | MARKET | global market cap, 24h volume, BTC dominance | 25k/mo free — 1/min usage | Replaces rate-limited CoinGecko |
| 8 | **Public EVM RPCs** `*.publicnode.com`, `eth.drpc.org` | ON-CHAIN | `eth_getLogs` (Uniswap V2/V3 Swap events) for whale detection; `token0()`, `decimals()` calls | public nodes, rotating | Read-only, no keys |
| 9 | **RSS news** `cointelegraph.com/rss`, `decrypt.co/feed` | NEWS | headlines → catalyst categorization (LISTING/PARTNERSHIP/FUNDING/UNLOCK/LAUNCH/AIRDROP/REGULATION/SECURITY/UPGRADE) → token symbol matching | 2 feeds/10min | Deduped by GUID |
| 10 | **Solana RPC** `api.mainnet.solana.com` | ON-CHAIN | reserved for Solana tx enrichment | available | Solana whale flows currently shown as DEX-aggregate proxies (see limitations) |

## Unavailable in this environment (transparently documented, never faked)

| Source | Reason | Replacement |
|---|---|---|
| CoinGecko REST | HTTP 429 (shared-IP rate limit) | CoinPaprika for global stats |
| Binance Futures (fapi) | HTTP 418 geo-restriction | OKX derivatives |
| Bybit | HTTP 403 | — |
| CoinDesk RSS | HTTP 403 | Cointelegraph + Decrypt |
| GoPlus Solana endpoint | 404 on reachable domain | Derived risk metrics for Solana tokens |
| Arkham / Nansen / Birdeye / Etherscan / Helius / Alchemy | Paid API keys | Self-collected whale/wallet data via public RPCs; deep wallet history labeled DATA UNAVAILABLE |

## Connector guarantees (SECTION 16)

Every connector call passes through `nexusFetch` (`src/lib/nexus/http.ts`):
- Timeout (per-source) · Retry with exponential backoff (+jitter) · Rate-limit-aware backoff (×2)
- Circuit breaker: opens after 4 consecutive failures (90s, 180s on 429)
- Per-source health registry persisted to `ApiSource` (status UP/DEGRADED/DOWN, latency, call/error counters) — surfaced live in the UI
- All data carries source attribution and timestamps; stale data is labeled (20 min → STALE, 120 min → very stale)
