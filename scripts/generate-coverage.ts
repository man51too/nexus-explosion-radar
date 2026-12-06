// GLOBAL_ASSET_COVERAGE.md generator — every number is queried from the live DB.
// Run: bun run scripts/generate-coverage.ts

import { db } from '../src/lib/db'
import { writeFileSync } from 'fs'

async function main() {
  const now = Date.now()
  const fresh = (mins: number) => new Date(now - mins * 60_000)

  const [total, byChain, bySupport, byTier, byFreshness, byAvailability, byAssetType, byVerification,
    marketsByType, marketsTotal, linkedMarkets, exchanges, chainRows, sources,
    withHistoryRows, withOhlcv, withSecurity, withWhale, withScores, withValidatedForecasts,
    livePrices, stalePrices, watchlisted, assetLinks, discoveryEvents, pairs, dupSymbols,
    cgDiscovered, dexDiscovered, nativeAssets] = await Promise.all([
    db.token.count(),
    db.token.groupBy({ by: ['chainId'], _count: { _all: true }, orderBy: { _count: { chainId: 'desc' } } }),
    db.token.groupBy({ by: ['supportLevel'], _count: { _all: true }, orderBy: { supportLevel: 'asc' } }),
    db.token.groupBy({ by: ['tier'], _count: { _all: true }, orderBy: { tier: 'asc' } }),
    db.token.groupBy({ by: ['freshnessState'], _count: { _all: true } }),
    db.token.groupBy({ by: ['availability'], _count: { _all: true } }),
    db.token.groupBy({ by: ['assetType'], _count: { _all: true } }),
    db.token.groupBy({ by: ['verificationStatus'], _count: { _all: true } }),
    db.market.groupBy({ by: ['marketType'], _count: { _all: true } }),
    db.market.count(),
    db.market.count({ where: { baseTokenId: { not: null } } }),
    db.exchange.findMany(),
    db.chain.findMany({ where: { isTracked: true }, select: { id: true, name: true, healthScore: true, rpcStatus: true } }),
    db.apiSource.findMany({ select: { id: true, status: true, lastSuccessAt: true } }),
    db.tokenSnapshot.findMany({ distinct: ['tokenId'], select: { tokenId: true } }),
    db.ohlcvCache.findMany({ distinct: ['chainId', 'pairAddress'], select: { chainId: true, pairAddress: true } }),
    db.securityAssessment.findMany({ distinct: ['tokenId'], where: { createdAt: { gte: fresh(72 * 60) } }, select: { tokenId: true } }),
    db.whaleActivity.findMany({ distinct: ['tokenId'], where: { tokenId: { not: null } }, select: { tokenId: true } }),
    db.token.count({ where: { opportunityScore: { not: null } } }),
    db.forecast.findMany({ distinct: ['tokenId'], where: { status: { not: 'PENDING' } }, select: { tokenId: true } }),
    db.token.count({ where: { lastUpdated: { gte: fresh(30) } } }),
    db.token.count({ where: { lastUpdated: { lte: fresh(120) }, priceUsd: { not: null } } }),
    db.watchItem.count(),
    db.assetLink.groupBy({ by: ['kind'], _count: { _all: true } }),
    db.discoveryEvent.groupBy({ by: ['kind'], where: { detectedAt: { gte: fresh(24 * 60) } }, _count: { _all: true } }),
    db.pair.count(),
    db.token.groupBy({ by: ['symbol'], having: { symbol: { _count: { gt: 1 } } } }),
    db.token.count({ where: { discoverySource: { contains: 'coingecko' } } }),
    db.token.count({ where: { OR: [{ discoverySource: 'dexscreener' }, { discoverySource: null }] } }),
    db.token.count({ where: { assetType: 'NATIVE' } }),
  ])

  const fmt = (n: number) => n.toLocaleString('en-US')
  const SL_LABELS: Record<number, string> = {
    0: 'Discovered, identity unverified', 1: 'Metadata available', 2: 'Market data available',
    3: 'Historical OHLCV/snapshots', 4: 'Liquidity + trade activity', 5: 'On-chain / wallet intelligence',
    6: 'Fully analyzed with validated signals',
  }
  const TIER_LABELS: Record<string, string> = {
    A: 'High-liquidity', B: 'Established mid-cap', C: 'Small-cap', D: 'Low-cap / emerging',
    E: 'Newly discovered (<24h)', F: 'High-risk / suspicious', G: 'User watchlist', H: 'Unusual activity', I: 'Insufficient data',
  }

  const lines: string[] = []
  lines.push('# GLOBAL_ASSET_COVERAGE.md — Measured Asset Coverage Report')
  lines.push('')
  lines.push(`**Generated:** ${new Date().toISOString()} · **Generator:** \`bun run scripts/generate-coverage.ts\` (reads the live SQLite database — no number in this file is hand-written)`)
  lines.push('')
  lines.push('## 1. Canonical assets')
  lines.push('')
  lines.push(`- **Total canonical assets:** ${fmt(total)}`)
  lines.push(`- Discovered via CoinGecko universe (contract metadata): ${fmt(cgDiscovered)}`)
  lines.push(`- Discovered via DEX Screener (live DEX activity): ${fmt(dexDiscovered)}`)
  lines.push(`- Native chain assets registered: ${fmt(nativeAssets)}`)
  lines.push(`- Distinct symbols shared by multiple assets (explicit cross-chain duplicates, never merged): ${fmt(dupSymbols.length)}`)
  lines.push(`- Asset links: ${assetLinks.map(l => `${l.kind} ${fmt(l._count._all)}`).join(' · ') || 'none yet'}`)
  lines.push('')
  lines.push('## 2. Assets by chain (top 20)')
  lines.push('')
  lines.push('| Chain | Assets |')
  lines.push('|---|---|')
  for (const c of byChain.slice(0, 20)) lines.push(`| ${c.chainId} | ${fmt(c._count._all)} |`)
  lines.push('')
  lines.push(`Tracked chain registry: ${chainRows.length} chains with active pipelines. Chain health: ${chainRows.map(c => `${c.name} ${c.healthScore ?? '—'} (${c.rpcStatus ?? '—'})`).join(' · ')}`)
  lines.push('')
  lines.push('## 3. Assets by support level (the honest ladder)')
  lines.push('')
  lines.push('| Level | Meaning | Assets |')
  lines.push('|---|---|---|')
  for (const s of bySupport) lines.push(`| L${s.supportLevel} | ${SL_LABELS[s.supportLevel] ?? '—'} | ${fmt(s._count._all)} |`)
  lines.push('')
  lines.push('**Support-level rollups (what "supported" actually means here):**')
  lines.push(`- Identity verified (L1+): ${fmt(bySupport.filter(s => s.supportLevel >= 1).reduce((a, b) => a + b._count._all, 0))}`)
  lines.push(`- Live market data (L2+): ${fmt(bySupport.filter(s => s.supportLevel >= 2).reduce((a, b) => a + b._count._all, 0))}`)
  lines.push(`- Historical data (L3+): ${fmt(bySupport.filter(s => s.supportLevel >= 3).reduce((a, b) => a + b._count._all, 0))}`)
  lines.push(`- Liquidity & trade activity analysis (L4+): ${fmt(bySupport.filter(s => s.supportLevel >= 4).reduce((a, b) => a + b._count._all, 0))}`)
  lines.push(`- Wallet / smart-money intelligence (L5+): ${fmt(bySupport.filter(s => s.supportLevel >= 5).reduce((a, b) => a + b._count._all, 0))}`)
  lines.push(`- Fully analyzed with validated signals (L6): ${fmt(bySupport.find(s => s.supportLevel === 6)?._count._all ?? 0)}`)
  lines.push('')
  lines.push('## 4. Assets by monitoring tier')
  lines.push('')
  lines.push('| Tier | Meaning | Assets |')
  lines.push('|---|---|---|')
  for (const t of byTier) lines.push(`| ${t.tier ?? '—'} | ${t.tier ? TIER_LABELS[t.tier] : 'not yet assigned'} | ${fmt(t._count._all)} |`)
  lines.push('')
  lines.push('## 5. Data freshness (measured at generation time)')
  lines.push('')
  for (const f of byFreshness) lines.push(`- ${f.freshnessState ?? 'UNKNOWN'}: ${fmt(f._count._all)}`)
  lines.push(`- Prices updated in the last 30 min: ${fmt(livePrices)} · older than 2h (with price): ${fmt(stalePrices)}`)
  lines.push('')
  lines.push('## 6. Availability & identity')
  lines.push('')
  for (const a of byAvailability) lines.push(`- ${a.availability}: ${fmt(a._count._all)}`)
  for (const v of byVerification) lines.push(`- verification ${v.verificationStatus}: ${fmt(v._count._all)}`)
  for (const at of byAssetType) lines.push(`- assetType ${at.assetType ?? 'UNSET'}: ${fmt(at._count._all)}`)
  lines.push(`- Watchlisted: ${fmt(watchlisted)}`)
  lines.push('')
  lines.push('## 7. Markets & exchanges')
  lines.push('')
  lines.push(`- **Markets registered:** ${fmt(marketsTotal)} (${marketsByType.map(m => `${m.marketType} ${fmt(m._count._all)}`).join(' · ')})`)
  lines.push(`- Markets linked to a canonical asset (verified identity): ${fmt(linkedMarkets)} (${(marketsTotal ? (linkedMarkets / marketsTotal * 100).toFixed(1) : '0')}%) — the rest are deliberately unlinked ambiguous symbols`)
  lines.push(`- DEX pools tracked: ${fmt(pairs)}`)
  lines.push('')
  lines.push('| Exchange | Type | Status | Markets |')
  lines.push('|---|---|---|---|')
  for (const e of exchanges) lines.push(`| ${e.name} | ${e.marketType} | ${e.status} | ${fmt(e.marketsCount)} |`)
  lines.push('')
  lines.push('## 8. Intelligence coverage')
  lines.push('')
  lines.push(`- Assets with snapshot history: ${fmt(withHistoryRows.length)}`)
  lines.push(`- Assets with OHLCV candles: ${fmt(withOhlcv.length)}`)
  lines.push(`- Assets with security analysis (last 72h): ${fmt(withSecurity.length)}`)
  lines.push(`- Assets with observed whale activity: ${fmt(withWhale.length)}`)
  lines.push(`- Assets with computed scores: ${fmt(withScores)}`)
  lines.push(`- Assets with evaluated (non-pending) forecasts: ${fmt(withValidatedForecasts.length)}`)
  lines.push('')
  lines.push('## 9. Data-source coverage')
  lines.push('')
  lines.push('| Source | Status | Last success |')
  lines.push('|---|---|---|')
  for (const s of sources) lines.push(`| ${s.id} | ${s.status} | ${s.lastSuccessAt ? new Date(s.lastSuccessAt).toISOString() : 'never'} |`)
  lines.push('')
  lines.push('## 10. Discovery activity (last 24h)')
  lines.push('')
  if (discoveryEvents.length) {
    for (const d of discoveryEvents) lines.push(`- ${d.kind}: ${fmt(d._count._all)}`)
  } else {
    lines.push('- no discovery events in the last 24h')
  }
  lines.push('')
  lines.push('## 11. Known limitations')
  lines.push('')
  lines.push('- CoinGecko universe assets (L1) have metadata but no per-asset polling; market data arrives via the top-2000 markets rotation (8 pages × 250, one page per discovery cycle).')
  lines.push('- Public EVM RPC whale scanning is DEGRADED on some chains — L5 coverage depends on RPC health and accumulated history.')
  lines.push('- Derivatives coverage is OKX-only; Binance is spot-only.')
  lines.push('- Freshness states are recomputed every 2 minutes; a state shown here reflects the last cycle.')
  lines.push('- Snapshot retention is 72h; OHLCV caches hold the latest 240 1h candles per pair.')

  writeFileSync('GLOBAL_ASSET_COVERAGE.md', lines.join('\n') + '\n')
  console.log(`GLOBAL_ASSET_COVERAGE.md written (${lines.length} lines, ${fmt(total)} assets measured)`)
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1) })
