// NEXUS 3.2 — AI TRADING ARENA agent detail API
// GET /api/nexus/arena/agent?id=<agentId> → full agent dossier

import { NextRequest, NextResponse } from 'next/server'
import { buildAgentDetail } from '@/lib/nexus/engines/arena'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const payload = await buildAgentDetail(id)
    if (!payload) return NextResponse.json({ error: 'AGENT_NOT_FOUND' }, { status: 404 })
    return NextResponse.json(payload)
  } catch (err) {
    console.error('[NEXUS:ERR] arena: agent GET failed —', (err as Error).message)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
