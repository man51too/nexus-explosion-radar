import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const q = sp.get('q') || ''
    const sort = sp.get('sort') || 'volume'
    const page = Math.max(0, parseInt(sp.get('page') || '0'))
    const pageSize = Math.min(100, parseInt(sp.get('pageSize') || '50'))

    const where: Prisma.CexTickerWhereInput = { exchange: 'binance' }
    if (q) where.OR = [{ symbol: { contains: q.toUpperCase() } }, { baseAsset: { contains: q.toUpperCase() } }]

    const orderBy: Prisma.CexTickerOrderByWithRelationInput =
      sort === 'gainers' ? { priceChangePercent24h: 'desc' }
      : sort === 'losers' ? { priceChangePercent24h: 'asc' }
      : sort === 'volume' ? { quoteVolumeUsd: 'desc' }
      : { quoteVolumeUsd: 'desc' }

    const [total, tickers] = await Promise.all([
      db.cexTicker.count({ where }),
      db.cexTicker.findMany({ where, orderBy, take: pageSize, skip: page * pageSize }),
    ])

    return NextResponse.json({ total, page, pageSize, tickers, exchange: 'binance' })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
