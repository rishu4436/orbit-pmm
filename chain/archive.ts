import { contractId, publicSnapshot } from '../src/feed.ts'
import { writeFileSync, renameSync } from 'node:fs'
const [snapshot, v2, v1] = await Promise.all([publicSnapshot(3), publicSnapshot(2), publicSnapshot(1)])
snapshot.contracts = { 1: contractId(1), 2: contractId(2), 3: contractId(3) }
for (const existing of [v2, v1]) {
  snapshot.markets.push(...existing.markets)
  snapshot.activity.push(...existing.activity)
  snapshot.ledger = Math.min(snapshot.ledger, existing.ledger)
}
snapshot.activity.sort((a, b) => b.time - a.time)
if (!snapshot.markets.length) throw Error('No markets found')
console.log(
  'Archived',
  snapshot.markets.length,
  'markets and',
  snapshot.activity.length,
  'events at ledger',
  snapshot.ledger,
)
writeFileSync('chain/snapshot.json.tmp', JSON.stringify(snapshot, null, 2) + '\n')
renameSync('chain/snapshot.json.tmp', 'chain/snapshot.json')
