import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// MISSED OPPORTUNITY ANALYSIS (SECTION 15): big movers we failed to flag, and WHY
export async function GET() {
  try {
    const missed = await db.missedOpportunity.findMany({ orderBy: { detectedAt: 'desc' }, take: 100 })

    // aggregate: which gates blocked detection most often
    const gateFreq: Record<string, number> = {}
    for (const m of missed) {
      try {
        const gates = JSON.parse(m.blockedBy || '[]') as { gate: string }[]
        for (const g of gates) gateFreq[g.gate] = (gateFreq[g.gate] ?? 0) + 1
      } catch { /* malformed */ }
    }

    const week = new Date(Date.now() - 7 * 24 * 3.6e6)
    const totals = {
      total: missed.length,
      last7d: missed.filter(m => m.detectedAt >= week).length,
      tradeable: missed.filter(m => m.tradeable === true).length,
      hadWatch: missed.filter(m => m.hadWatch).length,
    }

    return NextResponse.json({
      missed: missed.map(m => ({
        id: m.id, tokenId: m.tokenId, symbol: m.symbol, chainId: m.chainId,
        changePct: m.changePct, windowHours: m.windowHours,
        scoreBefore: m.scoreBefore, hadSignal: m.hadSignal, hadWatch: m.hadWatch,
        blockedBy: JSON.parse(m.blockedBy || '[]'),
        preState: JSON.parse(m.preState || 'null'),
        tradeable: m.tradeable,
        detectedAt: m.detectedAt,
      })),
      gateFrequency: gateFreq,
      totals,
      sourceNote: 'Every big mover without a prior signal is autopsied: which gate blocked detection (score/liquidity/risk/history) and what the pre-move state actually looked like. Thresholds are NOT auto-lowered — the recall/false-positive trade-off is shown honestly.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
