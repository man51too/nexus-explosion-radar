import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'
import { validateRuleTree, ruleTreeToWhere, RULE_FIELDS, type RuleGroup } from '@/lib/nexus/scanner-v3'

export const dynamic = 'force-dynamic'

// CUSTOM SCANNER RULE BUILDER (SECTION 12) — CRUD + validation + live match preview

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams
    const rules = await db.scannerRule.findMany({ orderBy: { createdAt: 'desc' }, take: 100 })
    if (sp.get('fields') === '1') {
      return NextResponse.json({ rules, fields: RULE_FIELDS })
    }
    return NextResponse.json({ rules, fields: RULE_FIELDS })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const action = body.action || ''

    if (action === 'validate') {
      const v = validateRuleTree(body.rule)
      return NextResponse.json(v, { status: v.valid ? 200 : 400 })
    }
    if (action === 'preview') {
      const v = validateRuleTree(body.rule)
      if (!v.valid) return NextResponse.json({ error: v.error }, { status: 400 })
      const where: Prisma.TokenWhereInput = {
        AND: [{ availability: 'ACTIVE' }, { priceUsd: { not: null } }, ruleTreeToWhere(body.rule as RuleGroup)],
      }
      const t0 = Date.now()
      const [count, sample] = await Promise.all([
        db.token.count({ where }),
        db.token.findMany({ where, orderBy: { volumeH24: 'desc' }, take: 10, select: { id: true, symbol: true, name: true, chainId: true, liquidityUsd: true, volumeH24: true, opportunityScore: true } }),
      ])
      return NextResponse.json({ count, sample, durationMs: Date.now() - t0 })
    }
    if (action === 'create') {
      if (!body.name || !body.rule) return NextResponse.json({ error: 'name and rule required' }, { status: 400 })
      const v = validateRuleTree(body.rule)
      if (!v.valid) return NextResponse.json({ error: v.error }, { status: 400 })
      const rule = await db.scannerRule.create({
        data: {
          name: String(body.name).slice(0, 100),
          description: body.description ? String(body.description).slice(0, 300) : null,
          ruleJson: JSON.stringify(body.rule),
          enabled: body.enabled !== false,
          cooldownMin: isFinite(body.cooldownMin) ? Math.max(1, Math.min(1440, body.cooldownMin)) : 15,
        },
      })
      return NextResponse.json({ rule })
    }
    if (action === 'update') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      const data: Prisma.ScannerRuleUpdateInput = {}
      if (body.name) data.name = String(body.name).slice(0, 100)
      if (body.description !== undefined) data.description = String(body.description).slice(0, 300)
      if (body.rule) {
        const v = validateRuleTree(body.rule)
        if (!v.valid) return NextResponse.json({ error: v.error }, { status: 400 })
        data.ruleJson = JSON.stringify(body.rule)
      }
      if (body.enabled !== undefined) data.enabled = !!body.enabled
      if (body.cooldownMin !== undefined && isFinite(body.cooldownMin)) data.cooldownMin = Math.max(1, Math.min(1440, body.cooldownMin))
      const rule = await db.scannerRule.update({ where: { id: body.id }, data })
      return NextResponse.json({ rule })
    }
    if (action === 'delete') {
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      await db.scannerRule.delete({ where: { id: body.id } })
      return NextResponse.json({ ok: true })
    }
    if (action === 'run') {
      // manual run of one rule (the background scanner also runs enabled rules every 2 min)
      if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
      const rule = await db.scannerRule.findUnique({ where: { id: body.id } })
      if (!rule) return NextResponse.json({ error: 'rule not found' }, { status: 404 })
      let tree: RuleGroup
      try { tree = JSON.parse(rule.ruleJson) } catch { return NextResponse.json({ error: 'stored rule is corrupt' }, { status: 500 }) }
      const v = validateRuleTree(tree)
      if (!v.valid) return NextResponse.json({ error: `stored rule invalid: ${v.error}` }, { status: 500 })
      const where: Prisma.TokenWhereInput = {
        AND: [{ availability: 'ACTIVE' }, { priceUsd: { not: null } }, ruleTreeToWhere(tree)],
      }
      const matches = await db.token.findMany({
        where, orderBy: { volumeH24: 'desc' }, take: 200,
        select: { id: true, symbol: true, name: true, chainId: true, liquidityUsd: true, volumeH24: true, opportunityScore: true, tier: true, freshnessState: true, supportLevel: true },
      })
      await db.scannerRule.update({
        where: { id: rule.id },
        data: { lastRunAt: new Date(), lastMatchCount: matches.length, lastMatchIds: JSON.stringify(matches.map(m => m.id)) },
      })
      return NextResponse.json({ count: matches.length, matches })
    }
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
