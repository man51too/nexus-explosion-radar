import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const signal = await db.signal.findUnique({ where: { id } })
    if (!signal) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
    const token = await db.token.findUnique({ where: { id: signal.tokenId } })
    // snapshots during signal window for replay
    const snapshots = await db.tokenSnapshot.findMany({
      where: { tokenId: signal.tokenId, createdAt: { gte: new Date(signal.activatedAt.getTime() - 6 * 3.6e6) } },
      orderBy: { createdAt: 'asc' }, take: 300,
    })
    return NextResponse.json({
      signal: {
        ...signal,
        evidence: JSON.parse(signal.evidence || '[]'),
        contradictions: JSON.parse(signal.contradictions || '[]'),
        families: JSON.parse(signal.families || '[]'),
        outcome: signal.outcome ? JSON.parse(signal.outcome) : null,
      },
      token,
      replay: snapshots.map(s => ({ ts: s.createdAt, priceUsd: s.priceUsd, volumeH1: s.volumeH1 })),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
