import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET() {
  const items = await db.watchItem.findMany({ orderBy: { createdAt: 'desc' } })
  const tokens = await db.token.findMany({
    where: { id: { in: items.map(i => i.tokenId) } },
  })
  const noteMap = new Map(items.map(i => [i.tokenId, i.note]))
  return NextResponse.json({
    items: tokens.map(t => ({ ...t, note: noteMap.get(t.id) })),
  })
}

export async function POST(req: NextRequest) {
  try {
    const { tokenId, note } = await req.json()
    if (!tokenId) return NextResponse.json({ error: 'tokenId required' }, { status: 400 })
    await db.watchItem.upsert({
      where: { tokenId },
      update: { note: note || null },
      create: { tokenId, note: note || null },
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const tokenId = req.nextUrl.searchParams.get('tokenId')
    if (!tokenId) return NextResponse.json({ error: 'tokenId required' }, { status: 400 })
    await db.watchItem.delete({ where: { tokenId } }).catch(() => {})
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
