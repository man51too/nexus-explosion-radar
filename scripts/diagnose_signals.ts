// Diagnostic: run real engines for top-scored tokens, count evidence families
import { PrismaClient } from '@prisma/client'
import { detectVolumeAnomaly } from '../src/lib/nexus/engines/anomaly'
import { detectAccumulation } from '../src/lib/nexus/engines/accumulation'
import { assessLiquidity } from '../src/lib/nexus/engines/liquidity'
import { assessRisk } from '../src/lib/nexus/engines/risk'
import { computeOpportunityScore, type EngineOutputs } from '../src/lib/nexus/engines/scoring'
import { evaluateSignal, type Family } from '../src/lib/nexus/engines/signals'

const p = new PrismaClient()

async function main() {
  const tokens = await p.token.findMany({
    where: { isActive: true, priceUsd: { not: null }, opportunityScore: { gte: 50 } },
    orderBy: { opportunityScore: 'desc' },
    take: 15,
  })
  console.log('top tokens:', tokens.map(t => t.symbol).join(','))

  const ids = tokens.map(t => t.id)
  const snaps = await p.$queryRaw<{ tokenId: string; priceUsd: number | null; volumeH1: number | null; volumeH24: number | null; liquidityUsd: number | null; txnsBuysH1: number | null; txnsSellsH1: number | null; marketCapUsd: number | null; createdAt: Date }[]>`
    SELECT tokenId, priceUsd, volumeH1, volumeH24, liquidityUsd, txnsBuysH1, txnsSellsH1, marketCapUsd, createdAt
    FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY tokenId ORDER BY createdAt DESC) rn
          FROM TokenSnapshot WHERE createdAt > (strftime('%s','now','-8 hours') * 1000))
    WHERE rn <= 24 AND tokenId IN (${ids.join(',')}) ORDER BY tokenId, createdAt DESC`

  const byToken = new Map<string, any[]>()
  for (const r of snaps) {
    const arr = byToken.get(r.tokenId) ?? []
    arr.push({ id: 0, tokenId: r.tokenId, priceUsd: r.priceUsd, volumeH1: r.volumeH1, volumeH24: r.volumeH24, liquidityUsd: r.liquidityUsd, txnsBuysH1: r.txnsBuysH1, txnsSellsH1: r.txnsSellsH1, marketCapUsd: r.marketCapUsd, createdAt: r.createdAt })
    byToken.set(r.tokenId, arr)
  }

  const whaleRows = await p.$queryRaw<{ tokenId: string; side: string; usd: number | null; events: number }[]>`
    SELECT tokenId, side, SUM(amountUsd) usd, COUNT(*) events FROM WhaleActivity
    WHERE tokenId IS NOT NULL AND createdAt > (strftime('%s','now','-1 day') * 1000) GROUP BY tokenId, side`
  const whaleBy = new Map<string, { netUsd: number; buyUsd: number; events: number }>()
  for (const w of whaleRows) {
    const a = whaleBy.get(w.tokenId) ?? { netUsd: 0, buyUsd: 0, events: 0 }
    const usd = Number(w.usd ?? 0)
    if (w.side === 'BUY') { a.buyUsd += usd; a.netUsd += usd } else a.netUsd -= usd
    a.events += Number(w.events)
    whaleBy.set(w.tokenId, a)
  }

  let famHistogram: Record<string, number> = {}
  for (const token of tokens) {
    const snapshots = byToken.get(token.id) ?? []
    const anomaly = detectVolumeAnomaly(token, snapshots)
    const accumulation = detectAccumulation(token, snapshots)
    const liquidity = assessLiquidity(token)
    const whale = whaleBy.get(token.id) ?? { netUsd: 0, buyUsd: 0, events: 0 }
    const derived = assessRisk(token, null, anomaly.washSuspicion)
    const outputs: EngineOutputs = {
      anomaly, accumulation, liquidity,
      risk: { score: derived.score, level: derived.level, flags: [], source: 'derived', coverage: derived.coverage },
      whaleNetFlow24hUsd: whale.events > 0 ? whale.netUsd : null,
      whaleBuyUsd24h: whale.events > 0 ? whale.buyUsd : null,
      whaleSellUsd24h: null, whaleWallets24h: whale.events,
      structureBreakoutScore: token.breakoutProbScore ?? null,
      structureCompressed: false,
      catalystCount48h: 0,
      priceChangeH24: token.priceChangeH24,
      marketMedianChange24h: 2.5,
      smartMoneyConsensusScore: token.smartMoneyScore ?? null,
      smartMoneyWallets: 0, prepumpScore: token.prePumpScore ?? null,
      magnetScore: token.liquidityMagnetScore ?? null,
      tradeabilityScore: token.tradeabilityScore ?? null,
      buyerScore: token.buyerGrowthScore ?? null,
      manipulationScore: token.manipulationScore ?? null,
    }
    const composite = computeOpportunityScore(token, outputs)
    const decision = evaluateSignal(token as any, composite, outputs)
    const fams = (decision.families as Family[]) || []
    console.log(`${token.symbol}: composite=${composite.score} families=[${fams.join('+')}] shouldSignal=${decision.shouldSignal} block=${decision.reasons[0] ?? ''}`)
    for (const f of fams) famHistogram[f] = (famHistogram[f] ?? 0) + 1
    if (!fams.length) {
      // report near-miss family conditions
      console.log(`   near-miss: anomaly=${anomaly.score}/cov=${anomaly.coverage} liq=${liquidity.score} acc=${accumulation.classification} whaleNet=${whale.netUsd} chg=${token.priceChangeH24}`)
    }
  }
  console.log('family histogram:', JSON.stringify(famHistogram))
  await p.$disconnect()
}
main().catch(e => { console.error(e); process.exit(1) })
