import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// Manual scan trigger — used for verification & demos
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const cycle = (body.cycle || 'tier1') as string
    const { cycleTier1, cycleTier2, cycleTier3, cycleCex, cycleDerivatives, cycleNews, cycleSignals, cycleMl, cycleHealth, cyclePrune } = await import('@/lib/nexus/scanner')
    const { cyclePrepump, cycleConsensus, cycleRegime, cycleForecast, cycleReplay } = await import('@/lib/nexus/scanner-v2')

    const map: Record<string, () => Promise<void>> = {
      tier1: cycleTier1, tier2: cycleTier2, tier3: cycleTier3,
      cex: cycleCex, derivatives: cycleDerivatives, news: cycleNews,
      signals: cycleSignals, ml: cycleMl, health: cycleHealth, prune: cyclePrune,
      // NEXUS 2.0 cycles
      prepump: cyclePrepump, consensus: cycleConsensus, regime: cycleRegime,
      forecast: cycleForecast, replay: cycleReplay,
    }
    const fn = map[cycle]
    if (!fn) return NextResponse.json({ error: `unknown cycle: ${cycle}` }, { status: 400 })
    await fn()
    const lastRun = await db.scannerRun.findFirst({ where: { cycle: cycle.toUpperCase() }, orderBy: { startedAt: 'desc' } })
    return NextResponse.json({ ok: true, cycle, lastRun })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
