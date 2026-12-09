import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { clusterLiquidations } from '@/lib/nexus/engines/liquidity'

export const dynamic = 'force-dynamic'

// Liquidity intelligence: derivatives (funding/OI), liquidation heatmap across symbols
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const focus = sp.get('focus') || 'BTC'

    const derivatives = await db.derivative.findMany({ orderBy: { openInterestUsd: 'desc' } })

    const since = new Date(Date.now() - 48 * 3.6e6)
    const events = await db.liquidationEvent.findMany({
      where: { ts: { gte: since } },
      orderBy: { ts: 'desc' },
      take: 2000,
    })

    // cluster per instId
    const byInst = new Map<string, typeof events>()
    for (const e of events) {
      if (!byInst.has(e.instId)) byInst.set(e.instId, [])
      byInst.get(e.instId)!.push(e)
    }
    const heatmap = [...byInst.entries()].map(([instId, evs]) => {
      const deriv = derivatives.find(d => d.instId === instId)
      const clusters = clusterLiquidations(
        evs.map(e => ({ price: e.price, side: e.side, sizeUsd: e.sizeUsd, ts: e.ts })),
        deriv?.lastPrice ?? null,
      )
      return {
        instId,
        base: instId.replace('-USDT-SWAP', ''),
        lastPrice: deriv?.lastPrice ?? null,
        fundingRate: deriv?.fundingRate ?? null,
        openInterestUsd: deriv?.openInterestUsd ?? null,
        longLiqUsd: evs.filter(e => e.side === 'long').reduce((s, e) => s + e.sizeUsd, 0),
        shortLiqUsd: evs.filter(e => e.side === 'short').reduce((s, e) => s + e.sizeUsd, 0),
        clusters: clusters.slice(0, 10),
        events: evs.length,
      }
    }).sort((a, b) => (b.longLiqUsd + b.shortLiqUsd) - (a.longLiqUsd + a.shortLiqUsd))

    // focus symbol detail
    const focusInst = `${focus}-USDT-SWAP`
    const focusEvents = byInst.get(focusInst) ?? []
    const focusDeriv = derivatives.find(d => d.instId === focusInst) ?? null
    const focusClusters = clusterLiquidations(
      focusEvents.map(e => ({ price: e.price, side: e.side, sizeUsd: e.sizeUsd, ts: e.ts })),
      focusDeriv?.lastPrice ?? null,
    )

    return NextResponse.json({
      derivatives,
      heatmap,
      focus: { instId: focusInst, derivative: focusDeriv, clusters: focusClusters, events: focusEvents.slice(0, 60).reverse() },
      totals: {
        longLiqUsd48h: events.filter(e => e.side === 'long').reduce((s, e) => s + e.sizeUsd, 0),
        shortLiqUsd48h: events.filter(e => e.side === 'short').reduce((s, e) => s + e.sizeUsd, 0),
        events: events.length,
        symbols: byInst.size,
      },
      sourceNote: 'Real liquidation events from OKX public forced-order feed (48h window). Squeeze candidates: heavy short-liquidation clusters above price + negative funding.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
