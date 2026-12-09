import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { scannerStatus } from '@/lib/nexus/scanner'
import { NEXUS } from '@/lib/nexus/config'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const [totalTokens, activeTokens, newTokens, highRisk, earlySignals, confirmedSignals, whaleEvents, newsCount, snapshots, wallets, cexCount, liqCount, universeTotal, universeActive, marketsCount, exchangesCount, supportByLevel, tierByTier, discoveryEvents24h] = await Promise.all([
      db.token.count(),
      db.token.count({ where: { isActive: true } }),
      db.token.count({ where: { isNew: true, isActive: true } }),
      db.token.count({ where: { riskLevel: { in: ['critical', 'high'] }, isActive: true } }),
      db.signal.count({ where: { type: 'EARLY_WARNING', status: { in: ['ACTIVE', 'CONFIRMED'] } } }),
      db.signal.count({ where: { type: 'CONFIRMED_TRIGGER', status: 'CONFIRMED' } }),
      db.whaleActivity.count(),
      db.newsItem.count(),
      db.tokenSnapshot.count(),
      db.wallet.count(),
      db.cexTicker.count(),
      db.liquidationEvent.count(),
      db.token.count({ where: { availability: { not: 'ARCHIVED' } } }),
      db.token.count({ where: { isActive: true } }),
      db.market.count(),
      db.exchange.count(),
      db.token.groupBy({ by: ['supportLevel'], _count: { _all: true }, orderBy: { supportLevel: 'asc' } }),
      db.token.groupBy({ by: ['tier'], _count: { _all: true }, orderBy: { tier: 'asc' } }),
      db.discoveryEvent.count({ where: { detectedAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
    ])

    const chains = await db.token.groupBy({ by: ['chainId'], where: { isActive: true }, _count: { _all: true } })
    const globalSetting = await db.setting.findUnique({ where: { key: 'global_market' } })
    const global = globalSetting ? JSON.parse(globalSetting.value) : null

    const topOpportunities = await db.token.findMany({
      where: { isActive: true, opportunityScore: { not: null }, riskLevel: { not: 'critical' } },
      orderBy: { opportunityScore: 'desc' },
      take: 10,
      select: {
        id: true, symbol: true, name: true, chainId: true, priceUsd: true, priceChangeH24: true,
        opportunityScore: true, riskScore: true, confidence: true, liquidityUsd: true, volumeH24: true,
        logoUrl: true, riskLevel: true, accumulationScore: true, anomalyScore: true, lastUpdated: true,
      },
    })

    const recentSignals = await db.signal.findMany({
      orderBy: { activatedAt: 'desc' },
      take: 8,
      where: { status: { in: ['ACTIVE', 'CONFIRMED'] } },
    })
    const signalTokenIds = [...new Set(recentSignals.map(s => s.tokenId))]
    const signalTokens = await db.token.findMany({ where: { id: { in: signalTokenIds } }, select: { id: true, symbol: true, name: true, logoUrl: true, chainId: true } })
    const tokenMap = new Map(signalTokens.map(t => [t.id, t]))

    const recentWhales = await db.whaleActivity.findMany({ orderBy: { createdAt: 'desc' }, take: 8 })
    const whaleTokenSymbols = await db.token.findMany({
      where: { id: { in: recentWhales.map(w => w.tokenId).filter((x): x is string => !!x) } },
      select: { id: true, symbol: true },
    })
    const symbolMap = new Map(whaleTokenSymbols.map(t => [t.id, t.symbol]))

    const scanner = scannerStatus()
    const lastRuns = await db.scannerRun.findMany({ orderBy: { startedAt: 'desc' }, take: 12 })

    // NEXUS 3.1: top-N coverage KPIs (user directive: top-2000 cryptos active)
    const topnSetting = await db.setting.findUnique({ where: { key: 'topn_coverage' } })
    const topNCoverage = topnSetting ? JSON.parse(topnSetting.value) : null
    const [withScores, deepAnalyzed, scoredTopN] = await Promise.all([
      db.token.count({ where: { isActive: true, opportunityScore: { not: null } } }),
      db.token.count({ where: { scanProfile: 'DEEP_ANALYSIS', isActive: true } }),
      // distinct COINS (not chain-representations) with rank<=2000, active, priced —
      // this is the honest "X of the top-2000 cryptos are active" number
      db.$queryRaw<{ c: bigint }[]>`SELECT COUNT(DISTINCT coingeckoId) c FROM Token WHERE cgRank <= 2000 AND coingeckoId IS NOT NULL AND isActive = 1 AND priceUsd IS NOT NULL`,
    ])

    return NextResponse.json({
      version: NEXUS.version,
      stats: {
        totalTokens, activeTokens, newTokens, highRisk, earlySignals, confirmedSignals,
        whaleEvents, newsCount, snapshots, wallets, cexCount, liqCount,
        chains: chains.map(c => ({ chain: c.chainId, count: c._count._all })).sort((a, b) => b.count - a.count),
      },
      universe: {
        total: universeTotal,
        active: universeActive,
        markets: marketsCount,
        exchanges: exchangesCount,
        discoveryEvents24h,
        bySupportLevel: supportByLevel.map(g => ({ level: g.supportLevel, count: g._count._all })),
        byTier: tierByTier.map(g => ({ tier: g.tier ?? '—', count: g._count._all })),
        // NEXUS 3.1 KPIs
        withScores,
        deepAnalyzed,
      },
      topN: {
        target: 2000,
        activeRanked: Number((scoredTopN as { c: bigint }[])[0]?.c ?? 0), // distinct top-2000 COINS active + priced
        coverage: topNCoverage,   // last measured scanner coverage block
      },
      global,
      topOpportunities,
      recentSignals: recentSignals.map(s => ({
        id: s.id, tokenId: s.tokenId, type: s.type, status: s.status, opportunityScore: s.opportunityScore,
        confidence: s.confidence, riskLevel: s.riskLevel, priceAtSignal: s.priceAtSignal, activatedAt: s.activatedAt,
        triggerReason: s.triggerReason, familiesCount: s.familiesCount,
        token: tokenMap.get(s.tokenId) ?? null,
      })),
      recentWhales: recentWhales.map(w => ({ ...w, symbol: w.tokenId ? symbolMap.get(w.tokenId) ?? '—' : '—' })),
      scanner,
      lastRuns,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
