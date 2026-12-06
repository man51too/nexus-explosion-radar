// NEXUS 2.0 DATA REPAIR — fix v1-era whale amounts stored without decimal division
// Rule §1.4: backup taken BEFORE running (db/custom.db.backup_<ts>).
// Rescales amountToken by 10^decimals (fetched live from RPC) and recomputes amountUsd.
// Rows whose corrected value falls below the $10K whale threshold are deleted
// (they would never have qualified as whale events).
// Poisoned SmartMoneyConsensus rows (absurd totals) are deleted and regenerate next cycle.

import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const RPC: Record<string, string> = {
  avalanche: 'https://avalanche-c-chain.publicnode.com',
  bsc: 'https://bsc.publicnode.com',
}

async function fetchDecimals(chain: string, address: string): Promise<number | null> {
  try {
    const res = await fetch(RPC[chain], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: address, data: '0x313ce567' }, 'latest'] }),
    })
    const j = (await res.json()) as { result?: string }
    const dec = j.result ? parseInt(j.result, 16) : null
    return dec !== null && dec >= 0 && dec <= 36 ? dec : null
  } catch { return null }
}

async function main() {
  const poisoned = await db.whaleActivity.findMany({ where: { amountUsd: { gt: 1e9 } } })
  console.log(`poisoned whaleActivity rows: ${poisoned.length}`)

  const tokens = [...new Set(poisoned.map(p => p.tokenId).filter(Boolean) as string[])]
  const decMap = new Map<string, number | null>()
  for (const tid of tokens) {
    const [chain, addr] = tid.split(':')
    const dec = await fetchDecimals(chain, addr)
    decMap.set(tid, dec)
    console.log(`  ${tid} -> decimals=${dec}`)
  }

  let fixed = 0, dropped = 0, keptNoDec = 0
  for (const row of poisoned) {
    if (!row.tokenId) continue
    const dec = decMap.get(row.tokenId)
    if (dec === null || dec === undefined) { keptNoDec++; continue } // do not guess
    const rawToken = row.amountToken ?? row.amountUsd / (row.priceUsd ?? 0)
    const amountToken = rawToken / Math.pow(10, dec)
    const amountUsd = amountToken * (row.priceUsd ?? 0)
    if (!isFinite(amountUsd) || amountUsd < 10_000) {
      await db.whaleActivity.delete({ where: { id: row.id } })
      dropped++
    } else {
      await db.whaleActivity.update({ where: { id: row.id }, data: { amountToken, amountUsd } })
      fixed++
    }
  }
  console.log(`fixed: ${fixed}, dropped (<$10K after rescale): ${dropped}, kept-no-decimals: ${keptNoDec}`)

  const badConsensus = await db.smartMoneyConsensus.deleteMany({ where: { totalBuyUsd: { gt: 1e9 } } })
  console.log(`deleted poisoned consensus events: ${badConsensus.count}`)

  // sanity: remaining absurd rows anywhere?
  const still = await db.whaleActivity.count({ where: { amountUsd: { gt: 1e9 } } })
  console.log(`remaining rows >$1B: ${still}`)
  const maxRow = await db.whaleActivity.findFirst({ orderBy: { amountUsd: 'desc' }, select: { amountUsd: true, tokenId: true } })
  console.log(`largest remaining whale swap: $${maxRow?.amountUsd?.toExponential(3)} (${maxRow?.tokenId?.slice(0, 30)})`)
}

main().then(() => db.$disconnect()).catch(e => { console.error(e); db.$disconnect(); process.exit(1) })
