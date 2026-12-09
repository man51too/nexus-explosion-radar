import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// MARKET REGIME (SECTION 16): current + history + sector rotation metrics
export async function GET() {
  try {
    const current = await db.marketRegime.findFirst({ orderBy: { createdAt: 'desc' } })
    const history = await db.marketRegime.findMany({ orderBy: { createdAt: 'desc' }, take: 96 })
    const sectors = await db.sectorMetric.findMany({ orderBy: { netFlowScore: 'desc' } })

    // BTC/ETH tickers for the header
    const [btc, eth] = await Promise.all([
      db.cexTicker.findUnique({ where: { id: 'binance:BTCUSDT' } }),
      db.cexTicker.findUnique({ where: { id: 'binance:ETHUSDT' } }),
    ])

    return NextResponse.json({
      current: current ? { ...current, evidence: JSON.parse(current.evidence || '{}') } : null,
      history,
      sectors,
      majors: {
        btc: btc ? { price: btc.lastPrice, change24h: btc.priceChangePercent24h, volumeUsd: btc.quoteVolumeUsd } : null,
        eth: eth ? { price: eth.lastPrice, change24h: eth.priceChangePercent24h, volumeUsd: eth.quoteVolumeUsd } : null,
      },
      sourceNote: 'Regime from real Binance tickers (BTC/ETH) + tracked DEX token universe. Sectors classified by documented keyword taxonomy; rotation score = performance (60%) + relative volume (40%).',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
