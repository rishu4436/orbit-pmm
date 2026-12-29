import { publicSnapshot } from '../src/feed.ts'
import deployment from './deployment.json'
import { writeFileSync } from 'node:fs'
const snapshot = await publicSnapshot(deployment.contractId ? 2 : 1)
if (deployment.contractId) {
  const legacy = await publicSnapshot(1).catch(() => null)
  if (legacy) {
    snapshot.markets.push(...legacy.markets)
    snapshot.activity.push(...legacy.activity)
    snapshot.activity.sort((a, b) => b.time - a.time)
  }
}
if (!snapshot.markets.length) throw Error('No markets found')
console.log(
  'Archived',
  snapshot.markets.length,
  'markets and',
  snapshot.activity.length,
  'events at ledger',
  snapshot.ledger,
)
console.log(snapshot.markets[0], snapshot.activity.slice(0, 1))
writeFileSync('chain/snapshot.json', JSON.stringify(snapshot, null, 2) + '\n')
