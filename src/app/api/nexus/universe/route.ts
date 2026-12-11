import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getOperatingModes, setOperatingModes, type OperatingModes } from '@/lib/nexus/scanner-v3'

export const dynamic = 'force-dynamic'

// ASSET UNIVERSE (SECTION 3/4) — measured stats by tier / support level / chain /
// freshness / availability + operating modes. All counts from the live DB.

export async function GET() {
  try {
    const [
      total, active, inactive, archived,
      byTierRaw, bySupportRaw, byFreshnessRaw, byAvailabilityRaw, byChainRaw, byAssetTypeRaw, byVerificationRaw, byProfileRaw,
      withMarketData, withHistory, withLiquidityActivity, withWalletIntel, withSecurity, withScores,
      watchlisted, markets, exchanges, pairs, discoveryEvents24h,
    ] = await Promise.all([
      db.token.count(),
      // "active" = in the live scan rotation (DEX-scanned, isActive) — consistent with the dashboard
      db.token.count({ where: { isActive: true } }),
      db.token.count({ where: { availability: 'INACTIVE' } }),
      db.token.count({ where: { availability: 'ARCHIVED' } }),
      db.token.groupBy({ by: ['tier'], _count: { _all: true }, orderBy: { tier: 'asc' } }),
      db.token.groupBy({ by: ['supportLevel'], _count: { _all: true }, orderBy: { supportLevel: 'asc' } }),
      db.token.groupBy({ by: ['freshnessState'], _count: { _all: true }, orderBy: { freshnessState: 'asc' } }),
      db.token.groupBy({ by: ['availability'], _count: { _all: true }, orderBy: { availability: 'asc' } }),
      db.token.groupBy({ by: ['chainId'], _count: { _all: true }, orderBy: { _count: { chainId: 'desc' } }, take: 40 }),
      db.token.groupBy({ by: ['assetType'], _count: { _all: true }, orderBy: { assetType: 'asc' } }),
      db.token.groupBy({ by: ['verificationStatus'], _count: { _all: true }, orderBy: { verificationStatus: 'asc' } }),
      db.token.groupBy({ by: ['scanProfile'], _count: { _all: true }, orderBy: { scanProfile: 'asc' } }),
      db.token.count({ where: { supportLevel: { gte: 2 }, availability: 'ACTIVE' } }),
      db.token.count({ where: { supportLevel: { gte: 3 }, availability: 'ACTIVE' } }),
      db.token.count({ where: { supportLevel: { gte: 4 }, availability: 'ACTIVE' } }),
      db.token.count({ where: { supportLevel: { gte: 5 } } }),
      db.token.count({ where: { supportLevel: { gte: 1 }, OR: [{ riskScore: { not: null } }] } }),
      db.token.count({ where: { opportunityScore: { not: null } } }),
      db.watchItem.count(),
      db.market.count(),
      db.exchange.count(),
      db.pair.count(),
      db.discoveryEvent.count({ where: { detectedAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
    ])

    const modes = await getOperatingModes()
    const lastDiscoveryRuns = await db.scannerRun.findMany({
      where: { cycle: 'GLOBAL_DISCOVERY' },
      orderBy: { startedAt: 'desc' }, take: 5,
    })

    return NextResponse.json({
      counts: {
        total, active, inactive, archived,
        withMarketData, withHistory, withLiquidityActivity, withWalletIntel, withSecurity, withScores,
        watchlisted, markets, exchanges, pairs, discoveryEvents24h,
      },
      byTier: byTierRaw.map(g => ({ tier: g.tier ?? 'UNASSIGNED', count: g._count._all })),
      bySupportLevel: bySupportRaw.map(g => ({ level: g.supportLevel, count: g._count._all })),
      byFreshness: byFreshnessRaw.map(g => ({ state: g.freshnessState ?? 'UNKNOWN', count: g._count._all })),
      byAvailability: byAvailabilityRaw.map(g => ({ availability: g.availability, count: g._count._all })),
      byChain: byChainRaw.map(g => ({ chainId: g.chainId, count: g._count._all })),
      byAssetType: byAssetTypeRaw.map(g => ({ assetType: g.assetType ?? 'UNSET', count: g._count._all })),
      byVerification: byVerificationRaw.map(g => ({ status: g.verificationStatus, count: g._count._all })),
      byScanProfile: byProfileRaw.map(g => ({ profile: g.scanProfile ?? 'UNASSIGNED', count: g._count._all })),
      modes,
      lastDiscoveryRuns,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as Partial<OperatingModes>
    const modes = await setOperatingModes(body)
    return NextResponse.json({ modes })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
