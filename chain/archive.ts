import { v4Enabled } from '../src/version.ts'
import { contractId, publicSnapshot } from '../src/feed.ts'
import { writeFileSync, renameSync } from 'node:fs'
const versions = v4Enabled ? ([4, 3, 2, 1] as const) : ([3, 2, 1] as const)
const [snapshot, ...older] = await Promise.all(versions.map((version) => publicSnapshot(version)))
snapshot.contracts = Object.fromEntries(versions.map((v) => [v, contractId(v)]))
for (const existing of older) {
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
