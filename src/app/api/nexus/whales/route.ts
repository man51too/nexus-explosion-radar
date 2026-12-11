import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const hours = Math.min(168, parseFloat(sp.get('hours') || '24'))
    const minUsd = parseFloat(sp.get('minUsd') || '0')
    const since = new Date(Date.now() - hours * 3.6e6)

    const activities = await db.whaleActivity.findMany({
      where: { createdAt: { gte: since }, ...(minUsd > 0 ? { amountUsd: { gte: minUsd } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 150,
    })

    const tokenIds = [...new Set(activities.map(a => a.tokenId).filter((x): x is string => !!x))]
    const tokens = await db.token.findMany({
      where: { id: { in: tokenIds } },
      select: { id: true, symbol: true, name: true, logoUrl: true, chainId: true, priceUsd: true, priceChangeH24: true },
    })
    const tokenMap = new Map(tokens.map(t => [t.id, t]))

    // aggregate flows per token (24h)
    const flows = await db.whaleActivity.groupBy({
      by: ['tokenId'],
      where: { createdAt: { gte: new Date(Date.now() - 24 * 3.6e6) } },
      _sum: { amountUsd: true },
    })

    // wallets with biggest net flow
    const wallets = await db.wallet.findMany({ orderBy: { netUsd: 'desc' }, take: 30 })

    const coverage = {
      chainsWithRealRpcTracking: ['ethereum', 'bsc', 'base', 'arbitrum', 'polygon', 'avalanche', 'optimism'],
      note: 'Whale swaps detected via public EVM RPC logs (Uniswap V2/V3 Swap events) — real on-chain data. Solana whale flows shown as proxies from DEX aggregates until Solana tx indexing is added.',
      totalTracked: await db.whaleActivity.count(),
    }

    return NextResponse.json({
      activities: activities.map(a => ({ ...a, token: a.tokenId ? tokenMap.get(a.tokenId) ?? null : null })),
      flows: flows.map(f => ({ tokenId: f.tokenId, netUsd: f._sum.amountUsd ?? 0, token: tokenMap.get(f.tokenId ?? '') ?? null })).filter(x => x.tokenId),
      wallets,
      coverage,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
