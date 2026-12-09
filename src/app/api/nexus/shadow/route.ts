import { NextResponse } from 'next/server'
import { computeShadowReport } from '@/lib/nexus/engines/shadow'

export const dynamic = 'force-dynamic'

// SHADOW SCORING (Round 6) — walk-forward-validated winner weights applied as
// a parallel advisory score over the live scored field. Read-only: production
// weights/gates/signals are never mutated. Cache: in-memory 10 min (engine).
// Provenance + honesty notes embedded in the payload.

export async function GET() {
  try {
    const report = await computeShadowReport()
    return NextResponse.json(report)
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
