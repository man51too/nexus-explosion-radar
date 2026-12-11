import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'

export const dynamic = 'force-dynamic'

// NEXUS 3.1 — TOP ASSETS LEADERBOARD (user directive: top-2000 cryptos active)
// Server-side paginated, sortable, searchable table over the actively monitored
// universe, keyed by CoinGecko market-cap rank. Coverage summary is MEASURED
// from live data (never estimated) and includes honest gap counts.

const SORTS: Record<string, Record<string, 'asc' | 'desc'>> = {
  rank: { cgRank: 'asc' },
  price: { priceUsd: 'desc' },
  change1h: { priceChangeH1: 'desc' },
  change24h: { priceChangeH24: 'desc' },
  change7d: { priceChangeD7: 'desc' },
  volume: { volumeH24: 'desc' },
  mcap: { marketCapUsd: 'desc' },
  score: { opportunityScore: 'desc' },
  ath: { athChangePct: 'desc' },
  fresh: { lastUpdated: 'desc' },
}

const BANDS: { id: string; min: number; max: number }[] = [
  { id: '1-100', min: 1, max: 100 },
  { id: '101-500', min: 101, max: 500 },
  { id: '501-1000', min: 501, max: 1000 },
  { id: '1001-2000', min: 1001, max: 2000 },
  { id: '2001-4000', min: 2001, max: 4000 },
]

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const format = sp.get('format') || 'json'
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(250, Math.max(10, parseInt(sp.get('pageSize') || '50')))
    const sort = sp.get('sort') || 'rank'
    const dir = sp.get('dir') === 'desc' ? 'desc' : sp.get('dir') === 'asc' ? 'asc' : null
    const q = (sp.get('q') || '').trim()
    const band = sp.get('band') || ''
    const freshness = sp.get('freshness') || '' // LIVE | FRESH_2H | FRESH_24H
    const minScore = parseFloat(sp.get('minScore') || '0')

    const bandDef = BANDS.find(b => b.id === band)

    const where: Prisma.TokenWhereInput = {
      isActive: true,
      priceUsd: { not: null },
      cgRank: { not: null },
      ...(bandDef ? { cgRank: { gte: bandDef.min, lte: bandDef.max } } : {}),
      ...(q ? { OR: [{ symbol: { contains: q.toUpperCase() } }, { name: { contains: q } }, { coingeckoId: { contains: q.toLowerCase() } }] } : {}),
      ...(minScore > 0 ? { opportunityScore: { gte: minScore } } : {}),
    }
    if (freshness === 'LIVE') where.lastUpdated = { gte: new Date(Date.now() - 10 * 60_000) }
    else if (freshness === 'FRESH_2H') where.lastUpdated = { gte: new Date(Date.now() - 2 * 3.6e6) }
    else if (freshness === 'FRESH_24H') where.lastUpdated = { gte: new Date(Date.now() - 24 * 3.6e6) }

    const baseSort = SORTS[sort] ?? SORTS.rank
    const orderBy = Object.fromEntries(
      Object.entries(baseSort).map(([col, defDir]) => [col, dir ?? defDir])
    ) as Prisma.TokenOrderByWithRelationInput

    const select = {
      id: true, symbol: true, name: true, logoUrl: true, chainId: true, assetType: true,
      cgRank: true, coingeckoId: true, priceUsd: true, priceChangeH1: true, priceChangeH24: true,
      priceChangeD7: true, volumeH24: true, marketCapUsd: true, fdvUsd: true, athUsd: true,
      athChangePct: true, circulatingSupply: true, totalSupply: true, liquidityUsd: true,
      opportunityScore: true, confidence: true, riskLevel: true, riskScore: true,
      supportLevel: true, scanProfile: true, freshnessState: true, sourcesAgree: true,
      dataConfidence: true, lastUpdated: true, primaryPairUrl: true, primaryPairDex: true,
    }

    const isCsv = format === 'csv'
    const [total, tokens] = await Promise.all([
      db.token.count({ where }),
      db.token.findMany({
        where,
        orderBy: [orderBy, { cgRank: 'asc' }],
        take: isCsv ? 4000 : pageSize,
        skip: isCsv ? 0 : page * pageSize,
        select,
      }),
    ])

    // ---- measured coverage summary (top-2000 directive) ----
    const coverageSetting = await db.setting.findUnique({ where: { key: 'topn_coverage' } })
    const measured = coverageSetting ? JSON.parse(coverageSetting.value) : null
    const bandStats = await Promise.all(BANDS.map(async b => {
      const rows = await db.$queryRaw<{ tracked: bigint; fresh: bigint; scored: bigint; active: bigint }[]>`
        SELECT
          COUNT(DISTINCT coingeckoId) tracked,
          COUNT(DISTINCT CASE WHEN priceUsd IS NOT NULL AND lastUpdated > (strftime('%s','now','-2 hours') * 1000) THEN coingeckoId END) fresh,
          COUNT(DISTINCT CASE WHEN opportunityScore IS NOT NULL THEN coingeckoId END) scored,
          COUNT(DISTINCT CASE WHEN isActive = 1 THEN coingeckoId END) active
        FROM Token WHERE cgRank >= ${b.min} AND cgRank <= ${b.max} AND coingeckoId IS NOT NULL`
      const r = rows[0]
      return {
        band: b.id,
        expected: b.max - b.min + 1,
        tracked: Number(r?.tracked ?? 0),
        fresh2h: Number(r?.fresh ?? 0),
        scored: Number(r?.scored ?? 0),
        active: Number(r?.active ?? 0),
      }
    }))
    const withScores = await db.token.count({ where: { isActive: true, opportunityScore: { not: null } } })
    const deepAnalysis = await db.token.count({ where: { scanProfile: 'DEEP_ANALYSIS', isActive: true } })
    const activeMonitoring = await db.token.count({ where: { scanProfile: 'ACTIVE_MONITORING', isActive: true } })

    if (isCsv) {
      const header = 'rank,symbol,name,priceUsd,change1hPct,change24hPct,change7dPct,volume24hUsd,marketCapUsd,fdvUsd,athUsd,athChangePct,circulatingSupply,totalSupply,liquidityUsd,opportunityScore,riskLevel,supportLevel,freshnessState,lastUpdatedUtc,chain,assetId'
      const lines = tokens.map(t => [
        t.cgRank ?? '', t.symbol, `"${(t.name || '').replace(/"/g, '""')}"`,
        t.priceUsd ?? '', t.priceChangeH1 ?? '', t.priceChangeH24 ?? '', t.priceChangeD7 ?? '',
        t.volumeH24 ?? '', t.marketCapUsd ?? '', t.fdvUsd ?? '', t.athUsd ?? '', t.athChangePct ?? '',
        t.circulatingSupply ?? '', t.totalSupply ?? '', t.liquidityUsd ?? '',
        t.opportunityScore ?? '', t.riskLevel ?? '', t.supportLevel, t.freshnessState ?? '',
        t.lastUpdated.toISOString(), t.chainId, t.id,
      ].join(','))
      return new NextResponse([header, ...lines].join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="nexus-top-assets-${Date.now()}.csv"`,
        },
      })
    }

    return NextResponse.json({
      total, page, pageSize,
      coverage: {
        measured, // last scanner measurement (topn_coverage setting)
        bands: bandStats,
        withScores,
        deepAnalysis,
        activeMonitoring,
      },
      tokens,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
