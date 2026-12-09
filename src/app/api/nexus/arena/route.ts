// NEXUS 3.2 — AI TRADING ARENA API
// GET  → full arena overview (agents, perf, leaderboard, feed, market brief)
// POST → {action: tick|reset|agent-pause|agent-resume|arena-pause|arena-resume|commentate}

import { NextRequest, NextResponse } from 'next/server'
import {
  ensureArena, maybeRunLazyTick, runArenaCycle, buildArenaOverview,
  resetArenaAccounts, setAgentStatus, setArenaStatus, generateArenaCommentary,
} from '@/lib/nexus/engines/arena'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await ensureArena()
    // lazy tick — keeps the arena alive even without the scheduler service
    await maybeRunLazyTick()
    const payload = await buildArenaOverview()
    return NextResponse.json(payload)
  } catch (err) {
    console.error('[NEXUS:ERR] arena: GET failed —', (err as Error).message)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({} as Record<string, unknown>))
    const action = typeof body?.action === 'string' ? body.action : ''
    const agentId = typeof body?.agentId === 'string' ? body.agentId : ''

    switch (action) {
      case 'tick': {
        const summary = await runArenaCycle()
        if (summary.skipped) {
          return NextResponse.json({ ok: true, skipped: true, reason: summary.reason ?? 'SKIPPED' })
        }
        return NextResponse.json({ ok: true, summary })
      }

      case 'reset': {
        // agentId optional → single agent reset, absent → full arena reset
        await resetArenaAccounts(agentId || undefined)
        return NextResponse.json({ ok: true })
      }

      case 'agent-pause':
      case 'agent-resume': {
        if (!agentId) return NextResponse.json({ error: 'agentId required' }, { status: 400 })
        const updated = await setAgentStatus(agentId, action === 'agent-pause' ? 'PAUSED' : 'ACTIVE')
        if (!updated) return NextResponse.json({ error: 'AGENT_NOT_FOUND' }, { status: 404 })
        return NextResponse.json({ ok: true })
      }

      case 'arena-pause': {
        await setArenaStatus('PAUSED')
        return NextResponse.json({ ok: true })
      }

      case 'arena-resume': {
        await setArenaStatus('LIVE')
        return NextResponse.json({ ok: true })
      }

      case 'commentate': {
        try {
          const commentary = await generateArenaCommentary()
          return NextResponse.json({ ok: true, commentary })
        } catch (err) {
          console.error('[NEXUS:ERR] arena: commentate failed —', (err as Error).message)
          return NextResponse.json({ error: 'LLM_UNAVAILABLE' }, { status: 503 })
        }
      }

      default:
        return NextResponse.json({ error: 'unknown action' }, { status: 400 })
    }
  } catch (err) {
    console.error('[NEXUS:ERR] arena: POST failed —', (err as Error).message)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
