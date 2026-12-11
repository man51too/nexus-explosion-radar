// SHADOW SCORING ENGINE (Round 6) — applies the walk-forward-validated winning
// weight vector from the Weight Lab (engines/weights.ts) as a PARALLEL,
// advisory score over the LIVE scored-asset field. This is the last step
// before any real production weight change: both engines run side-by-side on
// the same tokens so divergence can be observed for days with zero risk.
//
// Method (identical math to the production engine):
//   - Each token's stored scoreBreakdown (engines/scoring.ts output) holds the
//     exact component values the production score was computed from.
//   - The shadow score re-runs the SAME coverage-aware renormalization with the
//     alternative weight vector — a pure counterfactual weight remix, no
//     re-fetching, no randomness, fully reproducible.
//
// Honesty constraints:
//   - Advisory only: NEVER mutates NEXUS.weightsV2 or any gate.
//   - Tokens whose surviving components are all zero-weighted get shadow=null
//     (excluded, counted as unscoreable — no silent zeros).
//   - A compact JSONL history (db/shadow-history.jsonl, >= 15 min apart) lets
//     the two engines be compared over time; history rows are raw facts only.

import { db } from '@/lib/db'
import { NEXUS } from '../config'
import { computeWeightLab, type WalkForwardReport } from './weights'

// ============ types ============

export interface ShadowTokenRow {
  tokenId: string
  symbol: string
  name: string
  chainId: string
  address: string
  logoUrl: string | null
  production: number
  shadow: number | null
  delta: number | null
  confidence: number
  coverage: number
  dataAgeMin: number | null
  gainedComponent: string | null // component gaining the most relative weight
  lostComponent: string | null
}

export interface ShadowBucket { label: string; from: number; to: number | null; n: number }

export interface ShadowHistoryRow {
  ts: string
  n: number
  avgProduction: number | null
  avgShadow: number | null
  ups: number
  downs: number
  jaccardTop50: number | null
  winnerLabel: string | null
  verdict: string | null
  // walk-forward evidence carried with each snapshot (null on legacy rows)
  trainHit?: number | null
  testHit?: number | null
  deltaVsBaselineTest?: number | null
}

// ---- Round 8: divergence report — the explicit decision step for/against V2 ----

export interface ShadowVerdictEvolutionRow {
  ts: string
  verdict: string | null
  winnerLabel: string | null
  trainHit: number | null
  testHit: number | null
  deltaVsBaselineTest: number | null
}

export interface ShadowDivergence {
  historyDepth: {
    rows: number
    spanHours: number | null
    dbRows: number
    jsonlMergedRows: number
    note: string
  }
  verdictEvolution: ShadowVerdictEvolutionRow[]
  stability: {
    upsMean: number | null
    upsStd: number | null
    upsMin: number | null
    upsMax: number | null
    jaccardFirst: number | null
    jaccardLast: number | null
    jaccardMax: number | null
    avgShadowDriftPerDay: number | null
    avgProductionDriftPerDay: number | null
  }
  decision: {
    recommendation: 'HOLD_WEIGHTS' | 'REVIEW_CANDIDATE' | 'INSUFFICIENT_DATA'
    reasons: string[]
    note: string
  }
}

export interface ShadowReport {
  generatedAt: string
  winner: {
    label: string
    multipliers: Record<string, number> // family -> multiplier (Weight Lab grid space)
    shadowWeights: Record<string, number> // component code -> absolute shadow weight
    productionWeights: Record<string, number> // component code -> production weight
    walkForward: WalkForwardReport | null
  } | null
  field: {
    scoredAssets: number
    shadowScoreable: number
    shadowNull: number // all surviving weights zero (e.g. only LIQUIDITY covered)
    avgProduction: number | null
    avgShadow: number | null
    aboveGateProduction: number
    aboveGateShadow: number
  }
  crossings: {
    gate: number
    ups: number // production < gate <= shadow — shadow would surface these
    downs: number // production >= gate > shadow — shadow would demote these
    upRows: ShadowTokenRow[]
    downRows: ShadowTokenRow[]
  }
  deltaDistribution: ShadowBucket[]
  agreement: { jaccardTop50: number | null; overlapTop50: number; note: string }
  history: ShadowHistoryRow[]
  divergence: ShadowDivergence
  provenance: { sources: string[]; methodology: string; note: string }
}

// ============ mapping tables ============

// Weight Lab grid multipliers use evidence-FAMILY names; scoreBreakdown uses
// component CODES. This is the same family->component mapping the Weight Lab
// uses for weights (FAMILY_WEIGHT_OF), expressed on component codes.
const FAMILY_TO_CODE: Record<string, string> = {
  LIQUIDITY: 'LIQUIDITY',
  ACCUMULATION: 'CAPITAL_FLOW',
  VOLUME_ANOMALY: 'VOLUME_BUYER',
  STRUCTURE: 'STRUCTURE',
  CATALYST: 'CATALYST',
  WHALE_FLOW: 'WHALE',
}

const CODE_TO_WEIGHT: Record<string, keyof typeof NEXUS.weightsV2> = {
  SMART_MONEY: 'smartMoney',
  WHALE: 'whale',
  LIQUIDITY: 'liquidity',
  VOLUME_BUYER: 'volumeBuyer',
  CAPITAL_FLOW: 'capitalFlow',
  STRUCTURE: 'structure',
  QUALITY: 'quality',
  CATALYST: 'catalyst',
  RS: 'relativeStrength',
}

const SHADOW_CACHE_MS = 10 * 60_000
let shadowCache: { at: number; report: ShadowReport } | null = null

const HISTORY_PATH = 'db/shadow-history.jsonl'
const HISTORY_MIN_GAP_MS = 15 * 60_000
const HISTORY_MAX_ROWS = 400

// ============ history (durable DB row + JSONL cache, best-effort) ============
// Round 8: the JSONL cache lost rows across sandbox/dev-server restarts while
// SQLite persisted through the same restarts. The DB (ShadowHistoryRow) is now
// the source of truth; surviving JSONL rows are merged (deduped by ISO ts) so
// no surviving fact is dropped. All failures are best-effort and never break
// the shadow API.

function toRow(r: {
  ts: Date
  n: number
  avgProduction: number | null
  avgShadow: number | null
  ups: number
  downs: number
  jaccardTop50: number | null
  winnerLabel: string | null
  verdict: string | null
  trainHit: number | null
  testHit: number | null
  deltaVsBaselineTest: number | null
}): ShadowHistoryRow {
  return {
    ts: r.ts.toISOString(),
    n: r.n,
    avgProduction: r.avgProduction,
    avgShadow: r.avgShadow,
    ups: r.ups,
    downs: r.downs,
    jaccardTop50: r.jaccardTop50,
    winnerLabel: r.winnerLabel,
    verdict: r.verdict,
    trainHit: r.trainHit,
    testHit: r.testHit,
    deltaVsBaselineTest: r.deltaVsBaselineTest,
  }
}

async function readHistory(): Promise<{ rows: ShadowHistoryRow[]; dbCount: number; jsonlMerged: number }> {
  const byTs = new Map<string, ShadowHistoryRow>()
  let dbCount = 0
  try {
    const dbRows = await db.shadowHistoryRow.findMany({
      orderBy: { ts: 'asc' },
      take: HISTORY_MAX_ROWS,
    })
    for (const r of dbRows) {
      byTs.set(r.ts.toISOString(), toRow(r))
      dbCount++
    }
  } catch { /* DB history unavailable — JSONL merge still applies below */ }
  try {
    const fs = await import('fs')
    if (fs.existsSync(HISTORY_PATH)) {
      const raw = fs.readFileSync(HISTORY_PATH, 'utf8')
      for (const line of raw.split('\n')) {
        const s = line.trim()
        if (!s) continue
        try {
          const j = JSON.parse(s) as ShadowHistoryRow
          if (j?.ts && !byTs.has(j.ts)) byTs.set(j.ts, j) // JSONL-only survivor (e.g. written before the durable table)
        } catch { /* skip corrupt line */ }
      }
    }
  } catch { /* cache read is best-effort */ }
  const rows = [...byTs.values()]
    .sort((a, b) => a.ts.localeCompare(b.ts))
    .slice(-HISTORY_MAX_ROWS)
  return { rows, dbCount, jsonlMerged: Math.max(0, rows.length - dbCount) }
}

async function appendHistory(row: ShadowHistoryRow): Promise<void> {
  const hist = await readHistory().catch(() => ({ rows: [] as ShadowHistoryRow[], dbCount: 0, jsonlMerged: 0 }))
  const last = hist.rows.length ? hist.rows[hist.rows.length - 1] : null
  if (last && Date.now() - new Date(last.ts).getTime() < HISTORY_MIN_GAP_MS) return // rate-limit
  // 1) durable write (source of truth)
  try {
    await db.shadowHistoryRow.upsert({
      where: { ts: new Date(row.ts) },
      create: {
        ts: new Date(row.ts),
        n: row.n,
        avgProduction: row.avgProduction,
        avgShadow: row.avgShadow,
        ups: row.ups,
        downs: row.downs,
        jaccardTop50: row.jaccardTop50,
        winnerLabel: row.winnerLabel,
        verdict: row.verdict,
        trainHit: row.trainHit ?? null,
        testHit: row.testHit ?? null,
        deltaVsBaselineTest: row.deltaVsBaselineTest ?? null,
      },
      update: {
        n: row.n,
        avgProduction: row.avgProduction,
        avgShadow: row.avgShadow,
        ups: row.ups,
        downs: row.downs,
        jaccardTop50: row.jaccardTop50,
        winnerLabel: row.winnerLabel,
        verdict: row.verdict,
        trainHit: row.trainHit ?? null,
        testHit: row.testHit ?? null,
        deltaVsBaselineTest: row.deltaVsBaselineTest ?? null,
      },
    })
  } catch { /* durable write failed — JSONL cache still records the fact */ }
  // 2) JSONL cache (best-effort, kept for offline forensics)
  try {
    const fs = await import('fs')
    fs.appendFileSync(HISTORY_PATH, JSON.stringify(row) + '\n')
  } catch { /* history is best-effort — never break the API over it */ }
}

// ---- Round 8: divergence analysis — turns accumulated history + current
// crossings into an explicit, evidence-chained recommendation for/against
// applying the walk-forward winner to production weights. Advisory only.
const MIN_HISTORY_ROWS_FOR_REVIEW = 8
const UPS_FLOOD_RATIO = 0.08 // shadow passing the gate for >8% of the field = flood
const JACCARD_RESHAPE = 0.3 // below this the candidate would replace >70% of the hunt list

function computeDivergence(
  hist: { rows: ShadowHistoryRow[]; dbCount: number; jsonlMerged: number },
  wf: WalkForwardReport | null,
  field: ShadowReport['field'],
  crossings: ShadowReport['crossings'],
  jaccardNow: number | null,
): ShadowDivergence {
  const rows = hist.rows
  const spanHours = rows.length >= 2
    ? (new Date(rows[rows.length - 1].ts).getTime() - new Date(rows[0].ts).getTime()) / 3.6e6
    : 0

  const verdictEvolution: ShadowVerdictEvolutionRow[] = rows
    .filter(r => r.verdict != null)
    .slice(-24)
    .map(r => ({
      ts: r.ts,
      verdict: r.verdict ?? null,
      winnerLabel: r.winnerLabel,
      trainHit: r.trainHit ?? null,
      testHit: r.testHit ?? null,
      deltaVsBaselineTest: r.deltaVsBaselineTest ?? null,
    }))

  const upsSeries = rows.map(r => r.ups)
  const upsMean = upsSeries.length ? upsSeries.reduce((a, v) => a + v, 0) / upsSeries.length : null
  const upsStd = upsMean != null && upsSeries.length > 1
    ? Math.sqrt(upsSeries.reduce((a, v) => a + (v - upsMean) ** 2, 0) / upsSeries.length)
    : null
  const jacSeries = rows.map(r => r.jaccardTop50).filter((v): v is number => v != null)

  // drift per day = (last - first) / spanDays — only meaningful with ≥2 rows
  const first = rows[0]
  const lastRow = rows.length ? rows[rows.length - 1] : null
  const drift = (a: number | null, b: number | null): number | null =>
    a != null && b != null && spanHours >= 1 ? (b - a) / (spanHours / 24) : null

  const reasons: string[] = []
  let recommendation: ShadowDivergence['decision']['recommendation'] = 'INSUFFICIENT_DATA'

  const upsRatio = field.scoredAssets ? crossings.ups / field.scoredAssets : null
  const downsRatio = field.scoredAssets ? crossings.downs / field.scoredAssets : null

  if (rows.length < MIN_HISTORY_ROWS_FOR_REVIEW) {
    reasons.push(`History depth ${rows.length} row(s) over ${spanHours.toFixed(1)}h — multi-day shadow observation (≥${MIN_HISTORY_ROWS_FOR_REVIEW} snapshots) is not accumulated yet.`)
  }
  if (wf && wf.verdict === 'DEGRADES') {
    reasons.push(`Walk-forward verdict DEGRADES: out-of-sample hit ${(wf.testHit != null ? (wf.testHit * 100).toFixed(1) : '—')}% fell below half of the in-sample ${(wf.trainHit != null ? (wf.trainHit * 100).toFixed(1) : '—')}% (train n=${wf.trainN}, test n=${wf.testN}).`)
  }
  if (wf && wf.verdict === 'GENERALIZES') {
    reasons.push(`Walk-forward verdict GENERALIZES: out-of-sample hit ${(wf.testHit != null ? (wf.testHit * 100).toFixed(1) : '—')}% holds ≥50% of in-sample ${(wf.trainHit != null ? (wf.trainHit * 100).toFixed(1) : '—')}%.`)
  }
  if (wf && wf.deltaVsBaselineTest != null) {
    reasons.push(`Candidate vs baseline out-of-sample: ${(wf.deltaVsBaselineTest >= 0 ? '+' : '')}${(wf.deltaVsBaselineTest * 100).toFixed(2)}pp (${wf.deltaVsBaselineTest >= 0 ? 'still ahead' : 'behind'}) — degradation vs its own train performance and superiority vs baseline are separate facts.`)
  }
  if (upsRatio != null && upsRatio > UPS_FLOOD_RATIO) {
    reasons.push(`Gate flood: shadow passes ${crossings.ups}/${field.scoredAssets} (${(upsRatio * 100).toFixed(1)}%) vs production ${field.aboveGateProduction} — the candidate is far more aggressive on the live field than on history.`)
  }
  if (jaccardNow != null && jaccardNow < JACCARD_RESHAPE) {
    reasons.push(`Top-50 Jaccard ${jaccardNow.toFixed(2)} < ${JACCARD_RESHAPE}: applying the candidate would replace the majority of today's hunt list.`)
  }
  if (downsRatio != null && downsRatio > 0.02) {
    reasons.push(`Demotions are non-trivial: ${crossings.downs} production pass(es) would fall below the gate under the candidate.`)
  }

  const verdictHolds = wf?.verdict === 'GENERALIZES'
  const noFlood = upsRatio == null || upsRatio <= UPS_FLOOD_RATIO
  const acceptableOverlap = jaccardNow == null || jaccardNow >= JACCARD_RESHAPE
  if (rows.length >= MIN_HISTORY_ROWS_FOR_REVIEW && verdictHolds && noFlood && acceptableOverlap) {
    recommendation = 'REVIEW_CANDIDATE'
    reasons.push('All hard guards passed over accumulated history: walk-forward holds, no gate flood, acceptable top-50 overlap — the candidate may be brought to calibration for a controlled review.')
  } else if (verdictHolds && (upsRatio == null || upsRatio <= UPS_FLOOD_RATIO) && acceptableOverlap) {
    recommendation = 'HOLD_WEIGHTS'
    reasons.push('Evidence supports the candidate directionally, but history is still thin — keep the parallel shadow running before any review.')
  } else {
    recommendation = rows.length >= MIN_HISTORY_ROWS_FOR_REVIEW ? 'HOLD_WEIGHTS' : 'INSUFFICIENT_DATA'
  }

  return {
    historyDepth: {
      rows: rows.length,
      spanHours: rows.length ? Number(spanHours.toFixed(1)) : null,
      dbRows: hist.dbCount,
      jsonlMergedRows: Math.max(0, rows.length - hist.dbCount),
      note: 'History rows are durable (ShadowHistoryRow table) since Round 8; JSONL survivors are merged so no fact is lost across restarts.',
    },
    verdictEvolution,
    stability: {
      upsMean: upsMean != null ? Math.round(upsMean * 10) / 10 : null,
      upsStd: upsStd != null ? Math.round(upsStd * 10) / 10 : null,
      upsMin: upsSeries.length ? Math.min(...upsSeries) : null,
      upsMax: upsSeries.length ? Math.max(...upsSeries) : null,
      jaccardFirst: jacSeries.length ? jacSeries[0] : null,
      jaccardLast: jacSeries.length ? jacSeries[jacSeries.length - 1] : null,
      jaccardMax: jacSeries.length ? Math.max(...jacSeries) : null,
      avgShadowDriftPerDay: drift(first?.avgShadow ?? null, lastRow?.avgShadow ?? null),
      avgProductionDriftPerDay: drift(first?.avgProduction ?? null, lastRow?.avgProduction ?? null),
    },
    decision: {
      recommendation,
      reasons,
      note: 'Advisory decision step — production weights/gates are NEVER changed by this engine. REVIEW_CANDIDATE only means: bring the evidence to calibration for a controlled human review.',
    },
  }
}

// ============ engine ============

type ParsedComponents = { code: string; value: number | null }[]

export async function computeShadowReport(): Promise<ShadowReport> {
  if (shadowCache && Date.now() - shadowCache.at < SHADOW_CACHE_MS) return shadowCache.report

  // ---- 1) the validated winner from the Weight Lab ----
  const lab = await computeWeightLab().catch(() => null)
  const sim = lab?.simulator
  const wf = sim?.walkForward ?? null
  const winnerVariant = wf?.recommendedLabel
    ? sim?.variants.find(v => v.label === wf.recommendedLabel) ?? null
    : null

  const productionWeights: Record<string, number> = {}
  for (const [code, key] of Object.entries(CODE_TO_WEIGHT)) {
    productionWeights[code] = NEXUS.weightsV2[key]
  }

  let shadowWeights: Record<string, number> | null = null
  let multipliers: Record<string, number> | null = null
  if (winnerVariant) {
    multipliers = winnerVariant.multipliers
    shadowWeights = { ...productionWeights }
    for (const [fam, m] of Object.entries(multipliers)) {
      const code = FAMILY_TO_CODE[fam]
      if (code && code in shadowWeights) shadowWeights[code] = productionWeights[code] * m
    }
  }

  const gate = NEXUS.early.minScore

  const hist = await readHistory()
  const insufficient: ShadowReport = {
    generatedAt: new Date().toISOString(),
    winner: null,
    field: { scoredAssets: 0, shadowScoreable: 0, shadowNull: 0, avgProduction: null, avgShadow: null, aboveGateProduction: 0, aboveGateShadow: 0 },
    crossings: { gate, ups: 0, downs: 0, upRows: [], downRows: [] },
    deltaDistribution: [],
    agreement: { jaccardTop50: null, overlapTop50: 0, note: 'No walk-forward-validated winner yet — the Weight Lab has not produced a generalized recommendation, so there is nothing to shadow honestly.' },
    history: hist.rows,
    divergence: computeDivergence(hist, wf ?? null, { scoredAssets: 0, shadowScoreable: 0, shadowNull: 0, avgProduction: null, avgShadow: null, aboveGateProduction: 0, aboveGateShadow: 0 }, { gate, ups: 0, downs: 0, upRows: [], downRows: [] }, null),
    provenance: {
      sources: ['Weight Lab walk-forward (engines/weights.ts)', 'Token.scoreBreakdown — production component values'],
      methodology: 'Parallel advisory scoring; no production mutation.',
      note: 'Waiting for a walk-forward GENERALIZES winner.',
    },
  }
  if (!winnerVariant || !shadowWeights) {
    shadowCache = { at: Date.now(), report: insufficient }
    return insufficient
  }

  // ---- 2) live scored field (SAME query shape as calibration liveDistribution) ----
  const scored = await db.token.findMany({
    where: { isActive: true, opportunityScore: { not: null } },
    select: {
      id: true, symbol: true, name: true, chainId: true, address: true, logoUrl: true,
      opportunityScore: true, confidence: true, dataCoverage: true, lastUpdated: true,
      scoreBreakdown: true,
    },
    take: 8000,
    orderBy: { opportunityScore: 'desc' },
  }).catch(() => [])

  // ---- 3) counterfactual re-score with identical coverage-aware renormalization ----
  interface ScoredToken {
    row: ShadowTokenRow
    production: number
    shadow: number | null
    delta: number | null
  }
  const scoredTokens: ScoredToken[] = []
  let shadowNull = 0

  for (const t of scored) {
    const prod = t.opportunityScore
    if (prod == null || !Number.isFinite(prod)) continue
    let comps: ParsedComponents = []
    try {
      const raw = t.scoreBreakdown ? JSON.parse(t.scoreBreakdown) : null
      if (Array.isArray(raw)) {
        comps = raw
          .filter((c): c is { code: string; value: number | null } =>
            !!c && typeof c === 'object' && typeof (c as { code?: unknown }).code === 'string')
          .map(c => ({ code: c.code as string, value: typeof c.value === 'number' && Number.isFinite(c.value) ? c.value : null }))
      }
    } catch { comps = [] }
    if (!comps.length) continue

    const renorm = (weights: Record<string, number>): number | null => {
      let num = 0
      let den = 0
      for (const c of comps) {
        if (c.value == null) continue // missing coverage ≠ zero (SECTION 10)
        const w = weights[c.code]
        if (w == null || w <= 0) continue
        num += c.value * w
        den += w
      }
      return den > 0 ? num / den : null
    }

    const shadowRaw = renorm(shadowWeights)
    const shadow = shadowRaw == null ? null : Math.round(Math.max(0, Math.min(100, shadowRaw)))
    if (shadow == null) shadowNull++

    // biggest weight-share winner/loser component (by absolute weight delta)
    let gained: string | null = null
    let lost: string | null = null
    let gainedD = 0
    let lostD = 0
    for (const c of comps) {
      if (c.value == null) continue
      const pw = productionWeights[c.code] ?? 0
      const sw = shadowWeights[c.code] ?? 0
      const d = sw - pw
      if (d > gainedD) { gainedD = d; gained = c.code }
      if (d < lostD) { lostD = d; lost = c.code }
    }

    const ageMin = t.lastUpdated ? Math.round((Date.now() - t.lastUpdated.getTime()) / 60_000) : null
    scoredTokens.push({
      production: Math.round(prod),
      shadow,
      delta: shadow == null ? null : shadow - Math.round(prod),
      row: {
        tokenId: t.id,
        symbol: t.symbol,
        name: t.name,
        chainId: t.chainId,
        address: t.address,
        logoUrl: t.logoUrl,
        production: Math.round(prod),
        shadow,
        delta: shadow == null ? null : shadow - Math.round(prod),
        confidence: t.confidence ?? 0,
        coverage: t.dataCoverage ?? 0,
        dataAgeMin: ageMin,
        gainedComponent: gained,
        lostComponent: lost,
      },
    })
  }

  const both = scoredTokens.filter(s => s.shadow != null)
  const avgProduction = scoredTokens.length
    ? scoredTokens.reduce((a, s) => a + s.production, 0) / scoredTokens.length
    : null
  const avgShadow = both.length
    ? both.reduce((a, s) => a + (s.shadow as number), 0) / both.length
    : null

  // ---- 4) gate crossings in both directions ----
  const ups = scoredTokens.filter(s => s.shadow != null && s.production < gate && (s.shadow as number) >= gate)
  const downs = scoredTokens.filter(s => s.shadow != null && s.production >= gate && (s.shadow as number) < gate)
  const sortRows = (rows: ScoredToken[]) =>
    [...rows].sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0)).slice(0, 14).map(s => s.row)

  // ---- 5) delta distribution (honest histogram, nulls excluded) ----
  const BUCKETS: { label: string; from: number; to: number | null }[] = [
    { label: '≤ -25', from: -100, to: -25 },
    { label: '-25..-10', from: -25, to: -10 },
    { label: '-10..-3', from: -10, to: -3 },
    { label: '-3..0', from: -3, to: 0 },
    { label: '0..+3', from: 0, to: 3 },
    { label: '+3..+10', from: 3, to: 10 },
    { label: '+10..+25', from: 10, to: 25 },
    { label: '> +25', from: 25, to: null },
  ]
  const deltaDistribution: ShadowBucket[] = BUCKETS.map(b => ({
    ...b,
    n: both.filter(s => {
      const d = s.delta as number
      return d >= b.from && (b.to == null ? true : d < b.to)
    }).length,
  }))

  // ---- 6) top-50 agreement (Jaccard) ----
  const topProd = new Set([...scoredTokens].sort((a, b) => b.production - a.production).slice(0, 50).map(s => s.row.tokenId))
  const topShadow = new Set([...both].sort((a, b) => (b.shadow as number) - (a.shadow as number)).slice(0, 50).map(s => s.row.tokenId))
  let overlap = 0
  for (const id of topProd) if (topShadow.has(id)) overlap++
  const union = topProd.size + topShadow.size - overlap
  const jaccard = union > 0 ? overlap / union : null

  const aboveGateProduction = scoredTokens.filter(s => s.production >= gate).length
  const aboveGateShadow = both.filter(s => (s.shadow as number) >= gate).length

  const reportField: ShadowReport['field'] = {
    scoredAssets: scoredTokens.length,
    shadowScoreable: both.length,
    shadowNull,
    avgProduction,
    avgShadow,
    aboveGateProduction,
    aboveGateShadow,
  }
  const reportCrossings: ShadowReport['crossings'] = { gate, ups: ups.length, downs: downs.length, upRows: sortRows(ups), downRows: sortRows(downs) }

  const report: ShadowReport = {
    generatedAt: new Date().toISOString(),
    winner: {
      label: winnerVariant.label,
      multipliers,
      shadowWeights,
      productionWeights,
      walkForward: wf,
    },
    field: reportField,
    crossings: reportCrossings,
    deltaDistribution,
    agreement: {
      jaccardTop50: jaccard,
      overlapTop50: overlap,
      note: `Top-50 list overlap between the two engines: ${overlap}/50 (Jaccard ${jaccard != null ? jaccard.toFixed(2) : '—'}). Low overlap means the candidate weight change would materially reshape the hunted field — exactly what to watch before committing.`,
    },
    history: hist.rows,
    divergence: computeDivergence(hist, wf, reportField, reportCrossings, jaccard),
    provenance: {
      sources: [
        'Weight Lab walk-forward winner (engines/weights.ts) — out-of-sample validated',
        'Token.scoreBreakdown — the exact production component values (identical inputs, pure weight remix)',
        `Live scored field — ${scoredTokens.length} active tokens with opportunityScore (same query as calibration liveDistribution)`,
      ],
      methodology: `Shadow score = coverage-aware renormalization over scoreBreakdown component values with the winning weight vector (${winnerVariant.label}). EARLY gate ${gate} used only for crossing analysis — gates themselves are NOT changed. History appended to ${HISTORY_PATH} at most every ${HISTORY_MIN_GAP_MS / 60000} min.`,
      note: 'Advisory shadow engine — production weights, gates and signals are untouched. Divergence must be observed over days (see history) before any real weight change is proposed through calibration.',
    },
  }

  void appendHistory({
    ts: new Date().toISOString(),
    n: both.length,
    avgProduction: avgProduction != null ? Math.round(avgProduction * 10) / 10 : null,
    avgShadow: avgShadow != null ? Math.round(avgShadow * 10) / 10 : null,
    ups: ups.length,
    downs: downs.length,
    jaccardTop50: jaccard != null ? Math.round(jaccard * 1000) / 1000 : null,
    winnerLabel: winnerVariant.label,
    verdict: wf?.verdict ?? null,
    trainHit: wf?.trainHit ?? null,
    testHit: wf?.testHit ?? null,
    deltaVsBaselineTest: wf?.deltaVsBaselineTest ?? null,
  })

  shadowCache = { at: Date.now(), report }
  return report
}
