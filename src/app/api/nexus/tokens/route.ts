import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'

export const dynamic = 'force-dynamic'

const SORTABLE = {
  opportunityScore: { opportunityScore: 'desc' as const },
  volume: { volumeH24: 'desc' as const },
  liquidity: { liquidityUsd: 'desc' as const },
  priceChange: { priceChangeH24: 'desc' as const },
  anomaly: { anomalyScore: 'desc' as const },
  accumulation: { accumulationScore: 'desc' as const },
  risk: { riskScore: 'desc' as const },
  confidence: { confidence: 'desc' as const },
  newest: { firstSeenAt: 'desc' as const },
  change1h: { priceChangeH1: 'desc' as const },
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const view = sp.get('view') || 'radar'
    const chain = sp.get('chain') || ''
    const search = sp.get('q') || ''
    const sort = (sp.get('sort') || 'opportunityScore') as keyof typeof SORTABLE
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(100, parseInt(sp.get('pageSize') || '50'))
    const minLiq = parseFloat(sp.get('minLiq') || '0')
    const minScore = parseFloat(sp.get('minScore') || '0')
    const riskFilter = sp.get('risk') || '' // 'exclude-critical' | 'safe' | 'all'
    const hasPool = sp.get('hasPool') === '1'

    const where: Prisma.TokenWhereInput = { isActive: true }
    if (chain) where.chainId = chain
    if (hasPool) where.primaryPairAddr = { not: null }
    if (search) {
      where.OR = [
        { symbol: { contains: search.toUpperCase() } },
        { name: { contains: search } },
        { address: { contains: search } },
      ]
    }
    if (minLiq > 0) where.liquidityUsd = { gte: minLiq }
    if (minScore > 0) where.opportunityScore = { gte: minScore }

    switch (view) {
      case 'new': where.isNew = true; break
      case 'accumulation':
        where.accumulationScore = { gte: 40 }
        break
      case 'anomalies':
        where.anomalyScore = { gte: 45 }
        break
      case 'watchlist': {
        const items = await db.watchItem.findMany()
        where.id = { in: items.map(i => i.tokenId) }
        break
      }
      case 'radar':
        where.opportunityScore = { not: null }
        break
      case 'dex':
        where.volumeH24 = { gt: 1000 }
        break
    }
    if (riskFilter === 'exclude-critical') where.riskLevel = { not: 'critical' }
    else if (riskFilter === 'safe') where.OR = [{ riskLevel: { in: ['low', 'medium'] } }, { riskLevel: null }]

    const orderBy = view === 'new' && sort === 'opportunityScore'
      ? { firstSeenAt: 'desc' as const }
      : SORTABLE[sort] ?? SORTABLE.opportunityScore

    const [total, tokens] = await Promise.all([
      db.token.count({ where }),
      db.token.findMany({
        where,
        orderBy,
        take: pageSize,
        skip: page * pageSize,
      }),
    ])

    const now = Date.now()
    return NextResponse.json({
      total,
      page,
      pageSize,
      tokens: tokens.map(t => ({
        id: t.id, symbol: t.symbol, name: t.name, chainId: t.chainId, logoUrl: t.logoUrl,
        priceUsd: t.priceUsd, priceChangeM5: t.priceChangeM5, priceChangeH1: t.priceChangeH1,
        priceChangeH6: t.priceChangeH6, priceChangeH24: t.priceChangeH24,
        volumeM5: t.volumeM5, volumeH1: t.volumeH1, volumeH24: t.volumeH24,
        liquidityUsd: t.liquidityUsd, marketCapUsd: t.marketCapUsd,
        txnsBuysH1: t.txnsBuysH1, txnsSellsH1: t.txnsSellsH1,
        txnsBuysH24: t.txnsBuysH24, txnsSellsH24: t.txnsSellsH24,
        anomalyScore: t.anomalyScore, accumulationScore: t.accumulationScore,
        liquidityScore: t.liquidityScore, structureScore: t.structureScore,
        whaleScore: t.whaleScore, riskScore: t.riskScore, riskLevel: t.riskLevel,
        opportunityScore: t.opportunityScore, confidence: t.confidence, dataCoverage: t.dataCoverage,
        primaryPairDex: t.primaryPairDex, primaryPairUrl: t.primaryPairUrl,
        pairCreatedAt: t.pairCreatedAt, firstSeenAt: t.firstSeenAt, lastUpdated: t.lastUpdated,
        isNew: t.isNew,
        dataStatus: t.lastUpdated && now - t.lastUpdated.getTime() > 120 * 60_000 ? 'STALE_DATA' : 'LIVE',
      })),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
