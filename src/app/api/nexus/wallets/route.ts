import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// Wallet intelligence + wallet graph (relations derived from our own observed data)
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const classification = sp.get('class') || ''

    const where = classification ? { classification } : {}
    const wallets = await db.wallet.findMany({
      where,
      orderBy: [{ totalBuyUsd: 'desc' }],
      take: 60,
    })

    // CO_TRADED relations: wallets that traded the same tokens within the same window
    const activities = await db.whaleActivity.findMany({
      where: { createdAt: { gte: new Date(Date.now() - 168 * 3.6e6) } },
      take: 2000,
      select: { walletAddress: true, tokenId: true, chainId: true, createdAt: true, side: true, amountUsd: true },
    })

    // build edges: pairs of wallets sharing >= 2 tokens
    const tokensByWallet = new Map<string, Set<string>>()
    for (const a of activities) {
      if (!a.tokenId) continue
      if (!tokensByWallet.has(a.walletAddress)) tokensByWallet.set(a.walletAddress, new Set())
      tokensByWallet.get(a.walletAddress)!.add(a.tokenId)
    }
    const walletList = [...tokensByWallet.keys()]
    const edges: { from: string; to: string; kind: string; sharedTokens: number; confidence: number }[] = []
    for (let i = 0; i < walletList.length && edges.length < 120; i++) {
      for (let j = i + 1; j < walletList.length && edges.length < 120; j++) {
        const a = tokensByWallet.get(walletList[i])!
        const b = tokensByWallet.get(walletList[j])!
        let shared = 0
        for (const t of a) if (b.has(t)) shared++
        if (shared >= 2) {
          // confidence: shared tokens count mapped to 0-1 (2 tokens=0.4, 5+=0.9)
          edges.push({
            from: walletList[i], to: walletList[j], kind: 'CO_TRADED',
            sharedTokens: shared,
            confidence: Math.min(0.9, 0.2 + shared * 0.15),
          })
        }
      }
    }

    // per-wallet recent activity for detail panel
    const topAddresses = wallets.slice(0, 20).map(w => w.address.split(':')[1])
    const recentActs = await db.whaleActivity.findMany({
      where: { walletAddress: { in: topAddresses } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    const actTokenIds = [...new Set(recentActs.map(a => a.tokenId).filter((x): x is string => !!x))]
    const actTokens = await db.token.findMany({ where: { id: { in: actTokenIds } }, select: { id: true, symbol: true } })
    const symbolMap = new Map(actTokens.map(t => [t.id, t.symbol]))

    return NextResponse.json({
      wallets,
      walletCount: await db.wallet.count(),
      byClass: await db.wallet.groupBy({ by: ['classification'], _count: { _all: true } }),
      graph: {
        nodes: walletList.slice(0, 80).map(a => ({ id: a })),
        edges,
        note: 'Edges = CO_TRADED relations derived from observed swap history (2+ shared tokens). Funding-source tracing requires archival RPC indexing — labeled DATA UNAVAILABLE. Relations never imply common ownership with certainty; confidence scores shown.',
      },
      recentActivity: recentActs.map(a => ({ ...a, symbol: a.tokenId ? symbolMap.get(a.tokenId) ?? '' : '' })),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
