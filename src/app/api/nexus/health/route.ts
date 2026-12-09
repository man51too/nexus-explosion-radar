import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { scannerStatus } from '@/lib/nexus/scanner'
import { sourceHealthSnapshot } from '@/lib/nexus/http'
import { rpcHealth } from '@/lib/nexus/connectors/rpc'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const [events, runs, heartbeat] = await Promise.all([
      db.systemEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      db.scannerRun.findMany({ orderBy: { startedAt: 'desc' }, take: 20 }),
      db.setting.findUnique({ where: { key: 'scanner_heartbeat' } }),
    ])

    const mem = process.memoryUsage()
    const scanner = scannerStatus()
    const sources = sourceHealthSnapshot()
    const downSources = Object.entries(sources).filter(([, s]) => s.status === 'DOWN').map(([k]) => k)

    const dbCounts = {
      tokens: await db.token.count(),
      snapshots: await db.tokenSnapshot.count(),
      signals: await db.signal.count(),
      whaleEvents: await db.whaleActivity.count(),
      liquidations: await db.liquidationEvent.count(),
      newsItems: await db.newsItem.count(),
      mlModels: await db.mlModel.count(),
    }

    return NextResponse.json({
      scanner: {
        ...scanner,
        heartbeat: heartbeat ? JSON.parse(heartbeat.value) : null,
        degraded: downSources.length > 0,
        degradedSources: downSources,
      },
      process: {
        uptimeSec: Math.round(process.uptime()),
        rssMb: Math.round(mem.rss / 1048576),
        heapUsedMb: Math.round(mem.heapUsed / 1048576),
        heapTotalMb: Math.round(mem.heapTotal / 1048576),
        nodeVersion: process.version,
      },
      db: dbCounts,
      runs,
      events,
      sources,
      // Round 2: live RPC endpoint health (circuit-breaker state per endpoint)
      rpcEndpoints: rpcHealth(),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
