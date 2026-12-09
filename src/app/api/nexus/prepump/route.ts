import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// PRE-PUMP RADAR (SECTION 7): active patterns, pre-pump leaderboard, buyer growth radar
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const pattern = sp.get('pattern')
    const since = new Date(Date.now() - 12 * 3.6e6)

    const where = { detectedAt: { gte: since }, ...(pattern ? { pattern } : {}) }
    const patterns = await db.prePumpPattern.findMany({
      where,
      orderBy: { score: 'desc' },
      take: 300,
    })

    // group by token → strongest pattern set per token
    const byToken = new Map<string, typeof patterns>()
    for (const p of patterns) {
      if (!byToken.has(p.tokenId)) byToken.set(p.tokenId, [])
      byToken.get(p.tokenId)!.push(p)
    }
    const tokenIds = [...byToken.keys()]
    const tokens = tokenIds.length ? await db.token.findMany({
      where: { id: { in: tokenIds } },
      select: {
        id: true, symbol: true, name: true, chainId: true, logoUrl: true, priceUsd: true,
        priceChangeH1: true, priceChangeH24: true, volumeH24: true, liquidityUsd: true,
        prePumpScore: true, buyerGrowthScore: true, opportunityScore: true, riskLevel: true,
        primaryPairUrl: true,
      },
    }) : []
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    const leaderboard = [...byToken.entries()]
      .map(([tokenId, pats]) => {
        const t = tokenMap.get(tokenId)
        const best = Math.max(...pats.map(p => p.score))
        return {
          token: t ? {
            id: t.id, symbol: t.symbol, name: t.name, chainId: t.chainId, logoUrl: t.logoUrl,
            priceUsd: t.priceUsd, priceChangeH1: t.priceChangeH1, priceChangeH24: t.priceChangeH24,
            volumeH24: t.volumeH24, liquidityUsd: t.liquidityUsd, riskLevel: t.riskLevel,
            primaryPairUrl: t.primaryPairUrl,
          } : null,
          prePumpScore: t?.prePumpScore ?? best,
          patternsCount: pats.length,
          bestPatternScore: best,
          patterns: pats.map(p => ({
            id: p.id, pattern: p.pattern, score: p.score, confidence: p.confidence,
            evidence: JSON.parse(p.evidence || '[]'),
            invalidation: JSON.parse(p.invalidation || '[]'),
            detectedAt: p.detectedAt,
          })),
        }
      })
      .filter(x => x.token)
      .sort((a, b) => b.prePumpScore - a.prePumpScore)
      .slice(0, 60)

    // BUYER GROWTH RADAR (SECTION 7B) — top tokens by buyer participation score
    const buyers = await db.token.findMany({
      where: { isActive: true, buyerGrowthScore: { not: null } },
      orderBy: { buyerGrowthScore: 'desc' },
      take: 40,
      select: {
        id: true, symbol: true, name: true, chainId: true, logoUrl: true, priceUsd: true,
        priceChangeH1: true, txnsBuysH1: true, txnsSellsH1: true, txnsBuysH24: true,
        txnsSellsH24: true, buyerGrowthScore: true, volumeH24: true, liquidityUsd: true,
        manipulationScore: true, riskLevel: true,
      },
    })

    // LIQUIDITY MAGNET MAP (SECTION 8B) — tokens ranked by magnet score with liquidity context
    const magnets = await db.token.findMany({
      where: { isActive: true, liquidityMagnetScore: { not: null } },
      orderBy: { liquidityMagnetScore: 'desc' },
      take: 40,
      select: {
        id: true, symbol: true, name: true, chainId: true, logoUrl: true, priceUsd: true,
        priceChangeH24: true, liquidityUsd: true, volumeH24: true, liquidityMagnetScore: true,
        liquidityScore: true, tradeabilityScore: true, riskLevel: true, primaryPairUrl: true,
      },
    })

    // pattern frequency stats (24h)
    const dayAgo = new Date(Date.now() - 24 * 3.6e6)
    const allDay = await db.prePumpPattern.findMany({ where: { detectedAt: { gte: dayAgo } }, select: { pattern: true, score: true } })
    const freq: Record<string, { count: number; avgScore: number }> = {}
    for (const p of allDay) {
      if (!freq[p.pattern]) freq[p.pattern] = { count: 0, avgScore: 0 }
      freq[p.pattern].count++
      freq[p.pattern].avgScore += p.score
    }
    for (const k of Object.keys(freq)) freq[k].avgScore = Math.round(freq[k].avgScore / freq[k].count)

    return NextResponse.json({
      leaderboard,
      buyerGrowth: buyers,
      magnets,
      patternStats: freq,
      totals: { activePatterns: patterns.length, tokensWithPatterns: byToken.size },
      sourceNote: 'Pre-pump patterns from self-collected snapshot history + on-chain whale observations. Each detection lists evidence and invalidation conditions. Not price predictions.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
