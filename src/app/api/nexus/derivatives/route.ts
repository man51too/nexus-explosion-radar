import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { analyzeSqueeze } from '@/lib/nexus/engines/squeeze'

export const dynamic = 'force-dynamic'

// DERIVATIVES INTELLIGENCE (SECTION 8): funding/OI/squeeze radar from real OKX data
export async function GET() {
  try {
    const derivatives = await db.derivative.findMany({ orderBy: { openInterestUsd: 'desc' } })
    const since = new Date(Date.now() - 24 * 3.6e6)
    const liqs = await db.liquidationEvent.findMany({ where: { ts: { gte: since } } })

    const rows = derivatives.map(d => {
      const shortLiq = liqs.filter(l => l.instId.startsWith(d.baseSymbol.toUpperCase()) && l.side === 'short').reduce((s, l) => s + l.sizeUsd, 0)
      const longLiq = liqs.filter(l => l.instId.startsWith(d.baseSymbol.toUpperCase()) && l.side === 'long').reduce((s, l) => s + l.sizeUsd, 0)
      const squeeze = analyzeSqueeze(d, shortLiq, longLiq)
      return {
        instId: d.instId,
        baseSymbol: d.baseSymbol,
        lastPrice: d.lastPrice,
        fundingRate: d.fundingRate,
        openInterestUsd: d.openInterestUsd,
        shortLiq24hUsd: shortLiq,
        longLiq24hUsd: longLiq,
        shortSqueezeScore: squeeze.shortSqueezeScore,
        longSqueezeRisk: squeeze.longSqueezeRisk,
        drivers: squeeze.drivers,
        warnings: squeeze.warnings,
        lastUpdated: d.lastUpdated,
      }
    }).sort((a, b) => b.shortSqueezeScore - a.shortSqueezeScore)

    return NextResponse.json({
      derivatives: rows,
      totals: {
        tracked: derivatives.length,
        squeezeCandidates: rows.filter(r => r.shortSqueezeScore >= 50).length,
        longRisk: rows.filter(r => r.longSqueezeRisk >= 50).length,
        liquidations24h: liqs.length,
        shortLiqUsd: liqs.filter(l => l.side === 'short').reduce((s, l) => s + l.sizeUsd, 0),
        longLiqUsd: liqs.filter(l => l.side === 'long').reduce((s, l) => s + l.sizeUsd, 0),
      },
      sourceNote: 'Funding/OI from OKX SWAP public API; liquidations from the real forced-orders feed (USD values estimated from price×size — contract multipliers vary). Squeeze scores combine funding, OI, and forced-order asymmetry.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
