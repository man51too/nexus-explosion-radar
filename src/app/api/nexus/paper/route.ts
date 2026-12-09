import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { paperBuy, paperSell, getOrCreatePortfolio } from '@/lib/nexus/engines/trading'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const pf = await getOrCreatePortfolio()
    const [positions, trades] = await Promise.all([
      db.paperPosition.findMany({ where: { portfolioId: pf.id }, orderBy: { openedAt: 'desc' } }),
      db.paperTrade.findMany({ where: { portfolioId: pf.id }, orderBy: { executedAt: 'desc' }, take: 100 }),
    ])

    // mark to market
    const openPositions = positions.filter(p => p.status === 'OPEN')
    const tokenIds = [...new Set(openPositions.map(p => p.tokenId))]
    const tokens = await db.token.findMany({ where: { id: { in: tokenIds } }, select: { id: true, priceUsd: true, priceChangeH24: true } })
    const priceMap = new Map(tokens.map(t => [t.id, t]))

    let equity = pf.cashUsd
    const enriched = positions.map(p => {
      const price = priceMap.get(p.tokenId)?.priceUsd ?? null
      const currentUsd = p.status === 'OPEN' && price ? p.amount * price : p.exitUsd
      const unrealizedPnl = p.status === 'OPEN' && price ? (p.amount * price - p.entryUsd) : p.pnlUsd
      const pnlPct = p.status === 'OPEN' && price && p.entryUsd > 0 ? ((p.amount * price - p.entryUsd) / p.entryUsd) * 100 : p.pnlPercent
      if (p.status === 'OPEN' && currentUsd) equity += currentUsd
      return {
        ...p, currentPrice: price, currentUsd, unrealizedPnl, pnlPct,
        priceChangeH24: priceMap.get(p.tokenId)?.priceChangeH24 ?? null,
        dataStatus: p.status === 'OPEN' && !price ? 'PRICE_UNAVAILABLE' : 'LIVE',
      }
    })

    const closed = positions.filter(p => p.status === 'CLOSED')
    const wins = closed.filter(p => (p.pnlUsd ?? 0) > 0)

    return NextResponse.json({
      portfolio: {
        id: pf.id, name: pf.name, initialUsd: pf.initialUsd,
        cashUsd: pf.cashUsd, equityUsd: equity,
        totalReturnPct: ((equity - pf.initialUsd) / pf.initialUsd) * 100,
        openCount: openPositions.length,
        closedCount: closed.length,
        winRate: closed.length ? wins.length / closed.length : null,
        realizedPnl: closed.reduce((s, p) => s + (p.pnlUsd ?? 0), 0),
      },
      positions: enriched,
      trades,
      note: 'Paper trading executes against LIVE market prices with constant-product slippage model + fees. No real funds involved.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const action = body.action as 'buy' | 'sell' | 'reset'
    if (action === 'buy') {
      const tokenId: string = body.tokenId
      const usdAmount = parseFloat(body.usdAmount)
      if (!tokenId || !(usdAmount > 0)) return NextResponse.json({ error: 'tokenId and usdAmount required' }, { status: 400 })
      const r = await paperBuy(tokenId, usdAmount, body.signalId)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
      return NextResponse.json({ ok: true, positionId: r.positionId })
    }
    if (action === 'sell') {
      const positionId: string = body.positionId
      if (!positionId) return NextResponse.json({ error: 'positionId required' }, { status: 400 })
      const r = await paperSell(positionId)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
      return NextResponse.json({ ok: true })
    }
    if (action === 'reset') {
      const pf = await getOrCreatePortfolio()
      await db.paperPosition.deleteMany({ where: { portfolioId: pf.id } })
      await db.paperTrade.deleteMany({ where: { portfolioId: pf.id } })
      await db.paperPortfolio.update({ where: { id: pf.id }, data: { cashUsd: pf.initialUsd } })
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
