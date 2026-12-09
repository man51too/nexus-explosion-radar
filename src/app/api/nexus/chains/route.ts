import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// MULTI-CHAIN EXPLORER + CHAIN HEALTH DASHBOARD (SECTION 5)
// A chain with an unavailable RPC never silently appears fully operational:
// healthScore, rpcStatus and dataFreshness are all derived from measured data.

export async function GET() {
  try {
    const chains = await db.chain.findMany({ orderBy: [{ isTracked: 'desc' }, { tvlUsd: 'desc' }] })
    const byChain = await db.token.groupBy({
      by: ['chainId'],
      _count: { _all: true },
      orderBy: { _count: { chainId: 'desc' } },
    })
    const activeByChain = await db.token.groupBy({
      by: ['chainId'],
      where: { availability: 'ACTIVE' },
      _count: { _all: true },
      orderBy: { _count: { chainId: 'desc' } },
    })
    const freshByChain = await db.token.groupBy({
      by: ['chainId'],
      where: { availability: 'ACTIVE', freshnessState: 'LIVE' },
      _count: { _all: true },
      orderBy: { _count: { chainId: 'desc' } },
    })
    const pairsByChain = await db.pair.groupBy({ by: ['chainId'], _count: { _all: true } })

    const countMap = new Map(byChain.map(g => [g.chainId, g._count._all]))
    const activeMap = new Map(activeByChain.map(g => [g.chainId, g._count._all]))
    const freshMap = new Map(freshByChain.map(g => [g.chainId, g._count._all]))
    const pairMap = new Map(pairsByChain.map(g => [g.chainId, g._count._all]))

    const sources = await db.apiSource.findMany()
    const rpcStatus = (id: string) => sources.find(s => s.id === `rpc:${id}`)?.status ?? 'NOT_CONFIGURED'

    return NextResponse.json({
      chains: chains.map(c => ({
        id: c.id,
        name: c.name,
        ecosystem: c.ecosystem,
        isTracked: c.isTracked,
        tvlUsd: c.tvlUsd,
        nativeAssetSymbol: c.nativeAssetSymbol,
        nativeTokenId: c.nativeTokenId,
        explorerUrl: c.explorerUrl,
        gtNetwork: c.gtNetwork,
        dsChain: c.dsChain,
        cgPlatform: c.cgPlatform,
        tokenMetadataSupport: c.tokenMetadataSupport,
        poolDiscoverySupport: c.poolDiscoverySupport,
        whaleSupport: c.whaleSupport,
        healthScore: c.healthScore,
        rpcStatus: c.rpcStatus ?? rpcStatus(c.id),
        dataFreshness: c.dataFreshness,
        lastCheckedAt: c.lastCheckedAt,
        tokenCount: countMap.get(c.id) ?? 0,
        activeCount: activeMap.get(c.id) ?? 0,
        liveCount: freshMap.get(c.id) ?? 0,
        pairCount: pairMap.get(c.id) ?? 0,
      })),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
