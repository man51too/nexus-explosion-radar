import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const category = sp.get('category') || ''
    const where = category ? { category } : {}
    const items = await db.newsItem.findMany({
      where,
      orderBy: { publishedAt: 'desc' },
      take: 80,
    })
    const categories = await db.newsItem.groupBy({ by: ['category'], _count: { _all: true } })
    return NextResponse.json({
      items: items.map(n => ({ ...n, matchedTokenIds: JSON.parse(n.matchedTokenIds || '[]') })),
      categories: categories.map(c => ({ category: c.category ?? 'UNCATEGORIZED', count: c._count._all })),
      sources: ['Cointelegraph', 'Decrypt'],
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
