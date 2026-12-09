import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { poolOhlcv } from '@/lib/nexus/connectors/geckoterminal'
import { backtestCandles, findHistoricalPumps, DEFAULT_BT, type BacktestParams } from '@/lib/nexus/engines/trading'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const tokenId: string = body.tokenId || ''
    const params: BacktestParams = { ...DEFAULT_BT, ...(body.params || {}) }

    if (!tokenId) return NextResponse.json({ error: 'tokenId required' }, { status: 400 })

    const token = await db.token.findUnique({ where: { id: tokenId } })
    if (!token) return NextResponse.json({ error: 'TOKEN_NOT_FOUND' }, { status: 404 })

    if (tokenId.startsWith('binance:')) {
      return NextResponse.json({ error: 'Backtesting currently supports DEX pools with GeckoTerminal candles' }, { status: 400 })
    }
    if (!token.primaryPairAddr) {
      return NextResponse.json({ error: 'DATA_UNAVAILABLE — no primary pool for this token' }, { status: 404 })
    }

    const network = token.chainId === 'avalanche' ? 'avax' : token.chainId === 'optimism' ? 'optimistic' : token.chainId
    // prefer fresh cache (<30min), else live fetch (resilient to circuit breaker)
    const cacheId = `${token.chainId}:${token.primaryPairAddr}:1h`
    const cached = await db.ohlcvCache.findUnique({ where: { id: cacheId } })
    let candles: { ts: number; o: number; h: number; l: number; c: number; v: number }[] = []
    let source = 'geckoterminal-cache'
    const cacheFresh = cached && Date.now() - cached.fetchedAt.getTime() < 30 * 60_000
    if (cacheFresh) {
      try { candles = JSON.parse(cached!.candles) } catch { candles = [] }
    }
    if (!candles.length) {
      candles = await poolOhlcv(network, token.primaryPairAddr, '1h', 1000).catch(() => [])
      source = 'geckoterminal-live'
    }
    if (candles.length < 80) {
      return NextResponse.json({ error: 'DATA_UNAVAILABLE — insufficient candle history for this pool', candles: candles.length }, { status: 200 })
    }

    const { trades, stats } = backtestCandles(candles, params)
    const pumps = findHistoricalPumps(candles)

    // GeckoTerminal candle ts are epoch SECONDS — rescale defensively for ms or s
    const toIso = (ts: number) => new Date(ts < 1e12 ? ts * 1000 : ts).toISOString()
    return NextResponse.json({
      token: { id: token.id, symbol: token.symbol, name: token.name, chainId: token.chainId },
      params,
      candlesUsed: candles.length,
      candleFrom: toIso(candles[0].ts),
      candleTo: toIso(candles[candles.length - 1].ts),
      stats,
      trades: trades.slice(-100),
      prePumpReplays: pumps,
      disclaimer: 'Backtest on real historical OHLCV (GeckoTerminal). Fees + slippage applied per params. Past performance ≠ future results.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
