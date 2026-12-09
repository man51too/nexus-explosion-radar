import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// RESEARCH WORKSPACE (SECTION 14) — side-by-side comparison + notes + export.
// Compare assets / chains / exchanges across every measured dimension.

async function assetProfile(tokenId: string) {
  const token = await db.token.findUnique({ where: { id: tokenId } })
  if (!token) return null
  const [snapCount, firstSnap, lastSnap, security, structure, consensus, signals, forecasts, whaleAgg, linksFrom, linksTo] = await Promise.all([
    db.tokenSnapshot.count({ where: { tokenId } }),
    db.tokenSnapshot.findFirst({ where: { tokenId }, orderBy: { createdAt: 'asc' } }),
    db.tokenSnapshot.findFirst({ where: { tokenId }, orderBy: { createdAt: 'desc' } }),
    db.securityAssessment.findFirst({ where: { tokenId }, orderBy: { createdAt: 'desc' } }),
    db.structureAnalysis.findFirst({ where: { tokenId }, orderBy: { createdAt: 'desc' } }),
    db.smartMoneyConsensus.findFirst({ where: { tokenId }, orderBy: { detectedAt: 'desc' } }),
    db.signal.findMany({ where: { tokenId }, orderBy: { activatedAt: 'desc' }, take: 10 }),
    db.forecast.findMany({ where: { tokenId }, orderBy: { createdAt: 'desc' }, take: 6 }),
    db.whaleActivity.aggregate({ where: { tokenId }, _count: { _all: true }, _sum: { amountUsd: true } }),
    db.assetLink.findMany({ where: { fromTokenId: tokenId }, take: 10 }),
    db.assetLink.findMany({ where: { toTokenId: tokenId }, take: 10 }),
  ])
  const markets = await db.market.findMany({ where: { baseTokenId: tokenId }, orderBy: { volume24hUsd: 'desc' }, take: 10 })
  const wins = signals.filter(s => (s.maxFavorablePct ?? 0) >= 10).length
  return {
    token: {
      id: token.id, symbol: token.symbol, name: token.name, chainId: token.chainId, logoUrl: token.logoUrl,
      assetType: token.assetType, tier: token.tier, supportLevel: token.supportLevel, freshnessState: token.freshnessState,
      verificationStatus: token.verificationStatus, dataConfidence: token.dataConfidence,
      priceUsd: token.priceUsd, priceChangeH1: token.priceChangeH1, priceChangeH6: token.priceChangeH6, priceChangeH24: token.priceChangeH24,
      volumeH24: token.volumeH24, liquidityUsd: token.liquidityUsd, marketCapUsd: token.marketCapUsd, fdvUsd: token.fdvUsd, cgRank: token.cgRank,
      txnsBuysH24: token.txnsBuysH24, txnsSellsH24: token.txnsSellsH24,
      anomalyScore: token.anomalyScore, accumulationScore: token.accumulationScore, prePumpScore: token.prePumpScore,
      smartMoneyScore: token.smartMoneyScore, whalePressureScore: token.whalePressureScore,
      buyerGrowthScore: token.buyerGrowthScore, squeezeScore: token.squeezeScore,
      breakoutProbScore: token.breakoutProbScore, liquidityMagnetScore: token.liquidityMagnetScore,
      tradeabilityScore: token.tradeabilityScore, manipulationScore: token.manipulationScore,
      riskScore: token.riskScore, riskLevel: token.riskLevel, opportunityScore: token.opportunityScore,
      confidence: token.confidence, dataCoverage: token.dataCoverage,
      wrappedFromId: token.wrappedFromId, firstSeenAt: token.firstSeenAt, pairCreatedAt: token.pairCreatedAt,
    },
    history: { snapshots: snapCount, firstDataAt: firstSnap?.createdAt ?? null, lastDataAt: lastSnap?.createdAt ?? null },
    security: security ? { riskScore: security.riskScore, riskLevel: security.riskLevel, flags: JSON.parse(security.flags || '[]'), source: security.source, assessedAt: security.createdAt } : null,
    structure: structure ? { trend: structure.trend, rsi: structure.rsi, compressed: structure.compressed, breakoutScore: structure.breakoutScore, timeframe: structure.timeframe } : null,
    smartMoney: consensus ? { score: consensus.score, wallets: consensus.wallets, totalBuyUsd: consensus.totalBuyUsd, detectedAt: consensus.detectedAt } : null,
    whale: { events: whaleAgg._count._all, totalUsd: whaleAgg._sum.amountUsd ?? 0 },
    signals: { total: signals.length, wins, hitRate: signals.length ? wins / signals.length : null, recent: signals.slice(0, 5).map(s => ({ type: s.type, status: s.status, stage: s.stage, maxFavorablePct: s.maxFavorablePct, outcome: s.outcome ? JSON.parse(s.outcome) : null, activatedAt: s.activatedAt })) },
    forecasts: forecasts.map(f => ({ horizonH: f.horizonH, direction: f.direction, thresholdPct: f.thresholdPct, probability: f.probability, status: f.status, method: f.method })),
    markets: markets.map(m => ({ exchangeId: m.exchangeId, marketType: m.marketType, pairSymbol: m.pairSymbol, priceUsd: m.priceUsd, volume24hUsd: m.volume24hUsd, liquidityUsd: m.liquidityUsd, sourceConfidence: m.sourceConfidence })),
    links: { from: linksFrom, to: linksTo },
  }
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const tab = sp.get('tab') || 'notes'
    if (tab === 'notes') {
      const notes = await db.researchNote.findMany({ orderBy: { updatedAt: 'desc' }, take: 100 })
      return NextResponse.json({ notes })
    }
    if (tab === 'search') {
      const q = sp.get('q') || ''
      if (!q) return NextResponse.json({ tokens: [] })
      const tokens = await db.token.findMany({
        where: {
          availability: { not: 'ARCHIVED' },
          OR: [
            { symbol: { contains: q.toUpperCase() } },
            { name: { contains: q } },
            { address: { contains: q } },
          ],
        },
        orderBy: [{ volumeH24: 'desc' }, { marketCapUsd: 'desc' }],
        take: 15,
        select: { id: true, symbol: true, name: true, chainId: true, logoUrl: true, tier: true, marketCapUsd: true },
      })
      return NextResponse.json({ tokens })
    }
    if (tab === 'chainsCompare') {
      const chains = await db.chain.findMany({ where: { isTracked: true } })
      const byChain = await db.token.groupBy({ by: ['chainId'], _count: { _all: true } })
      const activeByChain = await db.token.groupBy({ by: ['chainId'], where: { availability: 'ACTIVE' }, _count: { _all: true } })
      const volByChain = await db.token.groupBy({ by: ['chainId'], _sum: { volumeH24: true }, where: { availability: 'ACTIVE' } })
      const liqByChain = await db.token.groupBy({ by: ['chainId'], _sum: { liquidityUsd: true }, where: { availability: 'ACTIVE' } })
      const countMap = new Map(byChain.map(g => [g.chainId, g._count._all]))
      const activeMap = new Map(activeByChain.map(g => [g.chainId, g._count._all]))
      const volMap = new Map(volByChain.map(g => [g.chainId, g._sum.volumeH24 ?? 0]))
      const liqMap = new Map(liqByChain.map(g => [g.chainId, g._sum.liquidityUsd ?? 0]))
      return NextResponse.json({
        chains: chains.map(c => ({
          id: c.id, name: c.name, ecosystem: c.ecosystem, tvlUsd: c.tvlUsd, healthScore: c.healthScore,
          rpcStatus: c.rpcStatus, dataFreshness: c.dataFreshness,
          tokenCount: countMap.get(c.id) ?? 0, activeCount: activeMap.get(c.id) ?? 0,
          volume24hUsd: volMap.get(c.id) ?? 0, liquidityUsd: liqMap.get(c.id) ?? 0,
        })),
      })
    }
    if (tab === 'exchangesCompare') {
      const exchanges = await db.exchange.findMany({ orderBy: { marketsCount: 'desc' } })
      const byExchange = await db.market.groupBy({ by: ['exchangeId'], _sum: { volume24hUsd: true }, _count: { _all: true }, orderBy: { _sum: { volume24hUsd: 'desc' } } })
      const volMap = new Map(byExchange.map(g => [g.exchangeId, g._sum.volume24hUsd ?? 0]))
      const cntMap = new Map(byExchange.map(g => [g.exchangeId, g._count._all]))
      return NextResponse.json({
        exchanges: exchanges.map(e => ({
          id: e.id, name: e.name, marketType: e.marketType, status: e.status,
          marketsCount: cntMap.get(e.id) ?? e.marketsCount, volume24hUsd: volMap.get(e.id) ?? e.volume24hUsd,
          lastSuccessAt: e.lastSuccessAt,
        })),
      })
    }
    return NextResponse.json({ error: 'unknown tab' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    if (body.action === 'compare') {
      const ids: string[] = Array.isArray(body.tokenIds) ? body.tokenIds.slice(0, 6) : []
      const profiles = await Promise.all(ids.map(id => assetProfile(id)))
      return NextResponse.json({ profiles: profiles.filter(Boolean) })
    }
    if (body.action === 'saveNote') {
      if (!body.title || !body.body) return NextResponse.json({ error: 'title and body required' }, { status: 400 })
      const note = await db.researchNote.create({
        data: { title: String(body.title).slice(0, 200), body: String(body.body).slice(0, 8000), tokenId: body.tokenId || null, tags: body.tags ? JSON.stringify(body.tags) : null },
      })
      return NextResponse.json({ note })
    }
    if (body.action === 'updateNote') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      const note = await db.researchNote.update({
        where: { id: body.id },
        data: {
          ...(body.title ? { title: String(body.title).slice(0, 200) } : {}),
          ...(body.body !== undefined ? { body: String(body.body).slice(0, 8000) } : {}),
        },
      })
      return NextResponse.json({ note })
    }
    if (body.action === 'deleteNote') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      await db.researchNote.delete({ where: { id: body.id } })
      return NextResponse.json({ ok: true })
    }
    if (body.action === 'export') {
      // CSV export of the current screener query (server-executed)
      const params = new URLSearchParams(body.query || '')
      const res = await fetch(new URL(`/api/nexus/screener?${params.toString()}&pageSize=100`, req.nextUrl.origin))
      const data = await res.json() as { tokens?: Record<string, unknown>[] }
      const rows = data.tokens ?? []
      const headers = ['symbol', 'name', 'chainId', 'priceUsd', 'priceChangeH24', 'volumeH24', 'liquidityUsd', 'marketCapUsd', 'opportunityScore', 'tier', 'supportLevel', 'freshnessState', 'riskLevel']
      const csv = [
        headers.join(','),
        ...rows.map(r => headers.map(h => String(r[h] ?? '').replace(/,/g, ' ')).join(',')),
      ].join('\n')
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="nexus-export-${Date.now()}.csv"`,
        },
      })
    }
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('noteId')
    if (!id) return NextResponse.json({ error: 'noteId required' }, { status: 400 })
    await db.researchNote.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
