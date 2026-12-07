# GLOBAL_ASSET_COVERAGE.md — Measured Asset Coverage Report

**Generated:** 2026-12-02T07:40:48.675Z · **Generator:** `bun run scripts/generate-coverage.ts` (reads the live SQLite database — no number in this file is hand-written)

## 1. Canonical assets

- **Total canonical assets:** 29,977
- Discovered via CoinGecko universe (contract metadata): 29,767
- Discovered via DEX Screener (live DEX activity): 190
- Native chain assets registered: 20
- Distinct symbols shared by multiple assets (explicit cross-chain duplicates, never merged): 4,995
- Asset links: SAME_PLATFORM 1,305 · WRAPPED 4

## 2. Assets by chain (top 20)

| Chain | Assets |
|---|---|
| solana | 7,160 |
| ethereum | 5,716 |
| bsc | 4,434 |
| arbitrum | 3,225 |
| base | 2,800 |
| optimism | 963 |
| ton | 929 |
| mantle | 798 |
| ink | 770 |
| polygon | 764 |
| avalanche | 658 |
| external | 344 |
| sui | 141 |
| fantom | 126 |
| cronos | 119 |
| hyperliquid | 95 |
| sonic | 86 |
| zksync | 85 |
| tron | 81 |
| linea | 79 |

Tracked chain registry: 20 chains with active pipelines. Chain health: Arbitrum 25 (NOT_CONFIGURED) · Avalanche 41 (UP) · Base 29 (NOT_CONFIGURED) · Polygon 26 (DEGRADED) · BSC 39 (UP) · Ethereum 40 (UP) · Blast 35 (NOT_CONFIGURED) · Solana 26 (NOT_CONFIGURED) · Optimism 26 (NOT_CONFIGURED) · Tron 40 (NOT_CONFIGURED) · TON 23 (NOT_CONFIGURED) · Sui 34 (NOT_CONFIGURED) · Aptos 42 (NOT_CONFIGURED) · Linea 35 (NOT_CONFIGURED) · zkSync 47 (NOT_CONFIGURED) · Scroll 36 (NOT_CONFIGURED) · Sei 91 (NOT_CONFIGURED) · Hyperliquid 49 (NOT_CONFIGURED) · Berachain 38 (NOT_CONFIGURED) · Bitcoin 91 (NOT_CONFIGURED)

## 3. Assets by support level (the honest ladder)

| Level | Meaning | Assets |
|---|---|---|
| L1 | Metadata available | 25,980 |
| L2 | Market data available | 3,787 |
| L3 | Historical OHLCV/snapshots | 43 |
| L4 | Liquidity + trade activity | 40 |
| L6 | Fully analyzed with validated signals | 127 |

**Support-level rollups (what "supported" actually means here):**
- Identity verified (L1+): 29,977
- Live market data (L2+): 3,997
- Historical data (L3+): 210
- Liquidity & trade activity analysis (L4+): 167
- Wallet / smart-money intelligence (L5+): 127
- Fully analyzed with validated signals (L6): 127

## 4. Assets by monitoring tier

| Tier | Meaning | Assets |
|---|---|---|
| — | not yet assigned | 106 |
| A | High-liquidity | 36 |
| B | Established mid-cap | 4 |
| C | Small-cap | 7 |
| D | Low-cap / emerging | 26 |
| E | Newly discovered (<24h) | 3,067 |
| F | High-risk / suspicious | 26 |
| G | User watchlist | 1 |
| I | Insufficient data | 26,704 |

## 5. Data freshness (measured at generation time)

- UNKNOWN: 1
- LIVE: 3,992
- UNAVAILABLE: 25,984
- Prices updated in the last 30 min: 29,977 · older than 2h (with price): 0

## 6. Availability & identity

- ACTIVE: 29,977
- verification CROSS_SOURCE_VERIFIED: 26
- verification METADATA_VERIFIED: 29,765
- verification UNVERIFIED: 186
- assetType UNSET: 188
- assetType EXTERNAL: 344
- assetType NATIVE: 20
- assetType TOKEN: 29,421
- assetType WRAPPED: 4
- Watchlisted: 1

## 7. Markets & exchanges

- **Markets registered:** 2,827 (DEX_POOL 153 · PERP 560 · SPOT 2,114)
- Markets linked to a canonical asset (verified identity): 1,184 (41.9%) — the rest are deliberately unlinked ambiguous symbols
- DEX pools tracked: 196

| Exchange | Type | Status | Markets |
|---|---|---|---|
| Binance | CEX | UP | 862 |
| OKX | CEX | UP | 1,810 |

## 8. Intelligence coverage

- Assets with snapshot history: 212
- Assets with OHLCV candles: 43
- Assets with security analysis (last 72h): 127
- Assets with observed whale activity: 1
- Assets with computed scores: 212
- Assets with evaluated (non-pending) forecasts: 18

## 9. Data-source coverage

| Source | Status | Last success |
|---|---|---|
| dexscreener | UP | 2026-12-02T07:40:47.165Z |
| geckoterminal | DOWN | 2026-12-02T07:31:53.662Z |
| rss:Decrypt | UP | 2026-12-02T07:36:16.464Z |
| binance | UP | 2026-12-02T07:20:50.196Z |
| rpc:polygon | DEGRADED | never |
| goplus | UP | 2026-12-02T07:36:44.459Z |
| defillama | UP | 2026-12-02T07:39:16.294Z |
| okx | UP | 2026-12-02T07:40:20.411Z |
| rss:Cointelegraph | UP | 2026-12-02T07:16:52.871Z |
| rpc:ethereum | UP | 2026-12-02T07:36:50.660Z |
| rpc:bsc | UP | 2026-12-02T07:38:29.707Z |
| rpc:avalanche | UP | 2026-12-02T07:27:00.785Z |
| coinpaprika | UP | 2026-12-02T07:39:24.322Z |
| coingecko | UP | 2026-12-02T07:39:08.786Z |
| rpc:base | UP | 2026-12-02T07:40:39.888Z |

## 10. Discovery activity (last 24h)

- NEW_ASSET: 25
- NEW_LISTING: 535

## 11. Known limitations

- CoinGecko universe assets (L1) have metadata but no per-asset polling; market data arrives via the top-2000 markets rotation (8 pages × 250, one page per discovery cycle).
- Public EVM RPC whale scanning is DEGRADED on some chains — L5 coverage depends on RPC health and accumulated history.
- Derivatives coverage is OKX-only; Binance is spot-only.
- Freshness states are recomputed every 2 minutes; a state shown here reflects the last cycle.
- Snapshot retention is 72h; OHLCV caches hold the latest 240 1h candles per pair.
