# PROJECT_AUDIT.md — NEXUS EXPLOSION RADAR

**Audit date:** Session start | **Auditor:** Autonomous build agent | **Verdict:** Greenfield build on clean scaffold

## A. Project Structure (BEFORE build)

| Area | State |
|---|---|
| Frontend | Fresh Next.js 16 scaffold (`page.tsx` = starter), 52 shadcn/ui components unused |
| Backend | Single stub API route (`/api` → "Hello world") |
| Database | Empty Prisma schema (demo User/Post models), SQLite at `db/custom.db` |
| Background workers | None |
| WebSocket services | Example only (`examples/websocket`, not running) |
| Trading engines / AI agents / collectors | None existed |

**Rule applied (SECTION 01):** No working crypto capability existed → nothing was rewritten or destroyed. The scaffold's UI kit, fonts, lint/ts config and dev tooling were preserved and extended.

## B. Runtime Audit (at build time)

- Next.js 16.1.3 dev server on port 3000 (only externally-exposed app port; gateway on :81 via Caddy)
- RAM 4 GB (≈1.0 GB used), 2 vCPU, disk 28% used
- No conflicting processes; mini-services directory empty

## C. Data-Source Connectivity Audit (verified with live HTTP probes)

| Source | Status | Role in platform |
|---|---|---|
| DEX Screener | 200 OK | Primary DEX discovery: pairs, volume m5–h24, txns, liquidity, boosts, profiles |
| GeckoTerminal | 200 OK | New pools, trending, OHLCV candles (30 req/min, burst-sensitive) |
| GoPlus (api.gopluslabs.io) | 200 OK | EVM token security: honeypot/mint/freeze/LP/tax/holders |
| Binance Spot | 200 OK | 24h tickers, live order book depth, klines |
| OKX v5 (public) | 200 OK | SWAP funding, open interest, **real liquidation orders** |
| DefiLlama | 200 OK | Chain TVL |
| CoinPaprika | 200 OK | Global market cap/volume/dominance |
| EVM RPCs (publicnode, drpc) | 200 OK | Whale swap logs (Uniswap V2/V3 Swap events) |
| Solana RPC (mainnet) | 200 OK | Reachable (signature queries) |
| RSS (Cointelegraph, Decrypt) | 200 OK | News intelligence |
| CoinGecko | 429 | Rate-limited from this IP → replaced by CoinPaprika |
| Binance Futures | 418 | Geo-blocked → replaced by OKX derivatives |
| Bybit / CoinDesk RSS / llamarpc | 403 | Blocked → alternatives in use |
| GoPlus Solana endpoint | 404 | Not available → Solana risk = derived metrics only |
| Arkham / Nansen / Birdeye / Etherscan API | Key required | Out of scope (paid) → wallet data is self-collected via public RPC |

## D. Quality Audit (before build)

- TypeScript strict: passing; ESLint: passing (0 findings)
- Technical debt: none (empty scaffold)
- Architecture decision: single Next.js app (SPA on `/`) + scanner engine inside the Node process (via `instrumentation.ts`) + socket.io realtime mini-service (:3003) + SQLite WAL shared read/write

## E. Capability Inventory (AFTER this build session)

Built and live: discovery (DEX+CEX+new pools), snapshot time-series, volume-anomaly engine, accumulation engine, liquidity engine + trade-impact simulator (constant-product), market-structure engine (EMA/RSI/MACD/ATR/BB/S&R/BOS on real candles), token-risk engine (GoPlus + derived), multi-factor scoring (8 components, coverage-aware), early/confirmed signal lifecycle with evidence + autopsy + missed-opportunity detection, whale detection via EVM RPC logs, wallet stats + smart-money classification, wallet co-trading graph, news matching + catalyst categorization, Binance order-book analytics (walls/imbalance/slippage/spoof heuristics), OKX liquidation collection + clustering/heatmap, ML (logistic regression, walk-forward, 3 targets), backtesting (real OHLCV, fees+slippage, MFE/MAE, pre-pump replay), paper trading (live prices, AMM slippage, fees), 27-view bilingual (fa/en) RTL terminal UI, realtime socket alerts, system health + source registry.

See `KNOWN_LIMITATIONS.md` for what is NOT covered.
