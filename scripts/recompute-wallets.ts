// NEXUS 2.0 — recompute ALL wallet stats + classifications from the CLEAN whaleActivity table.
// After the v1-amount repair, wallet aggregates/classifications were stale (poisoned-era values).
// Fresh classification with existing=null so no prior-class carryover from bad data.

import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

async function main() {
  const { computeWalletPerformance, classifyWallet } = await import('../src/lib/nexus/engines/consensus')
  const wallets = await db.wallet.findMany({ select: { address: true, chainId: true } })
  console.log(`recomputing ${wallets.length} wallets from clean whaleActivity...`)

  const classCount: Record<string, number> = {}
  for (const w of wallets) {
    const acts = await db.whaleActivity.findMany({
      where: { walletAddress: w.address.split(':')[1], chainId: w.chainId },
      orderBy: { createdAt: 'desc' },
      take: 120,
    })
    const tokenIds = [...new Set(acts.map(a => a.tokenId).filter(Boolean) as string[])]
    const snapCache = new Map<string, { createdAt: Date; priceUsd: number | null }[]>()
    for (const tid of tokenIds) {
      const snaps = await db.tokenSnapshot.findMany({
        where: { tokenId: tid }, orderBy: { createdAt: 'desc' }, take: 60,
        select: { createdAt: true, priceUsd: true },
      })
      snapCache.set(tid, snaps)
    }
    const perf = computeWalletPerformance(acts as never, tid => snapCache.get(tid) as never)
    const classification = classifyWallet(perf, null) // null = no poisoned prior class
    classCount[classification] = (classCount[classification] ?? 0) + 1
    await db.wallet.update({
      where: { address: w.address },
      data: {
        totalBuyUsd: perf.totalBuyUsd, totalSellUsd: perf.totalSellUsd, netUsd: perf.totalBuyUsd - perf.totalSellUsd,
        tradesCount: perf.trades, wins: perf.wins, losses: perf.losses,
        winRate: perf.winRate, classification,
        avgReturnPct: perf.avgReturnPct, medianReturnPct: perf.medianReturnPct,
        mfePct: perf.mfePct, maePct: perf.maePct,
        earlyEntryRate: perf.earlyEntryRate, distinctTokens: perf.distinctTokens,
        confidenceLabel: perf.confidenceLabel, perfUpdatedAt: new Date(),
      },
    })
  }
  console.log('classifications:', JSON.stringify(classCount, null, 1))
}

main().then(() => db.$disconnect()).catch(e => { console.error(e); db.$disconnect(); process.exit(1) })
