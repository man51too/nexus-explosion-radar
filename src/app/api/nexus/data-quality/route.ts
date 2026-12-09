import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// DATA QUALITY (NEXTGEN PHASE 17 §36 + PHASE 8) — measured distributions only.
// Freshness ladder, source health, price conflicts, staleness, cycle telemetry.
// Every number is a live DB aggregate; nothing is estimated client-side.

export async function GET() {
  try {
    const twoHAgo = new Date(Date.now() - 2 * 3.6e6)

    const [
      byFreshness, bySourcesAgree, byConfidenceBand,
      conflicts, staleActive, unpricedActive, activeTotal,
      sources, recentRuns,
      byChainTop, snapshotCount, discovery24h, errorEvents24h,
    ] = await Promise.all([
      db.token.groupBy({ by: ['freshnessState'], _count: { _all: true }, orderBy: { freshnessState: 'asc' } }),
      db.token.groupBy({ by: ['sourcesAgree'], _count: { _all: true }, orderBy: { sourcesAgree: 'asc' } }),
      // confidence bands: <40 LOW, 40-70 MEDIUM, >70 HIGH, null UNKNOWN
      Promise.all([
        db.token.count({ where: { dataConfidence: { lt: 40 } } }),
        db.token.count({ where: { dataConfidence: { gte: 40, lt: 70 } } }),
        db.token.count({ where: { dataConfidence: { gte: 70 } } }),
        db.token.count({ where: { dataConfidence: null } }),
      ]),
      db.token.count({ where: { priceConflictPct: { gt: 5 } } }),
      db.token.count({ where: { isActive: true, lastUpdated: { lt: twoHAgo } } }),
      db.token.count({ where: { isActive: true, priceUsd: null } }),
      db.token.count({ where: { isActive: true } }),
      db.apiSource.findMany({ orderBy: { id: 'asc' } }),
      db.scannerRun.findMany({ orderBy: { startedAt: 'desc' }, take: 60, select: { cycle: true, status: true, durationMs: true, startedAt: true, tokensScanned: true, errors: true } }),
      db.token.groupBy({ by: ['chainId'], _count: { _all: true }, where: { isActive: true }, orderBy: { _count: { chainId: 'desc' } }, take: 15 }),
      db.tokenSnapshot.count(),
      db.discoveryEvent.count({ where: { detectedAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
      db.systemEvent.count({ where: { level: 'error', createdAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
    ])

    // cycle health rollup from recent runs
    const cycleMap = new Map<string, { cycle: string; runs: number; ok: number; error: number; skipped: number; avgDurationMs: number | null; lastRunAt: string | null }>()
    for (const r of recentRuns) {
      const e = cycleMap.get(r.cycle) ?? { cycle: r.cycle, runs: 0, ok: 0, error: 0, skipped: 0, avgDurationMs: null, lastRunAt: null }
      e.runs++
      if (r.status === 'OK') e.ok++
      else if (r.status === 'ERROR') e.error++
      else if (r.status === 'SKIPPED') e.skipped++
      e.lastRunAt = r.startedAt.toISOString()
      const durs = recentRuns.filter(x => x.cycle === r.cycle && x.durationMs != null).map(x => x.durationMs as number)
      e.avgDurationMs = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null
      cycleMap.set(r.cycle, e)
    }

    return NextResponse.json({
      freshness: {
        distribution: byFreshness.map(g => ({ state: g.freshnessState ?? 'UNKNOWN', count: g._count._all })),
        activeTotal, staleActive, unpricedActive,
        stalePct: activeTotal ? Math.round((staleActive / activeTotal) * 1000) / 10 : null,
      },
      sourcesAgree: bySourcesAgree.map(g => ({ sources: g.sourcesAgree ?? 0, count: g._count._all })),
      confidenceBands: { low: byConfidenceBand[0], medium: byConfidenceBand[1], high: byConfidenceBand[2], unknown: byConfidenceBand[3] },
      priceConflicts: { gt5Pct: conflicts },
      apiSources: sources.map(s => ({
        id: s.id, name: s.name, category: s.category, status: s.status,
        lastSuccessAt: s.lastSuccessAt, lastErrorAt: s.lastErrorAt,
        lastError: s.lastError, consecutiveFails: s.consecutiveFails,
        totalCalls: s.totalCalls, totalErrors: s.totalErrors, avgLatencyMs: s.avgLatencyMs,
      })),
      cycles: [...cycleMap.values()].sort((a, b) => a.cycle.localeCompare(b.cycle)),
      chains: byChainTop.map(g => ({ chainId: g.chainId, activeCount: g._count._all })),
      volume: { snapshotsTotal: snapshotCount, discoveryEvents24h: discovery24h, errorEvents24h },
      generatedAt: new Date().toISOString(),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
