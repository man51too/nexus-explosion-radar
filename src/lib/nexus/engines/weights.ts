// WEIGHT LAB (Round 5) — evidence-family pair synergy + counterfactual weight
// simulation on the platform's OWN resolved-signal ground truth.
//
// Two questions this engine answers (advisory only — NEVER mutates NEXUS.weightsV2):
//   1) PAIR SYNERGY — which evidence-family COMBINATIONS win, compared to each
//      family solo and to the base rate? (RISK_SAFE/RELATIVE_STRENGTH carry no
//      numeric value in evidence but ARE pairable by presence.)
//   2) WEIGHT SIMULATOR — re-score every historical activation with alternative
//      weight vectors (coverage-aware renormalization, the SAME formula the
//      production scoring engine uses) and measure what each variant WOULD have
//      passed the EARLY gate, at what hit-rate.
//
// Honesty constraints baked into the payload:
//   - The sample = signals that ACTIVATED under current weights (selection bias
//     is unavoidable in counterfactual re-ranking; stated in provenance).
//   - Only families with NUMERIC evidence values are re-weightable; presence-only
//     families are analyzed in the pair matrix instead.
//   - Variants require a minimum passing sample (n >= 25) to be reported.

import { db } from '@/lib/db'
import { NEXUS } from '../config'

// ============ types ============

export type PairVerdict = 'SYNERGY' | 'NEUTRAL' | 'TOXIC' | 'INSUFFICIENT'

export interface SoloRow { family: string; n: number; hit: number }
export interface PairRow {
  a: string
  b: string
  n: number
  hit: number
  lift: number | null // hit / baseHitRate
  verdict: PairVerdict
}

export interface SimVariantRow {
  label: string
  multipliers: Record<string, number> // family -> multiplier vs baseline (baseline = all 1)
  weights: Record<string, number> // absolute weight per family (only grid-touched + fixed)
  n: number // signals that would pass the gate
  wins: number
  hitRate: number | null
  avgMfe: number | null
  lift: number | null // hitRate / baseHitRate
  deltaHitVsBaseline: number | null // percentage points
}

export interface WalkForwardReport {
  trainN: number
  testN: number
  splitAt: string | null
  recommendedLabel: string | null
  trainHit: number | null
  testHit: number | null
  testPassing: number
  baselineTestHit: number | null
  baselineTestPassing: number
  deltaVsBaselineTest: number | null
  verdict: 'GENERALIZES' | 'DEGRADES' | 'INSUFFICIENT'
  note: string
}

export interface WeightLabReport {
  generatedAt: string
  sample: number
  baseHitRate: number | null
  pairSynergy: {
    families: string[] // ordered by n desc (matrix axes)
    solo: SoloRow[]
    pairs: PairRow[]
  }
  simulator: {
    gate: number
    baseline: SimVariantRow | null
    variants: SimVariantRow[]
    walkForward: WalkForwardReport | null
    insufficient: boolean
    note: string
  }
  provenance: { sources: string[]; windowDays: number; methodology: string }
}

// ============ engine ============

// evidence family -> production scoring component (weightsV2). Families absent
// from this map (RISK_SAFE, RELATIVE_STRENGTH) carry no numeric evidence value
// and are excluded from the numeric re-mix (they stay in the pair matrix).
const FAMILY_WEIGHT_OF: Record<string, keyof typeof NEXUS.weightsV2> = {
  LIQUIDITY: 'liquidity',
  ACCUMULATION: 'capitalFlow',
  VOLUME_ANOMALY: 'volumeBuyer',
  STRUCTURE: 'structure',
  CATALYST: 'catalyst',
  WHALE_FLOW: 'whale',
}

// grid-search space (multipliers vs baseline) for the three highest-n families
const GRID_FAMILIES = ['LIQUIDITY', 'ACCUMULATION', 'VOLUME_ANOMALY'] as const
const GRID_MULTIPLIERS = [0, 0.25, 0.5, 1, 1.5, 2]

const WIN_THRESHOLD = 10 // MFE >= 10% == win (consistent with calibration engine)
const MIN_PAIR_N = 12
const MIN_VARIANT_N = 25
const LAB_CACHE_MS = 10 * 60_000
let labCache: { at: number; report: WeightLabReport } | null = null

interface LabSignal {
  values: Map<string, number> // family -> numeric evidence value (valued families only)
  present: Set<string> // all families present (incl. value-less)
  win: boolean
  mfe: number
  at: number // activation epoch ms
}

export async function computeWeightLab(): Promise<WeightLabReport> {
  if (labCache && Date.now() - labCache.at < LAB_CACHE_MS) return labCache.report

  const resolved = await db.signal.findMany({
    where: {
      status: { in: ['RESOLVED', 'INVALIDATED', 'EXPIRED'] },
      maxFavorablePct: { not: null },
      activatedAt: { gte: new Date(Date.now() - 30 * 86400_000) },
    },
    select: { evidence: true, maxFavorablePct: true, activatedAt: true },
    take: 4000,
    orderBy: { activatedAt: 'desc' },
  }).catch(() => [])

  const parsed: LabSignal[] = []
  for (const s of resolved) {
    if (!s.evidence) continue
    let evs: Array<{ family?: string; value?: number }> = []
    try { evs = JSON.parse(s.evidence || '[]') } catch { continue }
    if (!Array.isArray(evs) || !evs.length) continue
    const values = new Map<string, number>()
    const present = new Set<string>()
    for (const e of evs) {
      if (!e?.family) continue
      present.add(e.family)
      if (typeof e.value === 'number' && Number.isFinite(e.value)) values.set(e.family, e.value)
    }
    if (!present.size) continue
    parsed.push({
      values,
      present,
      win: (s.maxFavorablePct ?? 0) >= WIN_THRESHOLD,
      mfe: s.maxFavorablePct ?? 0,
      at: s.activatedAt.getTime(),
    })
  }

  const sample = parsed.length
  const totalWins = parsed.filter(p => p.win).length
  const baseHitRate = sample ? totalWins / sample : null

  // ---- 1) pair synergy ----
  const famNames = [...new Set(parsed.flatMap(p => [...p.present]))]
  const famN = new Map<string, number>()
  const famWins = new Map<string, number>()
  for (const p of parsed) {
    for (const f of p.present) {
      famN.set(f, (famN.get(f) ?? 0) + 1)
      if (p.win) famWins.set(f, (famWins.get(f) ?? 0) + 1)
    }
  }
  const orderedFams = famNames.sort((a, b) => (famN.get(b) ?? 0) - (famN.get(a) ?? 0)).slice(0, 8)

  const solo: SoloRow[] = orderedFams.map(f => ({
    family: f,
    n: famN.get(f) ?? 0,
    hit: famN.get(f) ? (famWins.get(f) ?? 0) / (famN.get(f) ?? 1) : 0,
  }))

  const pairN = new Map<string, number>()
  const pairWins = new Map<string, number>()
  for (const p of parsed) {
    const fams = [...p.present].sort()
    for (let i = 0; i < fams.length; i++) {
      for (let j = i + 1; j < fams.length; j++) {
        const key = `${fams[i]}|${fams[j]}`
        pairN.set(key, (pairN.get(key) ?? 0) + 1)
        if (p.win) pairWins.set(key, (pairWins.get(key) ?? 0) + 1)
      }
    }
  }

  const pairs: PairRow[] = []
  for (const [key, n] of pairN) {
    if (n < MIN_PAIR_N) continue
    const [a, b] = key.split('|')
    const hit = (pairWins.get(key) ?? 0) / n
    const soloA = solo.find(s => s.family === a)
    const soloB = solo.find(s => s.family === b)
    let verdict: PairVerdict = 'INSUFFICIENT'
    if (soloA && soloB) {
      const maxSolo = Math.max(soloA.hit, soloB.hit)
      const minSolo = Math.min(soloA.hit, soloB.hit)
      if (hit >= maxSolo + 0.05) verdict = 'SYNERGY'
      else if (hit <= minSolo - 0.05 || (baseHitRate != null && baseHitRate > 0 && hit <= baseHitRate * 0.5)) verdict = 'TOXIC'
      else verdict = 'NEUTRAL'
    }
    pairs.push({
      a, b, n, hit,
      lift: baseHitRate ? hit / baseHitRate : null,
      verdict,
    })
  }
  pairs.sort((x, y) => y.n - x.n)

  // ---- 2) weight simulator ----
  const gate = NEXUS.early.minScore
  const baselineWeights: Record<string, number> = {}
  for (const [fam, key] of Object.entries(FAMILY_WEIGHT_OF)) {
    baselineWeights[fam] = NEXUS.weightsV2[key]
  }

  const rescore = (p: LabSignal, w: Record<string, number>): number | null => {
    let num = 0
    let den = 0
    for (const [fam, val] of p.values) {
      const weight = w[fam]
      if (weight == null || weight <= 0) continue
      num += val * weight
      den += weight
    }
    return den > 0 ? num / den : null
  }

  const evaluateOn = (rows: LabSignal[], w: Record<string, number>): { n: number; wins: number; hitRate: number | null; avgMfe: number | null } => {
    const passing = rows.filter(p => {
      const sc = rescore(p, w)
      return sc != null && sc >= gate
    })
    const wins = passing.filter(p => p.win).length
    return {
      n: passing.length,
      wins,
      hitRate: passing.length ? wins / passing.length : null,
      avgMfe: passing.length ? passing.reduce((a, p) => a + p.mfe, 0) / passing.length : null,
    }
  }

  const evaluate = (w: Record<string, number>) => evaluateOn(parsed, w)

  const mkVariant = (label: string, multipliers: Record<string, number>): SimVariantRow => {
    const weights: Record<string, number> = { ...baselineWeights }
    for (const [fam, m] of Object.entries(multipliers)) weights[fam] = (baselineWeights[fam] ?? 0) * m
    const ev = evaluate(weights)
    return {
      label,
      multipliers,
      weights,
      n: ev.n,
      wins: ev.wins,
      hitRate: ev.hitRate,
      avgMfe: ev.avgMfe,
      lift: ev.hitRate != null && baseHitRate ? ev.hitRate / baseHitRate : null,
      deltaHitVsBaseline: null, // filled after baseline
    }
  }

  const baseline = mkVariant('V2-current', {})
  const baselineHit = baseline.hitRate

  const variants: SimVariantRow[] = []
  if (sample >= 60 && baseHitRate != null) {
    // full grid over the three highest-n valued families
    const seen = new Set<string>()
    for (const mliq of GRID_MULTIPLIERS) {
      for (const macc of GRID_MULTIPLIERS) {
        for (const mvol of GRID_MULTIPLIERS) {
          if (mliq === 1 && macc === 1 && mvol === 1) continue // baseline
          const mults: Record<string, number> = { LIQUIDITY: mliq, ACCUMULATION: macc, VOLUME_ANOMALY: mvol }
          const v = mkVariant(`LIQ×${mliq} · ACC×${macc} · VOL×${mvol}`, mults)
          if (v.n < MIN_VARIANT_N || v.hitRate == null) continue
          v.deltaHitVsBaseline = baselineHit != null ? v.hitRate - baselineHit : null
          // de-duplicate effective weight ratios (scaling invariance)
          const key = [v.n, v.wins].join(':')
          if (seen.has(key)) continue
          seen.add(key)
          variants.push(v)
        }
      }
    }
    variants.sort((a, b) =>
      (b.hitRate ?? 0) - (a.hitRate ?? 0) ||
      (b.avgMfe ?? 0) - (a.avgMfe ?? 0) ||
      b.n - a.n,
    )
    variants.length = Math.min(variants.length, 6)
  }

  // ---- 3) walk-forward validation (Round 5) ----
  // The full-sample grid search above can over-fit. Here the SAME grid search
  // runs on the FIRST 70% of history (by activation time) and its winner is
  // evaluated OUT-OF-SAMPLE on the last 30%. A recommendation that only works
  // in-sample is reported as DEGRADES — never trusted for production advice.
  let walkForward: WalkForwardReport | null = null
  if (sample >= 60 && baseHitRate != null) {
    const sorted = [...parsed].sort((a, b) => a.at - b.at)
    const splitIdx = Math.floor(sorted.length * 0.7)
    const train = sorted.slice(0, splitIdx)
    const test = sorted.slice(splitIdx)
    const splitAt = sorted.length ? new Date(sorted[Math.min(splitIdx, sorted.length - 1)].at).toISOString() : null

    const TRAIN_MIN_N = 20
    let bestTrain: { label: string; weights: Record<string, number>; hitRate: number; avgMfe: number } | null = null
    for (const mliq of GRID_MULTIPLIERS) {
      for (const macc of GRID_MULTIPLIERS) {
        for (const mvol of GRID_MULTIPLIERS) {
          const weights: Record<string, number> = { ...baselineWeights }
          if (mliq !== 1) weights.LIQUIDITY = baselineWeights.LIQUIDITY * mliq
          if (macc !== 1) weights.ACCUMULATION = baselineWeights.ACCUMULATION * macc
          if (mvol !== 1) weights.VOLUME_ANOMALY = baselineWeights.VOLUME_ANOMALY * mvol
          const ev = evaluateOn(train, weights)
          if (ev.n < TRAIN_MIN_N || ev.hitRate == null) continue
          if (!bestTrain || ev.hitRate > bestTrain.hitRate ||
            (ev.hitRate === bestTrain.hitRate && (ev.avgMfe ?? 0) > bestTrain.avgMfe)) {
            bestTrain = {
              label: `LIQ×${mliq} · ACC×${macc} · VOL×${mvol}`,
              weights, hitRate: ev.hitRate, avgMfe: ev.avgMfe ?? 0,
            }
          }
        }
      }
    }

    if (bestTrain) {
      const testEv = evaluateOn(test, bestTrain.weights)
      const baseTest = evaluateOn(test, baselineWeights)
      let verdict: WalkForwardReport['verdict'] = 'INSUFFICIENT'
      if (testEv.n >= 10 && testEv.hitRate != null && bestTrain.hitRate > 0) {
        verdict = testEv.hitRate >= bestTrain.hitRate * 0.5 ? 'GENERALIZES' : 'DEGRADES'
      }
      walkForward = {
        trainN: train.length,
        testN: test.length,
        splitAt,
        recommendedLabel: bestTrain.label,
        trainHit: bestTrain.hitRate,
        testHit: testEv.hitRate,
        testPassing: testEv.n,
        baselineTestHit: baseTest.hitRate,
        baselineTestPassing: baseTest.n,
        deltaVsBaselineTest: testEv.hitRate != null && baseTest.hitRate != null ? testEv.hitRate - baseTest.hitRate : null,
        verdict,
        note: `Grid-search winner trained on ${train.length} earlier activations (≥${TRAIN_MIN_N} passing), tested on ${test.length} later activations it never saw. ${verdict === 'GENERALIZES' ? 'The recommendation holds out-of-sample.' : verdict === 'DEGRADES' ? 'The in-sample winner does NOT hold out-of-sample — treat full-sample rankings with caution.' : `Only ${testEv.n} out-of-sample signals passed — too few to validate yet.`}`,
      }
    }
  }

  const report: WeightLabReport = {
    generatedAt: new Date().toISOString(),
    sample,
    baseHitRate,
    pairSynergy: { families: orderedFams, solo, pairs },
    simulator: {
      gate,
      baseline: sample ? baseline : null,
      variants,
      walkForward,
      insufficient: sample < 60,
      note: sample < 60
        ? `Only ${sample} resolved signals with evidence — the 60-sample minimum for counterfactual weight advice is not met yet.`
        : `Counterfactual re-scoring of ${sample} historical activations with coverage-aware renormalization (identical formula to the production engine). Sample = signals that activated under current weights (selection bias applies); only families with numeric evidence values are re-weightable. Variants require >= ${MIN_VARIANT_N} passing signals. Advisory only — never auto-applied.`,
    },
    provenance: {
      sources: [
        `Signal table — ${sample} resolved/invalidated/expired signals with evidence + MFE (30-day window, own ground truth)`,
        `NEXUS.weightsV2 — baseline weight mapping (LIQUIDITY→liquidity, ACCUMULATION→capitalFlow, VOLUME_ANOMALY→volumeBuyer, STRUCTURE→structure, CATALYST→catalyst, WHALE_FLOW→whale)`,
      ],
      windowDays: 30,
      methodology: `Pair synergy: joint hit-rate (MFE>=${WIN_THRESHOLD}%) of family pairs (n>=${MIN_PAIR_N}) vs each family solo; SYNERGY = pair >= max(solo)+5pp, TOXIC = pair <= min(solo)-5pp or <= 50% of base rate. Weight simulator: grid search over multipliers {${GRID_MULTIPLIERS.join(',')}} for LIQUIDITY/ACCUMULATION/VOLUME_ANOMALY, scored at gate ${gate} (current EARLY), ranked by hit-rate with n>=${MIN_VARIANT_N}. Walk-forward: same grid trained on the earliest 70% of activations, winner evaluated on the remaining 30% out-of-sample (GENERALIZES requires test hit >= 50% of train hit with >=10 passing). Advisory only.`,
    },
  }
  labCache = { at: Date.now(), report }
  return report
}
