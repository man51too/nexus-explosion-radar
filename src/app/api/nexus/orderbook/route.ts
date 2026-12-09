import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { depth } from '@/lib/nexus/connectors/binance'
import { analyzeOrderBook, clusterLiquidations } from '@/lib/nexus/engines/liquidity'

export const dynamic = 'force-dynamic'

// Live order book analysis (Binance) + historical snapshots
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const symbol = (sp.get('symbol') || 'BTCUSDT').toUpperCase()
    const levels = Math.min(1000, parseInt(sp.get('levels') || '500'))

    const book = await depth(symbol, levels as 5 | 10 | 20 | 50 | 100 | 500 | 1000)
    const analytics = analyzeOrderBook(symbol, book.bids, book.asks, levels)

    // persist a snapshot every time it's requested but throttled via unique-ish key
    const recentSnapshot = await db.orderBookSnapshot.findFirst({
      where: { symbol, createdAt: { gte: new Date(Date.now() - 5 * 60_000) } },
    })
    if (!recentSnapshot) {
      await db.orderBookSnapshot.create({
        data: {
          symbol, exchange: 'binance',
          bidDepthUsd: analytics.bidDepthUsd, askDepthUsd: analytics.askDepthUsd,
          imbalance: analytics.imbalance, spreadBps: analytics.spreadBps,
          wallSide: analytics.walls[0]?.side, wallPrice: analytics.walls[0]?.price, wallUsd: analytics.walls[0]?.usd,
          topBids: JSON.stringify(book.bids.slice(0, 25)),
          topAsks: JSON.stringify(book.asks.slice(0, 25)),
        },
      }).catch(() => {})
    }

    const history = await db.orderBookSnapshot.findMany({
      where: { symbol },
      orderBy: { createdAt: 'desc' },
      take: 60,
    })

    // liquidation clusters for matching base symbol
    const base = symbol.replace(/(USDT|USDC|FDUSD)$/, '')
    const instId = `${base}-USDT-SWAP`
    const liqs = await db.liquidationEvent.findMany({
      where: { instId, ts: { gte: new Date(Date.now() - 48 * 3.6e6) } },
      orderBy: { ts: 'desc' }, take: 800,
    })
    const deriv = await db.derivative.findUnique({ where: { instId } })
    const bookBid = parseFloat(String(book.bids[0]?.[0] ?? '0'))
    const clusters = clusterLiquidations(
      liqs.map(l => ({ price: l.price, side: l.side, sizeUsd: l.sizeUsd, ts: l.ts })),
      deriv?.lastPrice ?? (bookBid > 0 ? bookBid : null),
    )

    return NextResponse.json({
      symbol,
      exchange: 'binance',
      analytics,
      orderBook: { bids: book.bids.slice(0, 50), asks: book.asks.slice(0, 50) },
      history: history.reverse().map(h => ({ ts: h.createdAt, imbalance: h.imbalance, bidDepthUsd: h.bidDepthUsd, askDepthUsd: h.askDepthUsd })),
      derivative: deriv,
      liquidationClusters: clusters.slice(0, 12),
      recentLiquidations: liqs.slice(0, 30),
      sourceNote: 'Order book: Binance Spot live depth (public API). Liquidations: OKX SWAP real forced-order feed. Liquidation USD values estimated as price×size (contract multiplier approximated).',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message, status: 'DATA_UNAVAILABLE' }, { status: 200 })
  }
}
