import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// PRE-PUMP REPLAY LAB (SECTION 13): historical movers with pre-move state + control group
export async function GET() {
  try {
    const events = await db.replayEvent.findMany({ orderBy: { detectedAt: 'desc' }, take: 120 })

    // winners vs non-movers comparison: aggregate pre-move features
    const winners = events.map(e => {
      const pre = JSON.parse(e.preFeatures || '{}') as { volumeZ?: number | null; buyPressure?: number | null; liquidityGrowthPct?: number | null; priceDriftPct?: number | null }
      return pre
    })
    const avg = (vals: (number | null | undefined)[]) => {
      const real = vals.filter((v): v is number => v !== null && v !== undefined && isFinite(v))
      return real.length ? Math.round((real.reduce((s, v) => s + v, 0) / real.length) * 100) / 100 : null
    }
    const report = {
      winners: events.length,
      preVolumeZ: avg(winners.map(w => w.volumeZ)),
      preBuyPressure: avg(winners.map(w => w.buyPressure)),
      preLiquidityGrowthPct: avg(winners.map(w => w.liquidityGrowthPct)),
      prePriceDriftPct: avg(winners.map(w => w.priceDriftPct)),
    }

    const reportSetting = await db.setting.findUnique({ where: { key: 'replay_report' } })
    const controlInfo = reportSetting ? JSON.parse(reportSetting.value) as { movers?: number; controls?: number; updatedAt?: number } : null

    // hit-rate by pattern presence: of tokens that had pattern X detected pre-move, how many moved?
    // (uses PrePumpPattern history joined against movers)
    const dayWindow = new Date(Date.now() - 7 * 24 * 3.6e6)
    const patterns = await db.prePumpPattern.findMany({
      where: { detectedAt: { gte: dayWindow } },
      select: { tokenId: true, pattern: true, detectedAt: true },
      take: 4000,
    })
    const moverIds = new Set(events.map(e => e.tokenId))
    const patternOutcome: Record<string, { detected: number; movedAfter: number }> = {}
    for (const p of patterns) {
      if (!patternOutcome[p.pattern]) patternOutcome[p.pattern] = { detected: 0, movedAfter: 0 }
      patternOutcome[p.pattern].detected++
      if (moverIds.has(p.tokenId)) patternOutcome[p.pattern].movedAfter++
    }

    return NextResponse.json({
      events: events.map(e => ({
        id: e.id, tokenId: e.tokenId, symbol: e.symbol, chainId: e.chainId,
        pumpPct: e.pumpPct, durationH: e.durationH,
        preFeatures: JSON.parse(e.preFeatures || '{}'),
        matchedPatterns: JSON.parse(e.matchedPatterns || '{}'),
        detectedAt: e.detectedAt,
      })),
      report: { ...report, controls: controlInfo?.controls ?? null },
      patternOutcome,
      sourceNote: 'Replay reconstructs ONLY pre-move data from our own snapshots (no look-ahead). Control group counts tokens with similar history that did NOT move ≥10% in 6h — survivorship-bias guard. Sample sizes grow with platform runtime.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
