import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { poolOhlcv, type Timeframe } from '@/lib/nexus/connectors/geckoterminal'
import { klines } from '@/lib/nexus/connectors/binance'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const sp = req.nextUrl.searchParams
    const tf = (sp.get('tf') || '1h') as Timeframe
    const limit = Math.min(500, parseInt(sp.get('limit') || '200'))

    const token = await db.token.findUnique({ where: { id } })
    if (!token) return NextResponse.json({ error: 'TOKEN_NOT_FOUND' }, { status: 404 })

    // CEX symbol support: id like "binance:BTCUSDT"
    if (id.startsWith('binance:')) {
      const symbol = id.replace('binance:', '')
      const interval = tf === '1h' ? '1h' : tf === '4h' ? '4h' : tf === '1d' ? '1d' : tf === '15m' ? '15m' : '1h'
      const raw = await klines(symbol, interval, limit)
      const candles = raw.map(k => ({ ts: Number(k[0]), o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]) }))
      return NextResponse.json({ source: 'binance', timeframe: interval, candles })
    }

    if (!token.primaryPairAddr) {
      return NextResponse.json({ source: null, candles: [], status: 'DATA_UNAVAILABLE', message: 'No primary pair for this token' })
    }

    const network = token.chainId === 'avalanche' ? 'avax' : token.chainId === 'optimism' ? 'optimistic' : token.chainId
    const candles = await poolOhlcv(network, token.primaryPairAddr, tf, limit).catch(() => [])
    return NextResponse.json({
      source: candles.length ? 'geckoterminal' : null,
      timeframe: tf,
      candles,
      status: candles.length ? 'LIVE' : 'DATA_UNAVAILABLE',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message, candles: [], status: 'ERROR' }, { status: 200 })
  }
}
