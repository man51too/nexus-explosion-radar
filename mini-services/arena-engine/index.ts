// NEXUS 3.2 — ARENA ENGINE SCHEDULER (24/7 tick service, port 3060)
// Keeps the AI Trading Arena alive even when no browser is open:
//   - every 30s checks if a 10-minute arena cycle is due → POST {action:'tick'}
//   - every 2h → POST {action:'commentate'} (LLM arena analyst)
// All fetches are wrapped in try/catch — dev-server restarts must never crash this service.

const PORT = 3060
const TICK_CHECK_INTERVAL_MS = 30_000
const TICK_INTERVAL_MS = 600_000 // arena cycle every 10 minutes
const COMMENTATE_INTERVAL_MS = 2 * 60 * 60_000 // LLM analyst every 2 hours
const ARENA_API = 'http://localhost:3000/api/nexus/arena'

const bootAt = Date.now()
let lastTickAt = 0 // ms of last SUCCESSFUL tick dispatch (failures retry on the next 30s interval)
let lastResult: unknown = null
// first commentary ~5 min after boot (lets the first cycle produce fresh data), then every 2h
let lastCommentateAt = Date.now() - COMMENTATE_INTERVAL_MS + 5 * 60_000
let ticking = false

interface TickResult {
  ok?: boolean
  skipped?: boolean
  reason?: string
  summary?: { agentsRun?: number; opens?: number; closes?: number; considered?: number; durationMs?: number }
}

async function postArena(action: string): Promise<TickResult> {
  const res = await fetch(ARENA_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as TickResult
}

async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    const result = await postArena('tick')
    lastTickAt = Date.now()
    lastResult = result
    console.log('[ARENA-ENGINE] tick →', JSON.stringify(result).slice(0, 200))
  } catch (err) {
    console.error('[ARENA-ENGINE] tick failed (will retry next interval):', (err as Error).message)
  } finally {
    ticking = false
  }
}

async function commentate(): Promise<void> {
  try {
    const result = await postArena('commentate')
    lastCommentateAt = Date.now()
    console.log('[ARENA-ENGINE] commentate →', JSON.stringify(result).slice(0, 200))
  } catch (err) {
    // 503 LLM_UNAVAILABLE or dev-server down — retry on the next 30s interval
    console.error('[ARENA-ENGINE] commentate failed (will retry next interval):', (err as Error).message)
  }
}

Bun.serve({
  port: PORT,
  fetch(req) {
    const url = new URL(req.url)
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      const now = Date.now()
      return Response.json({
        ok: true,
        service: 'arena-engine',
        lastTickAt: lastTickAt > 0 ? new Date(lastTickAt).toISOString() : null,
        lastResult,
        nextTickInSec: lastTickAt > 0 ? Math.max(0, Math.ceil((lastTickAt + TICK_INTERVAL_MS - now) / 1000)) : 0,
        uptimeSec: Math.floor((now - bootAt) / 1000),
      })
    }
    return new Response('Not Found', { status: 404 })
  },
})

setInterval(() => {
  const now = Date.now()
  if (now - lastTickAt >= TICK_INTERVAL_MS) void tick()
  if (now - lastCommentateAt >= COMMENTATE_INTERVAL_MS) void commentate()
}, TICK_CHECK_INTERVAL_MS)

// one tick shortly after boot so a fresh deploy warms up immediately
setTimeout(() => void tick(), 10_000)

console.log(`[ARENA-ENGINE] NEXUS arena scheduler listening on :${PORT} (tick every ${TICK_INTERVAL_MS / 1000}s, commentary every ${COMMENTATE_INTERVAL_MS / 3600_000}h)`)
