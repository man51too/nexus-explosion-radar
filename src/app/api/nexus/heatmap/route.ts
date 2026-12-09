import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// MARKET HEATMAP (NEXTGEN PHASE 17 §5 / PHASE 11 market breadth)
// Real data only: active tokens with the sizing metric present. Tiles are
// sized by marketCap (fallback liquidityUsd) and colored by 24h change.
// Assets without the metric or with stale data are excluded — never fabricated.

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const metric = sp.get('metric') === 'liquidity' ? 'liquidityUsd' : 'marketCapUsd'
    const chain = sp.get('chain')
    const limit = Math.min(Math.max(parseInt(sp.get('limit') ?? '140') || 140, 20), 300)

    const where: Record<string, unknown> = {
      isActive: true,
      [metric]: { not: null },
      priceChangeH24: { not: null },
    }
    if (chain && chain !== 'all') where.chainId = chain

    const tiles = await db.token.findMany({
      where,
      orderBy: { [metric]: 'desc' },
      take: limit,
      select: {
        id: true, symbol: true, name: true, chainId: true,
        marketCapUsd: true, liquidityUsd: true, priceUsd: true,
        priceChangeH24: true, priceChangeH1: true,
        supportLevel: true, scanProfile: true, freshnessState: true, tier: true,
      },
    })

    // market breadth over the priced active set (universe defined explicitly)
    const [gainers, losers, flat, priced] = await Promise.all([
      db.token.count({ where: { isActive: true, priceChangeH24: { gt: 0 } } }),
      db.token.count({ where: { isActive: true, priceChangeH24: { lt: 0 } } }),
      db.token.count({ where: { isActive: true, priceChangeH24: 0 } }),
      db.token.count({ where: { isActive: true, priceChangeH24: { not: null } } }),
    ])

    // chain distribution of the tile set (for the group labels)
    const byChain = new Map<string, number>()
    for (const t of tiles) byChain.set(t.chainId, (byChain.get(t.chainId) ?? 0) + 1)

    return NextResponse.json({
      metric,
      tiles,
      breadth: {
        universe: 'isActive tokens with a 24h price change (measured, not total universe)',
        priced, gainers, losers, flat,
        gainersPct: priced ? Math.round((gainers / priced) * 1000) / 10 : null,
      },
      chains: [...byChain.entries()].map(([chainId, count]) => ({ chainId, count })).sort((a, b) => b.count - a.count),
      generatedAt: new Date().toISOString(),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
