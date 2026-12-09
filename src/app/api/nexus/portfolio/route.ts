import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// MANUAL PORTFOLIO ANALYTICS (NEXTGEN PHASE 15)
// User-entered holdings only. No keys, no exchange access, no recommendations.
// Every metric is computed from live DB prices / snapshot history; anything not
// computable is returned as UNKNOWN/UNPRICED — never fabricated.

interface HoldingRow {
  id: number; tokenId: string; symbol: string; quantity: number
  entryPriceUsd: number | null; entryAt: Date | null; note: string | null
}

async function computeAnalytics(holdings: HoldingRow[]) {
  const ids = [...new Set(holdings.map(h => h.tokenId))]
  const tokens = await db.token.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, symbol: true, name: true, chainId: true, sector: true, priceUsd: true,
      priceChangeH24: true, liquidityUsd: true, marketCapUsd: true, riskLevel: true,
      freshnessState: true, dataConfidence: true, supportLevel: true, scanProfile: true,
    },
  })
  const tokenMap = new Map(tokens.map(t => [t.id, t]))

  const rows = holdings.map(h => {
    const t = tokenMap.get(h.tokenId)
    const price = t?.priceUsd ?? null
    const value = price != null ? price * h.quantity : null
    const entryValue = h.entryPriceUsd != null ? h.entryPriceUsd * h.quantity : null
    const pnl = value != null && entryValue != null ? value - entryValue : null
    const pnlPct = entryValue && entryValue > 0 && pnl != null ? (pnl / entryValue) * 100 : null
    return {
      id: h.id, tokenId: h.tokenId, symbol: h.symbol,
      quantity: h.quantity,
      entryPriceUsd: h.entryPriceUsd, entryAt: h.entryAt, note: h.note,
      price: price ?? null, priced: price != null,
      valueUsd: value,
      entryValueUsd: entryValue,
      pnlUsd: pnl, pnlPct,
      chainId: t?.chainId ?? null, sector: t?.sector ?? null,
      riskLevel: t?.riskLevel ?? null, liquidityUsd: t?.liquidityUsd ?? null,
      freshnessState: t?.freshnessState ?? null, dataConfidence: t?.dataConfidence ?? null,
      supportLevel: t?.supportLevel ?? 0, scanProfile: t?.scanProfile ?? null,
    }
  })

  const pricedRows = rows.filter(r => r.valueUsd != null) as (typeof rows)[number][]
  const totalValue = pricedRows.reduce((a, r) => a + (r.valueUsd as number), 0)
  const unpricedCount = rows.length - pricedRows.length

  // exposure by asset / chain / sector (priced portion only — honest coverage note)
  const exposure = (key: (r: (typeof rows)[number]) => string | null) => {
    const m = new Map<string, number>()
    for (const r of pricedRows) {
      const k = key(r)
      if (!k) continue
      m.set(k, (m.get(k) ?? 0) + (r.valueUsd as number))
    }
    return [...m.entries()]
      .map(([k, v]) => ({ key: k, valueUsd: v, pct: totalValue > 0 ? Math.round((v / totalValue) * 1000) / 10 : null }))
      .sort((a, b) => b.valueUsd - a.valueUsd)
  }
  const byAsset = exposure(r => r.tokenId)
  const byChain = exposure(r => r.chainId)
  const bySector = exposure(r => r.sector)

  // concentration: HHI over asset weights + top-3 share
  const weights = byAsset.map(e => (e.pct ?? 0) / 100)
  const hhi = weights.reduce((a, w) => a + w * w, 0)
  const top3Share = weights.slice(0, 3).reduce((a, w) => a + w, 0)

  // portfolio 24h change (weighted by value, priced rows only)
  const wChange = pricedRows.length && totalValue > 0
    ? pricedRows.reduce((a, r) => a + ((r.valueUsd as number) / totalValue) * ((tokenMap.get(r.tokenId)?.priceChangeH24 ?? 0)), 0)
    : null

  // volatility & drawdown inputs from snapshot history (only where history exists)
  const history: { tokenId: string; symbol: string; samples: number; minPrice: number | null; maxPrice: number | null; lastPrice: number | null; firstAt: string | null; lastAt: string | null }[] = []
  for (const id of ids) {
    const snaps = await db.tokenSnapshot.findMany({
      where: { tokenId: id, priceUsd: { not: null } },
      orderBy: { createdAt: 'asc' }, take: 500,
      select: { priceUsd: true, createdAt: true },
    }).catch(() => [])
    const prices = snaps.map(s => s.priceUsd as number)
    history.push({
      tokenId: id, symbol: tokenMap.get(id)?.symbol ?? '',
      samples: snaps.length,
      minPrice: prices.length ? Math.min(...prices) : null,
      maxPrice: prices.length ? Math.max(...prices) : null,
      lastPrice: prices.length ? prices[prices.length - 1] : null,
      firstAt: snaps[0]?.createdAt.toISOString() ?? null,
      lastAt: snaps[snaps.length - 1]?.createdAt.toISOString() ?? null,
    })
  }

  // stress scenarios — arithmetic, clearly-labeled assumptions (no hidden betas)
  const scenarios = [
    { name: 'uniform_-20pct', assumption: 'every holding falls 20% simultaneously (no diversification benefit)', impactPct: -20 },
    { name: 'uniform_-40pct', assumption: 'every holding falls 40% simultaneously (crypto-crash style)', impactPct: -40 },
  ].map(s => ({ ...s, impactUsd: Math.round(totalValue * (s.impactPct / 100)) }))

  // historical worst-observation scenario per holding (from real snapshot history)
  const worstObservation = pricedRows
    .filter(r => history.find(h => h.tokenId === r.tokenId && h.samples >= 3))
    .map(r => {
      const h = history.find(x => x.tokenId === r.tokenId)!
      const cur = r.price as number
      const worst = (h.minPrice as number) / cur - 1 // how far the observed min is below current
      return { tokenId: r.tokenId, symbol: r.symbol, observedMinVsCurrentPct: Math.round(worst * 1000) / 10, impactUsd: Math.round((r.valueUsd as number) * worst) }
    })

  return {
    rows,
    totals: {
      holdings: rows.length, priced: pricedRows.length, unpriced: unpricedCount,
      totalValueUsd: Math.round(totalValue * 100) / 100,
      entryTotalUsd: Math.round(rows.reduce((a, r) => a + (r.entryValueUsd ?? 0), 0) * 100) / 100,
      pnlUsd: Math.round(rows.reduce((a, r) => a + (r.pnlUsd ?? 0), 0) * 100) / 100,
      weightedChange24hPct: wChange != null ? Math.round(wChange * 10) / 10 : null,
    },
    concentration: {
      hhi: Math.round(hhi * 1000) / 1000,
      hhiLabel: hhi > 0.45 ? 'HIGH (single-asset dominated)' : hhi > 0.25 ? 'MODERATE' : 'DIVERSIFIED',
      top3SharePct: Math.round(top3Share * 1000) / 10,
      largestPositionPct: byAsset[0]?.pct ?? null,
    },
    exposure: { byAsset: byAsset.slice(0, 20), byChain, bySector },
    history,
    scenarios,
    worstObservation,
    methodology: {
      pricing: 'quantity × live Token.priceUsd; holdings with no price are excluded from value metrics and counted as UNPRICED',
      hhi: 'Herfindahl-Hirschman Index over value weights (0 = fully diversified, 1 = single asset)',
      scenarios: 'arithmetic shocks with explicit assumptions; worst-observation uses each holding real snapshot min vs current price (min 3 samples)',
      disclaimer: 'analytical tool only — not financial advice, no profit guarantee, no live trading',
    },
  }
}

export async function GET() {
  try {
    const holdings = await db.manualHolding.findMany({ orderBy: { createdAt: 'asc' } })
    const analytics = holdings.length ? await computeAnalytics(holdings) : null
    return NextResponse.json({ holdings: analytics?.rows ?? [], analytics, generatedAt: new Date().toISOString() })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as { tokenId?: string; quantity?: number; entryPriceUsd?: number | null; note?: string | null; entryAt?: string | null }
    if (!body.tokenId || typeof body.quantity !== 'number' || !isFinite(body.quantity) || body.quantity <= 0) {
      return NextResponse.json({ error: 'tokenId and positive quantity are required' }, { status: 400 })
    }
    const token = await db.token.findUnique({ where: { id: body.tokenId }, select: { id: true, symbol: true } })
    if (!token) return NextResponse.json({ error: 'unknown tokenId — use an asset id from the universe (e.g. solana:<mint>)' }, { status: 404 })
    const holding = await db.manualHolding.create({
      data: {
        tokenId: token.id, symbol: token.symbol, quantity: body.quantity,
        entryPriceUsd: body.entryPriceUsd != null && isFinite(body.entryPriceUsd) ? body.entryPriceUsd : null,
        entryAt: body.entryAt ? new Date(body.entryAt) : null,
        note: body.note?.slice(0, 500) ?? null,
      },
    })
    return NextResponse.json({ holding })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = parseInt(req.nextUrl.searchParams.get('id') ?? '')
    if (!isFinite(id)) return NextResponse.json({ error: 'numeric id required' }, { status: 400 })
    await db.manualHolding.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
