// NEXUS Realtime — socket.io service on port 3003
// Reads the shared SQLite DB (WAL mode) and pushes live updates to clients.
// DB is written by the Next.js scanner; this service is read-only on DB.

import { createServer } from 'http'
import { Server } from 'socket.io'
import { PrismaClient } from '@prisma/client'

const PORT = 3003
const DB_PATH = 'file:/home/z/my-project/db/custom.db'

const db = new PrismaClient({
  datasources: { db: { url: DB_PATH } },
  log: ['error'],
})

const httpServer = createServer()
const io = new Server(httpServer, {
  // DO NOT change the path, it is used by Caddy to forward the request to the correct port
  path: '/',
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000,
})

interface PulsePayload {
  ts: number
  activeTokens: number
  earlySignals: number
  confirmedSignals: number
  whaleEvents24h: number
  scannerLastCycle: string | null
  scannerUptimeMin: number | null
}

let lastPulse: PulsePayload | null = null
let lastSignalIds = new Set<string>()
let lastWhaleIds = new Set<string>()

async function collectAndEmit() {
  try {
    const [activeTokens, earlySignals, confirmedSignals, whaleEvents24h, signals, whales, heartbeat, missed] = await Promise.all([
      db.token.count({ where: { isActive: true } }),
      db.signal.count({ where: { type: 'EARLY_WARNING', status: { in: ['ACTIVE', 'CONFIRMED'] } } }),
      db.signal.count({ where: { type: 'CONFIRMED_TRIGGER', status: 'CONFIRMED' } }),
      db.whaleActivity.count({ where: { createdAt: { gte: new Date(Date.now() - 86400_000) } } }),
      db.signal.findMany({
        where: { status: { in: ['ACTIVE', 'CONFIRMED'] } },
        orderBy: { activatedAt: 'desc' },
        take: 30,
      }),
      db.whaleActivity.findMany({ orderBy: { createdAt: 'desc' }, take: 20 }),
      db.setting.findUnique({ where: { key: 'scanner_heartbeat' } }),
      db.systemEvent.findMany({ where: { component: 'missed-opportunity' }, orderBy: { createdAt: 'desc' }, take: 5 }),
    ])

    const hb = heartbeat ? JSON.parse(heartbeat.value) : null
    const pulse: PulsePayload = {
      ts: Date.now(),
      activeTokens, earlySignals, confirmedSignals, whaleEvents24h,
      scannerLastCycle: hb?.ts ? new Date(hb.ts).toISOString() : null,
      scannerUptimeMin: hb?.uptimeMin ?? null,
    }
    lastPulse = pulse
    io.emit('pulse', pulse)

    // new signals since last check
    const currentSignalIds = new Set(signals.map(s => s.id))
    const newSignals = signals.filter(s => !lastSignalIds.has(s.id))
    if (newSignals.length && lastSignalIds.size > 0) {
      io.emit('signals:new', newSignals.map(s => ({
        id: s.id, tokenId: s.tokenId, type: s.type, status: s.status,
        opportunityScore: s.opportunityScore, triggerReason: s.triggerReason,
        activatedAt: s.activatedAt, priceAtSignal: s.priceAtSignal,
      })))
    }
    lastSignalIds = currentSignalIds

    // new whale events
    const currentWhaleIds = new Set(whales.map(w => w.id))
    const newWhales = whales.filter(w => !lastWhaleIds.has(w.id))
    if (newWhales.length && lastWhaleIds.size > 0) {
      io.emit('whale:new', newWhales.slice(0, 5))
    }
    lastWhaleIds = currentWhaleIds

    if (missed.length) {
      io.emit('missed:opportunity', missed.map(m => ({ id: m.id, message: m.message, ts: m.createdAt })))
    }
  } catch (err) {
    console.error('[realtime] cycle error:', (err as Error).message)
  }
}

io.on('connection', socket => {
  console.log(`[realtime] client connected: ${socket.id}`)
  if (lastPulse) socket.emit('pulse', lastPulse)
  socket.on('disconnect', () => console.log(`[realtime] client disconnected: ${socket.id}`))
})

async function start() {
  await db.$connect().catch(err => {
    console.error('[realtime] DB connect failed (will retry):', err.message)
  })
  httpServer.listen(PORT, () => {
    console.log(`[realtime] NEXUS realtime service listening on :${PORT}`)
  })
  setInterval(collectAndEmit, 4000)
  void collectAndEmit()
}

void start()
