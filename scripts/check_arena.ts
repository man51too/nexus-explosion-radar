import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
const agents = await db.arenaAgent.findMany()
const accounts = await db.arenaAccount.findMany()
const accMap = new Map(accounts.map(a => [a.agentId, a]))
for (const a of agents) {
  const acc = accMap.get(a.id)
  const snaps = await db.arenaEquitySnapshot.count({ where: { agentId: a.id } })
  const decs = await db.arenaDecision.count({ where: { agentId: a.id } })
  const poss = await db.arenaPosition.count({ where: { agentId: a.id } })
  console.log(a.slug, '| status:', a.status, '| cash:', acc?.cashUsd, '| resets:', acc?.resetCount, '| snaps:', snaps, '| decs:', decs, '| pos:', poss)
}
await db.$disconnect()
