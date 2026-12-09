import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// ALERT CENTER (SECTION 18): deduplicated alert feed with stages + categories
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const category = sp.get('category')
    const stage = sp.get('stage')
    const since = new Date(Date.now() - 48 * 3.6e6)

    const where = {
      createdAt: { gte: since },
      ...(category ? { category } : {}),
      ...(stage ? { stage } : {}),
    }
    const alerts = await db.alertEvent.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 })

    const tokenIds = [...new Set(alerts.map(a => a.tokenId).filter(Boolean) as string[])]
    const tokens = tokenIds.length ? await db.token.findMany({
      where: { id: { in: tokenIds } },
      select: { id: true, symbol: true, logoUrl: true, chainId: true, priceUsd: true, primaryPairUrl: true },
    }) : []
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    // counts per category + stage
    const byCategory: Record<string, number> = {}
    const byStage: Record<string, number> = {}
    for (const a of alerts) {
      byCategory[a.category] = (byCategory[a.category] ?? 0) + 1
      byStage[a.stage] = (byStage[a.stage] ?? 0) + 1
    }

    return NextResponse.json({
      alerts: alerts.map(a => ({
        id: a.id, category: a.category, stage: a.stage,
        token: a.tokenId ? tokenMap.get(a.tokenId) ?? null : null,
        title: a.title, body: a.body,
        evidence: JSON.parse(a.evidence || 'null'),
        createdAt: a.createdAt,
      })),
      byCategory, byStage,
      totals: { total: alerts.length, window: '48h' },
      sourceNote: 'Alerts are deduplicated per (category, token) with per-category cooldowns. Stages: WATCH → EARLY_WARNING → DEVELOPING → CONFIRMED → INVALIDATED/EXPIRED. A smaller number of high-quality alerts is preferred over noisy repetition.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
