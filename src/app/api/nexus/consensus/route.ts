import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// SMART MONEY CONSENSUS (SECTION 5E) + wallet leaderboard with performance metrics (5C)
export async function GET() {
  try {
    const since = new Date(Date.now() - 48 * 3.6e6)
    const consensusEvents = await db.smartMoneyConsensus.findMany({
      where: { detectedAt: { gte: since } },
      orderBy: [{ score: 'desc' }, { detectedAt: 'desc' }],
      take: 80,
    })

    const tokenIds = [...new Set(consensusEvents.map(c => c.tokenId))]
    const tokens = tokenIds.length ? await db.token.findMany({
      where: { id: { in: tokenIds } },
      select: { id: true, symbol: true, name: true, chainId: true, logoUrl: true, priceUsd: true, priceChangeH24: true, riskLevel: true, primaryPairUrl: true, liquidityUsd: true },
    }) : []
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    const events = consensusEvents.map(c => ({
      id: c.id,
      token: tokenMap.get(c.tokenId) ?? null,
      score: c.score,
      wallets: c.wallets,
      confirmedBuys: c.confirmedBuys,
      totalBuyUsd: c.totalBuyUsd,
      netUsd: c.netUsd,
      timeSpanHours: c.timeSpanHours,
      avgWalletWinRate: c.avgWalletWinRate,
      walletDetails: JSON.parse(c.walletDetails || '[]'),
      independenceNote: c.independenceNote,
      detectedAt: c.detectedAt,
    }))

    // wallet leaderboard — evidence-based classes with performance metrics
    const smartWallets = await db.wallet.findMany({
      where: { classification: { in: ['VERIFIED_SMART_MONEY', 'HIGH_PERFORMANCE_TRADER', 'EARLY_TOKEN_DISCOVERER', 'ACTIVE_MOMENTUM_TRADER', 'LONG_TERM_ACCUMULATOR', 'LARGE_WHALE'] } },
      orderBy: [{ winRate: 'desc' }, { netUsd: 'desc' }],
      take: 60,
    })

    const allWallets = await db.wallet.count()
    const byClass: Record<string, number> = {}
    const classCounts = await db.wallet.groupBy({ by: ['classification'], _count: { _all: true } })
    for (const c of classCounts) byClass[c.classification] = c._count._all

    return NextResponse.json({
      events,
      leaderboard: smartWallets,
      stats: {
        total: allWallets,
        byClass,
        smartMoney: (byClass['VERIFIED_SMART_MONEY'] ?? 0) + (byClass['HIGH_PERFORMANCE_TRADER'] ?? 0) + (byClass['EARLY_TOKEN_DISCOVERER'] ?? 0),
        activeConsensus: consensusEvents.filter(c => c.score >= 40).length,
      },
      sourceNote: 'Wallet intelligence from swaps observed via public RPC (≥$10k, recipient-attribution confidence 0.7). Win rates use 6h-forward snapshot outcomes of self-collected data. Confidence labels reflect sample size.',
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
