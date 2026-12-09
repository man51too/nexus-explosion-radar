import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// MANIPULATION DETECTOR (SECTION 9): tokens flagged by the manipulation engine
export async function GET() {
  try {
    const flagged = await db.token.findMany({
      where: { isActive: true, manipulationScore: { gte: 40 } },
      orderBy: { manipulationScore: 'desc' },
      take: 60,
      select: {
        id: true, symbol: true, name: true, chainId: true, logoUrl: true, priceUsd: true,
        priceChangeH24: true, priceChangeH6: true, volumeH24: true, liquidityUsd: true,
        manipulationScore: true, riskScore: true, riskLevel: true, opportunityScore: true,
        primaryPairUrl: true,
      },
    })

    // enrich with latest security flags
    const enriched = await Promise.all(flagged.map(async t => {
      const sec = await db.securityAssessment.findFirst({
        where: { tokenId: t.id },
        orderBy: { createdAt: 'desc' },
      })
      return {
        ...t,
        securityFlags: sec ? { source: sec.source, riskScore: sec.riskScore, riskLevel: sec.riskLevel, flags: JSON.parse(sec.flags || '[]'), checkedAt: sec.createdAt } : null,
      }
    }))

    return NextResponse.json({
      flagged: enriched,
      totals: {
        flagged: enriched.length,
        critical: enriched.filter(t => (t.manipulationScore ?? 0) >= 75).length,
        high: enriched.filter(t => (t.manipulationScore ?? 0) >= 60 && (t.manipulationScore ?? 0) < 75).length,
      },
      sourceNote: 'Manipulation signals from pump-and-dump detection on self-collected snapshots, wash-trading ratios, bot-symmetry heuristics, whale cycling, and GoPlus security flags. An unavailable check is never treated as a passed check.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
