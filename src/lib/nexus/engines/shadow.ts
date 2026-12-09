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

// ============ history (JSONL append, best-effort) ============

async function readHistory(): Promise<ShadowHistoryRow[]> {
  try {
    const fs = await import('fs')
    if (!fs.existsSync(HISTORY_PATH)) return []
    const raw = fs.readFileSync(HISTORY_PATH, 'utf8')
    const rows: ShadowHistoryRow[] = []
    for (const line of raw.split('\n')) {
      const s = line.trim()
      if (!s) continue
      try { rows.push(JSON.parse(s) as ShadowHistoryRow) } catch { /* skip corrupt line */ }
    }
    return rows.slice(-HISTORY_MAX_ROWS)
  } catch { return [] }
}

async function appendHistory(row: ShadowHistoryRow): Promise<void> {
  try {
    const fs = await import('fs')
    const hist = await readHistory()
    const last = hist.length ? hist[hist.length - 1] : null
    if (last && Date.now() - new Date(last.ts).getTime() < HISTORY_MIN_GAP_MS) return // rate-limit
    fs.appendFileSync(HISTORY_PATH, JSON.stringify(row) + '\n')
  } catch { /* history is best-effort — never break the API over it */ }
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

  const insufficient: ShadowReport = {
    generatedAt: new Date().toISOString(),
    winner: null,
    field: { scoredAssets: 0, shadowScoreable: 0, shadowNull: 0, avgProduction: null, avgShadow: null, aboveGateProduction: 0, aboveGateShadow: 0 },
    crossings: { gate, ups: 0, downs: 0, upRows: [], downRows: [] },
    deltaDistribution: [],
    agreement: { jaccardTop50: null, overlapTop50: 0, note: 'No walk-forward-validated winner yet — the Weight Lab has not produced a generalized recommendation, so there is nothing to shadow honestly.' },
    history: await readHistory(),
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

  const report: ShadowReport = {
    generatedAt: new Date().toISOString(),
    winner: {
      label: winnerVariant.label,
      multipliers,
      shadowWeights,
      productionWeights,
      walkForward: wf,
    },
    field: {
      scoredAssets: scoredTokens.length,
      shadowScoreable: both.length,
      shadowNull,
      avgProduction,
      avgShadow,
      aboveGateProduction,
      aboveGateShadow,
    },
    crossings: { gate, ups: ups.length, downs: downs.length, upRows: sortRows(ups), downRows: sortRows(downs) },
    deltaDistribution,
    agreement: {
      jaccardTop50: jaccard,
      overlapTop50: overlap,
      note: `Top-50 list overlap between the two engines: ${overlap}/50 (Jaccard ${jaccard != null ? jaccard.toFixed(2) : '—'}). Low overlap means the candidate weight change would materially reshape the hunted field — exactly what to watch before committing.`,
    },
    history: await readHistory(),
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
  })

  shadowCache = { at: Date.now(), report }
  return report
}
