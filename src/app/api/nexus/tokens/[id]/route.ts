import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { whaleFlowForToken } from '@/lib/nexus/engines/whale'
import { simulateTradeImpact } from '@/lib/nexus/engines/liquidity'
import { autopsySignal } from '@/lib/nexus/engines/signals'
import { NEXUS } from '@/lib/nexus/config'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const token = await db.token.findUnique({ where: { id } })
    if (!token) return NextResponse.json({ error: 'TOKEN_NOT_FOUND' }, { status: 404 })

    const decoded = decodeURIComponent(id)
    const [snapshots, security, structure, signals, whales, news, watch, predictions] = await Promise.all([
      db.tokenSnapshot.findMany({ where: { tokenId: id }, orderBy: { createdAt: 'asc' }, take: 240 }),
      db.securityAssessment.findFirst({ where: { tokenId: id }, orderBy: { createdAt: 'desc' } }),
      db.structureAnalysis.findFirst({ where: { tokenId: id }, orderBy: { createdAt: 'desc' } }),
      db.signal.findMany({ where: { tokenId: id }, orderBy: { activatedAt: 'desc' }, take: 20 }),
      db.whaleActivity.findMany({ where: { tokenId: id }, orderBy: { createdAt: 'desc' }, take: 40 }),
      db.newsItem.findMany({ where: { publishedAt: { gte: new Date(Date.now() - 72 * 3.6e6) } }, orderBy: { publishedAt: 'desc' }, take: 120 }),
      db.watchItem.findUnique({ where: { tokenId: id } }),
      db.mlPrediction.findMany({ where: { tokenId: id }, orderBy: { createdAt: 'desc' }, take: 6 }),
    ])

    const whaleFlow = await whaleFlowForToken(id, 24)
    const impact = simulateTradeImpact(token.liquidityUsd ?? 0, token.priceUsd ?? 0, NEXUS.paper.dexFeeBps)

    const matchedNews = news.filter(n => {
      try { return (JSON.parse(n.matchedTokenIds || '[]') as string[]).includes(id) } catch { return false }
    })

    const breakdown = token.scoreBreakdown ? JSON.parse(token.scoreBreakdown) : []

    const ageMin = token.lastUpdated ? (Date.now() - token.lastUpdated.getTime()) / 60_000 : null

    return NextResponse.json({
      token: {
        ...token,
        dataStatus: ageMin === null ? 'DATA_UNAVAILABLE' : ageMin > NEXUS.veryStaleAfterMin ? 'STALE_DATA' : ageMin > NEXUS.staleAfterMin ? 'STALE_DATA' : 'LIVE',
        ageMin,
        pairAgeHours: token.pairCreatedAt ? (Date.now() - token.pairCreatedAt.getTime()) / 3.6e6 : null,
      },
      snapshots: snapshots.map(s => ({ ts: s.createdAt, priceUsd: s.priceUsd, volumeH1: s.volumeH1, liquidityUsd: s.liquidityUsd, txnsBuysH1: s.txnsBuysH1, txnsSellsH1: s.txnsSellsH1 })),
      scoreBreakdown: breakdown,
      security: security ? { ...security, flags: JSON.parse(security.flags || '[]') } : null,
      structure: structure ? { ...structure, details: structure.details ? JSON.parse(structure.details) : null } : null,
      signals: signals.map(s => ({ ...s, evidence: JSON.parse(s.evidence || '[]'), contradictions: JSON.parse(s.contradictions || '[]'), families: JSON.parse(s.families || '[]'), autopsy: autopsySignal(s) })),
      whaleActivity: whales,
      whaleFlow24h: whaleFlow,
      news: matchedNews.slice(0, 12),
      watched: !!watch,
      mlPredictions: predictions,
      impactSimulator: impact,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
