import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { sourceHealthSnapshot } from '@/lib/nexus/http'

export const dynamic = 'force-dynamic'

const REGISTRY = [
  { id: 'dexscreener', name: 'DEX Screener', category: 'DEX', requiresKey: false, notes: 'Primary DEX discovery — pairs, volume, txns, liquidity. 300 req/min.' },
  { id: 'geckoterminal', name: 'GeckoTerminal', category: 'DEX', requiresKey: false, notes: 'New pools, trending, OHLCV candles. 30 req/min.' },
  { id: 'goplus', name: 'GoPlus Security', category: 'SECURITY', requiresKey: false, notes: 'EVM token security: honeypot/mint/LP-lock/tax. Solana unsupported (DATA UNAVAILABLE).' },
  { id: 'binance', name: 'Binance Spot', category: 'CEX', requiresKey: false, notes: 'Tickers, live order book depth, klines. Futures API geo-blocked (418) — using OKX.' },
  { id: 'okx', name: 'OKX Derivatives', category: 'DERIVATIVES', requiresKey: false, notes: 'Funding rates, open interest, REAL liquidation orders (public feed).' },
  { id: 'defillama', name: 'DefiLlama', category: 'DEFI', requiresKey: false, notes: 'Chain TVL, protocol data.' },
  { id: 'coinpaprika', name: 'CoinPaprika', category: 'MARKET', requiresKey: false, notes: 'Global market cap/volume/dominance. Replaces rate-limited CoinGecko.' },
  { id: 'rpc:ethereum', name: 'Ethereum RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs (Uniswap V2/V3 Swap events). Public endpoint.' },
  { id: 'rpc:bsc', name: 'BSC RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs.' },
  { id: 'rpc:base', name: 'Base RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs.' },
  { id: 'rpc:arbitrum', name: 'Arbitrum RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs.' },
  { id: 'rpc:polygon', name: 'Polygon RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs.' },
  { id: 'rpc:avalanche', name: 'Avalanche RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs.' },
  { id: 'rpc:optimism', name: 'Optimism RPC (publicnode)', category: 'ON-CHAIN', requiresKey: false, notes: 'Whale swap logs.' },
  { id: 'rss:Cointelegraph', name: 'Cointelegraph RSS', category: 'NEWS', requiresKey: false, notes: 'News feed.' },
  { id: 'rss:Decrypt', name: 'Decrypt RSS', category: 'NEWS', requiresKey: false, notes: 'News feed.' },
]

export async function GET() {
  try {
    const live = sourceHealthSnapshot()
    const persisted = await db.apiSource.findMany()
    const persistedMap = new Map(persisted.map(p => [p.id, p]))

    const sources = REGISTRY.map(r => {
      const p = persistedMap.get(r.id)
      const l = live[r.id]
      return {
        ...r,
        status: l?.status ?? p?.status ?? 'UNKNOWN',
        lastSuccessAt: l?.lastSuccess ?? p?.lastSuccessAt ?? null,
        lastError: p?.lastError ?? null,
        avgLatencyMs: l?.avgLatency ?? p?.avgLatencyMs ?? null,
        totalCalls: (l?.calls ?? 0) + 0,
        totalErrors: l?.errors ?? p?.totalErrors ?? 0,
      }
    })

    // unavailable sources documented transparently
    const unavailable = [
      { name: 'CoinGecko', reason: 'HTTP 429 rate-limited from this environment — replaced by CoinPaprika for global data.' },
      { name: 'Binance Futures (fapi)', reason: 'HTTP 418 geo-restriction — derivatives data sourced from OKX instead.' },
      { name: 'Bybit', reason: 'HTTP 403 blocked.' },
      { name: 'CoinDesk RSS', reason: 'HTTP 403 blocked — using Cointelegraph + Decrypt.' },
      { name: 'Arkham / Nansen / Birdeye / Etherscan API', reason: 'Require paid API keys — wallet deep-history limited to self-collected RPC data.' },
      { name: 'GoPlus Solana', reason: 'Solana endpoint 404 on reachable domain — Solana token risk uses derived metrics only.' },
    ]

    return NextResponse.json({ sources, unavailable })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
