import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// PROBABILISTIC FORECASTS (SECTION 11): grid per token or top aggregate + measured calibration
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const tokenId = sp.get('tokenId')

    if (tokenId) {
      // per-token grid: latest forecast set for this token
      const latest = await db.forecast.findMany({
        where: { tokenId, status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        take: 120,
      })
      let rows = latest
      if (!rows.length) {
        // fall back to most recent evaluated set
        rows = await db.forecast.findMany({ where: { tokenId }, orderBy: { createdAt: 'desc' }, take: 120 })
      }
      const token = await db.token.findUnique({
        where: { id: tokenId },
        select: { id: true, symbol: true, name: true, priceUsd: true, logoUrl: true, chainId: true },
      })
      const generatedAt = rows[0]?.createdAt ?? null
      // evaluation history for this token
      const evaluated = await db.forecast.findMany({
        where: { tokenId, status: { in: ['HIT', 'MISSED'] } },
        orderBy: { evaluatedAt: 'desc' },
        take: 200,
      })
      const hits = evaluated.filter(f => f.status === 'HIT').length
      return NextResponse.json({
        token,
        generatedAt,
        forecasts: rows.map(f => ({
          horizonH: f.horizonH, direction: f.direction, thresholdPct: f.thresholdPct,
          probability: f.probability, baseRate: f.baseRate, method: f.method,
          coverage: f.coverage, supporting: JSON.parse(f.supporting || '[]'),
          opposing: JSON.parse(f.opposing || '[]'), status: f.status,
          priceAtForecast: f.priceAtForecast,
        })),
        evaluation: { evaluated: evaluated.length, hits, hitRate: evaluated.length ? hits / evaluated.length : null },
        sourceNote: 'Probabilities = per-token empirical base rates from self-collected snapshots, adjusted by documented evidence multipliers and horizon decay. Calibration is measured against real outcomes — not claimed. INSUFFICIENT_VALIDATION rows show no probability until ≥20 samples exist.',
      })
    }

    // aggregate: top high-probability forecasts + calibration stats
    const pending = await db.forecast.findMany({
      where: { status: 'PENDING', probability: { gte: 0.15 }, direction: 'UP' },
      orderBy: { probability: 'desc' },
      take: 200,
    })
    const tokenIds = [...new Set(pending.map(f => f.tokenId))].slice(0, 40)
    const tokens = tokenIds.length ? await db.token.findMany({
      where: { id: { in: tokenIds } },
      select: { id: true, symbol: true, name: true, chainId: true, logoUrl: true, priceUsd: true, liquidityUsd: true, riskLevel: true, primaryPairUrl: true },
    }) : []
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    // best UP forecast per token (highest probability, prefer nearer threshold)
    const best = new Map<string, typeof pending[number]>()
    for (const f of pending) {
      const cur = best.get(f.tokenId)
      if (!cur || f.probability > cur.probability) best.set(f.tokenId, f)
    }
    const top = [...best.values()]
      .map(f => ({ forecast: f, token: tokenMap.get(f.tokenId) }))
      .filter(x => x.token)
      .sort((a, b) => b.forecast.probability - a.forecast.probability)
      .slice(0, 30)

    // measured calibration across ALL evaluated forecasts
    const evaluatedAll = await db.forecast.findMany({
      where: { status: { in: ['HIT', 'MISSED'] } },
      orderBy: { evaluatedAt: 'desc' },
      take: 3000,
      select: { probability: true, status: true },
    })
    const binsDef = [
      { bucket: '0-20%', lo: 0, hi: 0.2 },
      { bucket: '20-40%', lo: 0.2, hi: 0.4 },
      { bucket: '40-60%', lo: 0.4, hi: 0.6 },
      { bucket: '60-80%', lo: 0.6, hi: 0.8 },
      { bucket: '80-100%', lo: 0.8, hi: 1.01 },
    ]
    const bins = binsDef.map(b => ({ bucket: b.bucket, predictions: 0, hits: 0, hitRate: null as number | null }))
    let brierSum = 0, n = 0
    for (const e of evaluatedAll) {
      const idx = binsDef.findIndex(b => e.probability >= b.lo && e.probability < b.hi)
      if (idx >= 0) {
        bins[idx].predictions++
        if (e.status === 'HIT') bins[idx].hits++
      }
      brierSum += (e.probability - (e.status === 'HIT' ? 1 : 0)) ** 2
      n++
    }
    for (const b of bins) if (b.predictions > 0) b.hitRate = Math.round((b.hits / b.predictions) * 100) / 100

    return NextResponse.json({
      top: top.map(x => ({
        token: x.token,
        horizonH: x.forecast.horizonH,
        thresholdPct: x.forecast.thresholdPct,
        probability: x.forecast.probability,
        baseRate: x.forecast.baseRate,
        method: x.forecast.method,
        coverage: x.forecast.coverage,
        supporting: JSON.parse(x.forecast.supporting || '[]'),
      })),
      calibration: {
        bins,
        brierScore: n >= 10 ? Math.round((brierSum / n) * 10000) / 10000 : null,
        totalEvaluated: n,
        status: n >= 30 ? 'CALIBRATING' : 'INSUFFICIENT_EVALUATIONS',
      },
      totals: { pending: pending.length, evaluated: n },
      sourceNote: 'Probabilities are empirical (self-collected snapshot base rates × documented evidence multipliers). Every forecast is persisted and later scored HIT/MISS against the real outcome — the calibration table above is measured, not assumed. Not financial advice.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
