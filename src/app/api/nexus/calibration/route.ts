import { NextResponse } from 'next/server'
import { computeCalibration, computeComponentLift } from '@/lib/nexus/engines/calibration'
import { computeWeightLab } from '@/lib/nexus/engines/weights'

export const dynamic = 'force-dynamic'

// SIGNAL GATE CALIBRATION (Round 2) + COMPONENT LIFT (Round 4) + WEIGHT LAB
// (Round 5: pair synergy + counterfactual weight simulation) — evidence-based
// advisory on the EARLY gate, per-family discriminative power and weight tuning.
// Read-only: computes from resolved-signal history + live score distribution.
// Cache: in-memory 10 min (see engines). Provenance embedded in every payload.

export async function GET() {
  try {
    const [report, componentLift, weightLab] = await Promise.all([
      computeCalibration(),
      computeComponentLift().catch(() => null),
      computeWeightLab().catch(() => null),
    ])
    return NextResponse.json({ ...report, componentLift, weightLab })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
