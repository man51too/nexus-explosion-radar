import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// HISTORICAL COVERAGE MATRIX (SECTION 15) — what real data actually exists,
// per asset and aggregated. Never implies complete coverage where gaps exist.

interface CoverageRow {
  tokenId: string
  symbol: string
  name: string
  chainId: string
  supportLevel: number
  snapshots: number
  firstSnapshotAt: Date | null
  lastSnapshotAt: Date | null
  ohlcvTimeframes: string[]
  structure: number
  security: number
  signals: number
  whaleEvents: number
  forecasts: number
  coveragePct: number
  knownGaps: string[]
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const detailId = sp.get('tokenId')

    if (detailId) {
      // per-asset detail: intervals, gaps, sources
      const token = await db.token.findUnique({ where: { id: detailId } })
      if (!token) return NextResponse.json({ error: 'token not found' }, { status: 404 })
      const [snaps, ohlcv, structure, security, signals, forecasts, whale] = await Promise.all([
        db.tokenSnapshot.findMany({ where: { tokenId: detailId }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
        db.ohlcvCache.findMany({ where: { chainId: token.chainId, pairAddress: token.primaryPairAddr ?? '' } }),
        db.structureAnalysis.count({ where: { tokenId: detailId } }),
        db.securityAssessment.count({ where: { tokenId: detailId } }),
        db.signal.count({ where: { tokenId: detailId } }),
        db.forecast.count({ where: { tokenId: detailId } }),
        db.whaleActivity.count({ where: { tokenId: detailId } }),
      ])
      // gap detection in snapshot series (expected: at least one snapshot per 15 min)
      const gaps: { from: string; to: string; hours: number }[] = []
      for (let i = 1; i < snaps.length; i++) {
        const gapH = (snaps[i].createdAt.getTime() - snaps[i - 1].createdAt.getTime()) / 3.6e6
        if (gapH > 1) gaps.push({ from: snaps[i - 1].createdAt.toISOString(), to: snaps[i].createdAt.toISOString(), hours: Math.round(gapH * 10) / 10 })
      }
      const candleInfo = ohlcv.map(o => {
        let first: number | null = null, last: number | null = null, count = 0
        try {
          const candles = JSON.parse(o.candles) as { ts: number }[]
          count = candles.length
          first = candles[0]?.ts ?? null
          last = candles[candles.length - 1]?.ts ?? null
        } catch { /* corrupt cache entry counted as 0 */ }
        return { timeframe: o.timeframe, candles: count, firstTs: first, lastTs: last, fetchedAt: o.fetchedAt }
      })
      return NextResponse.json({
        token: { id: token.id, symbol: token.symbol, name: token.name, chainId: token.chainId, supportLevel: token.supportLevel, firstSeenAt: token.firstSeenAt, firstMarketAt: token.firstMarketAt },
        snapshots: { count: snaps.length, firstAt: snaps[0]?.createdAt ?? null, lastAt: snaps[snaps.length - 1]?.createdAt ?? null, gaps: gaps.slice(0, 30), gapCount: gaps.length },
        ohlcv: candleInfo,
        structure, security, signals, forecasts, whaleEvents: whale,
      })
    }

    // aggregate matrix
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(100, Math.max(10, parseInt(sp.get('pageSize') || '50')))
    const minSupport = parseInt(sp.get('minSupport') || '2')
    const q = sp.get('q') || ''

    const where = {
      supportLevel: { gte: minSupport },
      availability: { not: 'ARCHIVED' } as const,
      ...(q ? { OR: [{ symbol: { contains: q.toUpperCase() } }, { name: { contains: q } }] } : {}),
    }
    const [total, tokens] = await Promise.all([
      db.token.count({ where }),
      db.token.findMany({
        where,
        orderBy: [{ supportLevel: 'desc' }, { volumeH24: 'desc' }],
        take: pageSize,
        skip: page * pageSize,
        select: { id: true, symbol: true, name: true, chainId: true, supportLevel: true, primaryPairAddr: true, firstSeenAt: true },
      }),
    ])
    const ids = tokens.map(t => t.id)
    const snapGroups = await db.tokenSnapshot.groupBy({
      by: ['tokenId'], where: { tokenId: { in: ids } },
      _count: { _all: true }, _min: { createdAt: true }, _max: { createdAt: true },
    }).catch(() => [] as { tokenId: string; _count: { _all: number }; _min: { createdAt: Date | null }; _max: { createdAt: Date | null } }[])
    const ohlcvGroups = await db.ohlcvCache.findMany({
      where: { chainId: { in: [...new Set(tokens.map(t => t.chainId))] } },
      select: { chainId: true, pairAddress: true },
    }).catch(() => [] as { chainId: string; pairAddress: string }[])
    const structureGroups = await db.structureAnalysis.groupBy({ by: ['tokenId'], where: { tokenId: { in: ids } }, _count: { _all: true } }).catch(() => [] as { tokenId: string; _count: { _all: number } }[])
    const securityGroups = await db.securityAssessment.groupBy({ by: ['tokenId'], where: { tokenId: { in: ids } }, _count: { _all: true } }).catch(() => [] as { tokenId: string; _count: { _all: number } }[])
    const signalGroups = await db.signal.groupBy({ by: ['tokenId'], where: { tokenId: { in: ids } }, _count: { _all: true } }).catch(() => [] as { tokenId: string; _count: { _all: number } }[])
    const forecastGroups = await db.forecast.groupBy({ by: ['tokenId'], where: { tokenId: { in: ids } }, _count: { _all: true } }).catch(() => [] as { tokenId: string; _count: { _all: number } }[])

    const snapMap = new Map(snapGroups.map(g => [g.tokenId, g] as [string, typeof snapGroups[number]]))
    const ohlcvSet = new Set(ohlcvGroups.map(g => `${g.chainId}:${g.pairAddress}`))
    const structureMap = new Map(structureGroups.map(g => [g.tokenId, g._count._all] as [string, number]))
    const securityMap = new Map(securityGroups.map(g => [g.tokenId, g._count._all] as [string, number]))
    const signalMap = new Map(signalGroups.map(g => [g.tokenId, g._count._all] as [string, number]))
    const forecastMap = new Map(forecastGroups.map(g => [g.tokenId, g._count._all] as [string, number]))

    const rows: CoverageRow[] = tokens.map(t => {
      const snap = snapMap.get(t.id)
      const hasOhlcv = t.primaryPairAddr ? ohlcvSet.has(`${t.chainId}:${t.primaryPairAddr}`) : false
      const snaps = snap?._count._all ?? 0
      const gaps: string[] = []
      if (!hasOhlcv && snaps < 6) gaps.push('NO_OHLCV_HISTORY')
      if (snaps < 6) gaps.push('SHALLOW_SNAPSHOTS')
      if (!securityMap.get(t.id)) gaps.push('NO_SECURITY_ANALYSIS')
      if (!structureMap.get(t.id)) gaps.push('NO_STRUCTURE_ANALYSIS')
      const coveragePct = Math.round(
        (Math.min(1, snaps / 24) * 0.4 + (hasOhlcv ? 0.3 : 0) + (securityMap.get(t.id) ? 0.15 : 0) + (structureMap.get(t.id) ? 0.15 : 0)) * 100
      )
      return {
        tokenId: t.id, symbol: t.symbol, name: t.name, chainId: t.chainId, supportLevel: t.supportLevel,
        snapshots: snaps,
        firstSnapshotAt: snap?._min.createdAt ?? null,
        lastSnapshotAt: snap?._max.createdAt ?? null,
        ohlcvTimeframes: hasOhlcv ? ['1h'] : [],
        structure: structureMap.get(t.id) ?? 0,
        security: securityMap.get(t.id) ?? 0,
        signals: signalMap.get(t.id) ?? 0,
        whaleEvents: 0,
        forecasts: forecastMap.get(t.id) ?? 0,
        coveragePct,
        knownGaps: gaps,
      }
    })

    // summary by support level
    const bySupport = await db.token.groupBy({ by: ['supportLevel'], _count: { _all: true }, orderBy: { supportLevel: 'asc' } })
    const byProfile = await db.token.groupBy({ by: ['scanProfile'], _count: { _all: true } })
    const totalTracked = await db.token.count({ where: { availability: { not: 'ARCHIVED' } } })

    // NEXUS 3.1: top-N rank-band coverage (user directive: top-2000 active).
    // MEASURED from live rows — tracked vs fresh(2h) vs scored per band.
    const topnSetting = await db.setting.findUnique({ where: { key: 'topn_coverage' } })
    const measured = topnSetting ? JSON.parse(topnSetting.value) : null
    const bands = await Promise.all([
      { band: '1-100', min: 1, max: 100 },
      { band: '101-500', min: 101, max: 500 },
      { band: '501-1000', min: 501, max: 1000 },
      { band: '1001-2000', min: 1001, max: 2000 },
    ].map(async b => {
      const rows = await db.$queryRaw<{ tracked: bigint; fresh: bigint; scored: bigint; active: bigint; deep: bigint }[]>`
        SELECT
          COUNT(DISTINCT coingeckoId) tracked,
          COUNT(DISTINCT CASE WHEN priceUsd IS NOT NULL AND lastUpdated > (strftime('%s','now','-2 hours') * 1000) THEN coingeckoId END) fresh,
          COUNT(DISTINCT CASE WHEN opportunityScore IS NOT NULL THEN coingeckoId END) scored,
          COUNT(DISTINCT CASE WHEN isActive = 1 THEN coingeckoId END) active,
          COUNT(DISTINCT CASE WHEN scanProfile = 'DEEP_ANALYSIS' THEN coingeckoId END) deep
        FROM Token WHERE cgRank >= ${b.min} AND cgRank <= ${b.max} AND coingeckoId IS NOT NULL`
      const r = rows[0]
      return {
        band: b.band, expected: b.max - b.min + 1,
        tracked: Number(r?.tracked ?? 0), fresh2h: Number(r?.fresh ?? 0),
        scored: Number(r?.scored ?? 0), active: Number(r?.active ?? 0), deep: Number(r?.deep ?? 0),
      }
    }))
    return NextResponse.json({
      total, page, pageSize, totalTracked,
      bySupportLevel: bySupport.map(g => ({ level: g.supportLevel, count: g._count._all })),
      byScanProfile: byProfile.map(g => ({ profile: g.scanProfile ?? 'UNASSIGNED', count: g._count._all })),
      topCoverage: { measured, bands },
      rows,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
