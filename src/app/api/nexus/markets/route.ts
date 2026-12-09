import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// EXCHANGE MARKETS + DEX POOLS (SECTION 6) — normalized market registry
// GET ?tab=exchanges | markets | pools (server-side pagination)

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const tab = sp.get('tab') || 'exchanges'
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(100, Math.max(10, parseInt(sp.get('pageSize') || '50')))
    const q = (sp.get('q') || '').toUpperCase()

    if (tab === 'exchanges') {
      const exchanges = await db.exchange.findMany({ orderBy: { marketsCount: 'desc' } })
      return NextResponse.json({ exchanges })
    }

    if (tab === 'markets') {
      const marketType = sp.get('marketType') || ''
      const exchangeId = sp.get('exchange') || ''
      const linkedOnly = sp.get('linked') === '1'
      const where = {
        ...(marketType ? { marketType } : {}),
        ...(exchangeId ? { exchangeId } : {}),
        ...(linkedOnly ? { baseTokenId: { not: null } } : {}),
        ...(q ? { OR: [{ pairSymbol: { contains: q } }, { baseSymbol: { contains: q } }] } : {}),
      }
      const [total, markets] = await Promise.all([
        db.market.count({ where }),
        db.market.findMany({
          where,
          orderBy: { volume24hUsd: 'desc' },
          take: pageSize,
          skip: page * pageSize,
        }),
      ])
      const tokenIds = [...new Set(markets.map(m => m.baseTokenId).filter((x): x is string => !!x))]
      const tokens = tokenIds.length ? await db.token.findMany({ where: { id: { in: tokenIds } }, select: { id: true, symbol: true, chainId: true, tier: true, supportLevel: true } }) : []
      const tokenMap = new Map(tokens.map(t => [t.id, t]))
      const byType = await db.market.groupBy({ by: ['marketType'], _count: { _all: true } })
      return NextResponse.json({
        total, page, pageSize, byType: byType.map(g => ({ marketType: g.marketType, count: g._count._all })),
        markets: markets.map(m => ({ ...m, baseToken: m.baseTokenId ? tokenMap.get(m.baseTokenId) ?? null : null })),
      })
    }

    // pools (DEX)
    const chainId = sp.get('chain') || ''
    const dexId = sp.get('dex') || ''
    const minLiq = parseFloat(sp.get('minLiq') || '0')
    const where = {
      marketType: 'DEX_POOL',
      ...(chainId ? { chainId } : {}),
      ...(dexId ? { exchangeId: dexId } : {}),
      ...(minLiq > 0 ? { liquidityUsd: { gte: minLiq } } : {}),
      ...(q ? { baseSymbol: { contains: q } } : {}),
    }
    const [total, pools] = await Promise.all([
      db.market.count({ where }),
      db.market.findMany({
        where,
        orderBy: { liquidityUsd: 'desc' },
        take: pageSize,
        skip: page * pageSize,
      }),
    ])
    const tokenIds = [...new Set(pools.map(p => p.baseTokenId).filter((x): x is string => !!x))]
    const tokens = tokenIds.length ? await db.token.findMany({ where: { id: { in: tokenIds } }, select: { id: true, symbol: true, name: true, chainId: true, tier: true, opportunityScore: true, riskLevel: true } }) : []
    const tokenMap = new Map(tokens.map(t => [t.id, t]))
    const byDex = await db.market.groupBy({ by: ['exchangeId'], where: { marketType: 'DEX_POOL' }, _count: { _all: true }, orderBy: { _count: { exchangeId: 'desc' } }, take: 30 })
    return NextResponse.json({
      total, page, pageSize, byDex: byDex.map(g => ({ dex: g.exchangeId, count: g._count._all })),
      pools: pools.map(p => ({ ...p, baseToken: p.baseTokenId ? tokenMap.get(p.baseTokenId) ?? null : null })),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
