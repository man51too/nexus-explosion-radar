import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'

export const dynamic = 'force-dynamic'

// ADVANCED SCREENER (SECTION 11) — 100% server-side filtering + pagination.
// The full asset universe is NEVER loaded into the browser.

const SORTABLE: Record<string, Prisma.TokenOrderByWithRelationInput> = {
  opportunityScore: { opportunityScore: 'desc' },
  prePumpScore: { prePumpScore: 'desc' },
  smartMoneyScore: { smartMoneyScore: 'desc' },
  whalePressureScore: { whalePressureScore: 'desc' },
  buyerGrowthScore: { buyerGrowthScore: 'desc' },
  anomalyScore: { anomalyScore: 'desc' },
  accumulationScore: { accumulationScore: 'desc' },
  breakoutProbScore: { breakoutProbScore: 'desc' },
  squeezeScore: { squeezeScore: 'desc' },
  liquidityMagnetScore: { liquidityMagnetScore: 'desc' },
  volume: { volumeH24: 'desc' },
  liquidity: { liquidityUsd: 'desc' },
  marketCap: { marketCapUsd: 'desc' },
  cgRank: { cgRank: 'asc' },
  priceChange: { priceChangeH24: 'desc' },
  change1h: { priceChangeH1: 'desc' },
  risk: { riskScore: 'desc' },
  manipulation: { manipulationScore: 'desc' },
  confidence: { confidence: 'desc' },
  dataConfidence: { dataConfidence: 'desc' },
  newest: { firstSeenAt: 'desc' },
  support: { supportLevel: 'desc' },
}

export const BUILTIN_VIEWS: Record<string, { label: string; params: Record<string, string> }> = {
  highestOpportunity: { label: 'Highest Early Opportunity', params: { sort: 'opportunityScore', minScore: '50', risk: 'exclude-critical' } },
  smartMoney: { label: 'Smart Money Accumulation', params: { sort: 'smartMoneyScore', minSmartMoney: '50' } },
  whaleBuying: { label: 'Whale Buying', params: { sort: 'whalePressureScore', minWhale: '50' } },
  newLiquidity: { label: 'New Tokens with Improving Liquidity', params: { view: 'new', sort: 'liquidity', minLiq: '10000' } },
  volumeAnomalies: { label: 'Volume Anomalies', params: { sort: 'anomalyScore', minAnomaly: '45' } },
  breakout: { label: 'Breakout Candidates', params: { sort: 'breakoutProbScore', minBreakout: '50' } },
  squeeze: { label: 'Short-Squeeze Candidates', params: { sort: 'squeezeScore', minSqueeze: '50' } },
  highRisk: { label: 'High-Risk Tokens', params: { sort: 'manipulation', risk: 'critical-only' } },
  lowConfidence: { label: 'Low-Confidence Assets', params: { sort: 'dataConfidence', maxDataConfidence: '40' } },
  newlyListed: { label: 'Newly Listed Assets', params: { view: 'new', sort: 'newest' } },
  watchlist: { label: 'Watchlist Opportunities', params: { view: 'watchlist', sort: 'opportunityScore' } },
  deepLiquid: { label: 'Deep-Liquid Majors', params: { sort: 'liquidity', minLiq: '1000000', tiers: 'A,B' } },
}

const TOKEN_FIELDS = {
  id: true, symbol: true, name: true, chainId: true, logoUrl: true, assetType: true,
  priceUsd: true, priceChangeH1: true, priceChangeH6: true, priceChangeH24: true,
  volumeH24: true, volumeH1: true, liquidityUsd: true, marketCapUsd: true, fdvUsd: true, cgRank: true,
  txnsBuysH24: true, txnsSellsH24: true,
  anomalyScore: true, accumulationScore: true, prePumpScore: true, smartMoneyScore: true,
  whalePressureScore: true, buyerGrowthScore: true, squeezeScore: true, breakoutProbScore: true,
  liquidityMagnetScore: true, tradeabilityScore: true, manipulationScore: true,
  riskScore: true, riskLevel: true, opportunityScore: true, confidence: true,
  dataConfidence: true, dataCoverage: true, supportLevel: true, tier: true,
  freshnessState: true, availability: true, verificationStatus: true,
  sourcesAgree: true, priceConflictPct: true, coingeckoId: true, discoverySource: true,
  primaryPairDex: true, primaryPairUrl: true, primaryPairAddr: true,
  pairCreatedAt: true, firstSeenAt: true, firstMarketAt: true, lastUpdated: true, lastSeenAt: true,
  isNew: true, nextScanAt: true, lastScanAt: true,
} as const

function buildWhere(sp: URLSearchParams): Prisma.TokenWhereInput {
  const where: Prisma.TokenWhereInput = {}
  const view = sp.get('view') || ''
  const q = sp.get('q') || ''
  const chains = (sp.get('chains') || '').split(',').filter(Boolean)
  const tiers = (sp.get('tiers') || '').split(',').filter(Boolean)
  const supportLevels = (sp.get('supportLevels') || '').split(',').filter(Boolean).map(Number).filter(n => !isNaN(n))
  const freshness = (sp.get('freshness') || '').split(',').filter(Boolean)
  const availability = (sp.get('availability') || '').split(',').filter(Boolean)
  const assetTypes = (sp.get('assetTypes') || '').split(',').filter(Boolean)
  const num = (k: string): number | null => { const v = parseFloat(sp.get(k) || ''); return isFinite(v) ? v : null }
  const minLiq = num('minLiq'), maxLiq = num('maxLiq')
  const minVol = num('minVol'), maxVol = num('maxVol')
  const minMcap = num('minMcap'), maxMcap = num('maxMcap')
  const minPrice = num('minPrice'), maxPrice = num('maxPrice')
  const minScore = num('minScore')
  const minAgeH = num('minAgeH'), maxAgeH = num('maxAgeH')
  const minSmartMoney = num('minSmartMoney'), minWhale = num('minWhale'), minAnomaly = num('minAnomaly')
  const minBreakout = num('minBreakout'), minSqueeze = num('minSqueeze')
  const minConfidence = num('minConfidence'), maxDataConfidence = num('maxDataConfidence')
  const minDataConfidence = num('minDataConfidence')
  const minSupport = num('minSupport')

  if (q) {
    where.OR = [
      { symbol: { contains: q.toUpperCase() } },
      { name: { contains: q } },
      { address: { contains: q } },
      { coingeckoId: { contains: q.toLowerCase() } },
    ]
  }
  if (chains.length) where.chainId = { in: chains }
  if (tiers.length) where.tier = { in: tiers }
  if (supportLevels.length) where.supportLevel = { in: supportLevels }
  if (freshness.length) where.freshnessState = { in: freshness }
  if (availability.length) where.availability = { in: availability }
  if (assetTypes.length) where.assetType = { in: assetTypes }
  if (minLiq != null || maxLiq != null) where.liquidityUsd = { ...(minLiq != null ? { gte: minLiq } : {}), ...(maxLiq != null ? { lte: maxLiq } : {}) }
  if (minVol != null || maxVol != null) where.volumeH24 = { ...(minVol != null ? { gte: minVol } : {}), ...(maxVol != null ? { lte: maxVol } : {}) }
  if (minMcap != null || maxMcap != null) where.marketCapUsd = { ...(minMcap != null ? { gte: minMcap } : {}), ...(maxMcap != null ? { lte: maxMcap } : {}) }
  if (minPrice != null || maxPrice != null) where.priceUsd = { ...(minPrice != null ? { gte: minPrice } : {}), ...(maxPrice != null ? { lte: maxPrice } : {}) }
  if (minScore != null) where.opportunityScore = { gte: minScore }
  if (minSmartMoney != null) where.smartMoneyScore = { gte: minSmartMoney }
  if (minWhale != null) where.whalePressureScore = { gte: minWhale }
  if (minAnomaly != null) where.anomalyScore = { gte: minAnomaly }
  if (minBreakout != null) where.breakoutProbScore = { gte: minBreakout }
  if (minSqueeze != null) where.squeezeScore = { gte: minSqueeze }
  if (minConfidence != null) where.confidence = { gte: minConfidence }
  if (minDataConfidence != null) where.dataConfidence = { gte: minDataConfidence }
  if (maxDataConfidence != null) where.dataConfidence = { lte: maxDataConfidence }
  if (minSupport != null) where.supportLevel = { gte: minSupport }
  if (minAgeH != null || maxAgeH != null) {
    const now = Date.now()
    const earliest = maxAgeH != null ? new Date(now - maxAgeH * 3.6e6) : undefined
    const latest = minAgeH != null ? new Date(now - minAgeH * 3.6e6) : undefined
    where.firstSeenAt = { ...(earliest ? { gte: earliest } : {}), ...(latest ? { lte: latest } : {}) }
  }
  if (view === 'new') where.isNew = true
  const risk = sp.get('risk') || ''
  if (risk === 'exclude-critical') where.riskLevel = { not: 'critical' }
  else if (risk === 'safe') where.riskLevel = { in: ['low', 'medium'] }
  else if (risk === 'critical-only') where.riskLevel = { in: ['high', 'critical'] }
  return where
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    // saved views listing (separate from the paginated token query)
    if (sp.get('listViews') === '1') {
      const views = await db.savedView.findMany({ where: { kind: 'screener' }, orderBy: { updatedAt: 'desc' }, take: 50 })
      return NextResponse.json({ view: views.map(v => ({ id: v.id, name: v.name, configJson: v.configJson })) })
    }
    // built-in preset expansion (fills missing params)
    const viewKey = sp.get('preset') || ''
    if (viewKey && BUILTIN_VIEWS[viewKey]) {
      for (const [k, v] of Object.entries(BUILTIN_VIEWS[viewKey].params)) {
        if (!sp.get(k)) sp.set(k, v)
      }
    }
    let idFilter: string[] | null = null
    if (sp.get('view') === 'watchlist') {
      const items = await db.watchItem.findMany({ select: { tokenId: true } })
      idFilter = items.map(i => i.tokenId)
    }
    const where = buildWhere(sp)
    if (idFilter) where.id = { in: idFilter.length ? idFilter : ['__none__'] }

    const sort = sp.get('sort') || 'opportunityScore'
    const orderBy = SORTABLE[sort] ?? SORTABLE.opportunityScore
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(100, Math.max(10, parseInt(sp.get('pageSize') || '50')))
    const includeUnavailable = sp.get('includeUnavailable') === '1'

    const finalWhere: Prisma.TokenWhereInput = includeUnavailable
      ? where
      : { AND: [{ availability: { not: 'ARCHIVED' } }, where] }

    const t0 = Date.now()
    const [total, tokens] = await Promise.all([
      db.token.count({ where: finalWhere }),
      db.token.findMany({
        where: finalWhere,
        orderBy: [orderBy, { volumeH24: 'desc' }],
        take: pageSize,
        skip: page * pageSize,
        select: TOKEN_FIELDS,
      }),
    ])
    const durationMs = Date.now() - t0
    const now = Date.now()
    return NextResponse.json({
      total, page, pageSize, durationMs,
      tokens: tokens.map(t => ({
        ...t,
        ageHours: Math.round((now - t.firstSeenAt.getTime()) / 3.6e6),
        dataStatus: t.freshnessState ?? (now - t.lastUpdated.getTime() > 120 * 60_000 ? 'STALE_DATA' : 'LIVE'),
      })),
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

// ---- saved views CRUD ----
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    if (body.action === 'saveView') {
      if (!body.name || !body.config) return NextResponse.json({ error: 'name and config required' }, { status: 400 })
      const view = await db.savedView.create({ data: { name: String(body.name).slice(0, 100), kind: 'screener', configJson: JSON.stringify(body.config) } })
      return NextResponse.json({ view })
    }
    if (body.action === 'deleteView') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      await db.savedView.delete({ where: { id: body.id } })
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
