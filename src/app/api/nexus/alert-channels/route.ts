import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// ALERT AUTOMATION CHANNELS (SECTION 13) — in-app always on; Telegram / Email /
// Webhook delivery with CONFIRMED delivery tracking. Never claim delivery without
// confirmation; NOT_CONFIGURED is reported honestly.

export async function GET() {
  try {
    const [channels, deliveries] = await Promise.all([
      db.alertChannel.findMany({ orderBy: { createdAt: 'desc' } }),
      db.alertDelivery.findMany({
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
    ])
    const alertIds = [...new Set(deliveries.map(d => d.alertEventId))]
    const alerts = alertIds.length ? await db.alertEvent.findMany({ where: { id: { in: alertIds } }, select: { id: true, category: true, title: true, createdAt: true } }) : []
    const alertMap = new Map(alerts.map(a => [a.id, a]))
    return NextResponse.json({
      channels: channels.map(c => {
        let cfg: Record<string, unknown> = {}
        try { cfg = JSON.parse(c.config || '{}') } catch { cfg = {} }
        return {
          id: c.id, type: c.type, name: c.name, enabled: c.enabled,
          deliveriesConfirmed: c.deliveriesConfirmed, deliveriesFailed: c.deliveriesFailed,
          lastDeliveryAt: c.lastDeliveryAt, lastError: c.lastError, createdAt: c.createdAt,
          hasWebhookUrl: c.type === 'WEBHOOK' && !!cfg.url,
          hasTelegramConfig: c.type === 'TELEGRAM' && !!(cfg.botToken && cfg.chatId),
        }
      }),
      deliveries: deliveries.map(d => ({
        ...d,
        alert: alertMap.get(d.alertEventId) ?? null,
      })),
      stats: {
        totalAlerts24h: await db.alertEvent.count({ where: { createdAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
        deduped: await db.alertEvent.count({ where: { cooldownUntil: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
        confirmed: await db.alertDelivery.count({ where: { status: 'CONFIRMED', createdAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
        failed: await db.alertDelivery.count({ where: { status: 'FAILED', createdAt: { gte: new Date(Date.now() - 24 * 3.6e6) } } }),
      },
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    if (body.action === 'create') {
      const type = String(body.type || '')
      if (!['TELEGRAM', 'EMAIL', 'WEBHOOK'].includes(type)) return NextResponse.json({ error: 'invalid channel type' }, { status: 400 })
      if (!body.name) return NextResponse.json({ error: 'name required' }, { status: 400 })
      const config: Record<string, string> = {}
      if (type === 'WEBHOOK') {
        if (!body.url || !/^https?:\/\//.test(body.url)) return NextResponse.json({ error: 'valid webhook url required' }, { status: 400 })
        config.url = body.url
        if (body.secret) config.secret = String(body.secret)
      } else if (type === 'TELEGRAM') {
        if (body.botToken) config.botToken = String(body.botToken)
        if (body.chatId) config.chatId = String(body.chatId)
      }
      const channel = await db.alertChannel.create({
        data: { type, name: String(body.name).slice(0, 100), config: JSON.stringify(config), enabled: !!body.enabled },
      })
      return NextResponse.json({ channel })
    }
    if (body.action === 'update') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      const channel = await db.alertChannel.findUnique({ where: { id: body.id } })
      if (!channel) return NextResponse.json({ error: 'channel not found' }, { status: 404 })
      const cfg = JSON.parse(channel.config || '{}')
      if (body.url !== undefined) cfg.url = body.url
      if (body.secret !== undefined) cfg.secret = body.secret
      if (body.botToken !== undefined) cfg.botToken = body.botToken
      if (body.chatId !== undefined) cfg.chatId = body.chatId
      const updated = await db.alertChannel.update({
        where: { id: body.id },
        data: { config: JSON.stringify(cfg), ...(body.name ? { name: String(body.name).slice(0, 100) } : {}), ...(body.enabled !== undefined ? { enabled: !!body.enabled } : {}) },
      })
      return NextResponse.json({ channel: updated })
    }
    if (body.action === 'delete') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      await db.alertDelivery.deleteMany({ where: { channelId: body.id } })
      await db.alertChannel.delete({ where: { id: body.id } })
      return NextResponse.json({ ok: true })
    }
    if (body.action === 'test') {
      // test delivery: creates a real alert event and attempts delivery through the channel
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      const channel = await db.alertChannel.findUnique({ where: { id: body.id } })
      if (!channel) return NextResponse.json({ error: 'channel not found' }, { status: 404 })
      const testAlert = await db.alertEvent.create({
        data: {
          category: 'CHANNEL_TEST', stage: 'CONFIRMED',
          title: `Test delivery — ${channel.name}`,
          body: 'This is a NEXUS test alert. If you received this, the channel is working.',
          dedupKey: `test:${channel.id}:${Date.now()}`,
        },
      })
      const { cycleAlertDelivery } = await import('@/lib/nexus/scanner-v3')
      // enable the channel temporarily for the test attempt if it was disabled
      if (!channel.enabled) await db.alertChannel.update({ where: { id: channel.id }, data: { enabled: true } })
      await cycleAlertDelivery()
      if (!channel.enabled) await db.alertChannel.update({ where: { id: channel.id }, data: { enabled: false } })
      const delivery = await db.alertDelivery.findUnique({ where: { alertEventId_channelId: { alertEventId: testAlert.id, channelId: channel.id } } })
      return NextResponse.json({
        ok: true,
        status: delivery?.status ?? 'NO_ATTEMPT',
        error: delivery?.error ?? null,
        note: delivery?.status === 'CONFIRMED'
          ? 'delivery confirmed by the endpoint'
          : delivery?.status === 'NOT_CONFIGURED'
            ? 'channel is missing required configuration (bot token / chat id / url)'
            : 'delivery was attempted but NOT confirmed — check the error field',
      })
    }
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
