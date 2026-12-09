import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// GLOBAL ASSET DISCOVERY (SECTION 2) — live discovery feed + per-source stats.
// POST triggers a discovery cycle on demand (used by the UI "Run now" button).

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const kind = sp.get('kind') || ''
    const source = sp.get('source') || ''
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(100, Math.max(10, parseInt(sp.get('pageSize') || '40')))

    const where = {
      ...(kind ? { kind } : {}),
      ...(source ? { source } : {}),
    }
    const [total, events, bySource, byKind24h] = await Promise.all([
      db.discoveryEvent.count({ where }),
      db.discoveryEvent.findMany({
        where,
        orderBy: { detectedAt: 'desc' },
        take: pageSize,
        skip: page * pageSize,
      }),
      db.discoveryEvent.groupBy({
        by: ['source'],
        where: { detectedAt: { gte: new Date(Date.now() - 24 * 3.6e6) } },
        _count: { _all: true },
        orderBy: { _count: { source: 'desc' } },
      }),
      db.discoveryEvent.groupBy({
        by: ['kind'],
        where: { detectedAt: { gte: new Date(Date.now() - 24 * 3.6e6) } },
        _count: { _all: true },
        orderBy: { _count: { kind: 'desc' } },
      }),
    ])

    // resolve token symbols for the feed
    const tokenIds = [...new Set(events.map(e => e.tokenId).filter((x): x is string => !!x))]
    const tokens = tokenIds.length ? await db.token.findMany({ where: { id: { in: tokenIds } }, select: { id: true, symbol: true, chainId: true, logoUrl: true } }) : []
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    const runs = await db.scannerRun.findMany({ where: { cycle: 'GLOBAL_DISCOVERY' }, orderBy: { startedAt: 'desc' }, take: 8 })

    return NextResponse.json({
      total, page, pageSize,
      events: events.map(e => ({ ...e, token: e.tokenId ? tokenMap.get(e.tokenId) ?? null : null })),
      bySource24h: bySource.map(g => ({ source: g.source, count: g._count._all })),
      byKind24h: byKind24h.map(g => ({ kind: g.kind, count: g._count._all })),
      runs,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const { cycleGlobalDiscovery } = await import('@/lib/nexus/scanner-v3')
    const t0 = Date.now()
    await cycleGlobalDiscovery()
    return NextResponse.json({ ok: true, durationMs: Date.now() - t0, note: body.note ?? 'manual discovery cycle executed' })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
