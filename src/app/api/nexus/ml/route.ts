import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { NEXUS } from '@/lib/nexus/config'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const models = await db.mlModel.findMany({ orderBy: { trainedAt: 'desc' }, take: 12 })
    const active = models.filter(m => m.status === 'ACTIVE')

    const latestPredictions = active.length
      ? await db.mlPrediction.findMany({
          where: { target: { in: active.map(m => m.target) } },
          orderBy: [{ probability: 'desc' }, { createdAt: 'desc' }],
          take: 60,
        })
      : []

    const tokenIds = [...new Set(latestPredictions.map(p => p.tokenId))]
    const tokens = await db.token.findMany({
      where: { id: { in: tokenIds } },
      select: { id: true, symbol: true, name: true, chainId: true, priceUsd: true, logoUrl: true, opportunityScore: true },
    })
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    // dataset stats
    const [cachedPools, snapshots] = await Promise.all([
      db.ohlcvCache.count(),
      db.tokenSnapshot.count(),
    ])

    // per-target best predictions
    const byTarget: Record<string, typeof latestPredictions> = {}
    for (const p of latestPredictions) {
      if (!byTarget[p.target]) byTarget[p.target] = []
      if (byTarget[p.target].length < 15) byTarget[p.target].push(p)
    }

    return NextResponse.json({
      status: active.length ? 'TRAINED' : snapshots >= 0 ? 'AWAITING_DATA' : 'INSUFFICIENT_DATA',
      config: NEXUS.ml,
      models: models.map(m => ({
        id: m.id, version: m.version, target: m.target, status: m.status,
        trainedAt: m.trainedAt, samples: m.samples, positives: m.positives,
        metrics: JSON.parse(m.metrics || '{}'),
        featureImportance: JSON.parse(m.featureImportance || '[]'),
        datasetTrack: m.datasetTrack,
      })),
      dataset: {
        cachedCandlePools: cachedPools,
        totalSnapshots: snapshots,
        minTrainSamples: NEXUS.ml.minTrainSamples,
        note: 'Models train on real GeckoTerminal 1h candles (features at candle t predict outcomes in t+1..t+N). Walk-forward time-split validation. No synthetic data.',
      },
      predictions: Object.fromEntries(
        Object.entries(byTarget).map(([target, preds]) => [
          target,
          preds.map(p => ({ ...p, token: tokenMap.get(p.tokenId) ?? null })),
        ])
      ),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
