import assert from 'node:assert/strict'
import test from 'node:test'
import saved from '../chain/snapshot.json'
import { category, featured, marketStats, ranked } from '../src/discovery'
import { checkAlerts, type Alerts } from '../src/alerts'
import { claimDue, key, phase } from '../src/util'
import { replay } from '../src/replay'
import { contractId } from '../src/feed'
import type { Snapshot, Market } from '../src/model'
const s = saved as Snapshot
const m = s.markets.find((x) => x.id === 1 && x.version === 3)!
test('replay compares the same stake with the same historical orders at each step', () => {
  const record = featured(s)!
  assert.deepEqual(
    record.series.map((x) => x.event.amount),
    [20, 40, 100],
  )
  assert.deepEqual(
    record.series.map((x) => x.orbit),
    [37.5497458, 37.746648, 37.746648],
  )
  assert.deepEqual(
    record.series.map((x) => x.shared.toFixed(4)),
    ['38.3002', '41.1935', '35.5644'],
  )
  assert.equal(featured({ ...s, activity: [] }), undefined)
})
test('v3 and older ledgers remain addressable separately, including linked outcome rules', () => {
  assert.equal(new Set([contractId(1), contractId(2), contractId(3)]).size, 3)
  assert.equal(s.contracts?.[3] ?? s.contract, contractId(3))
  assert.equal(m.review!.first, 1)
  const choices = s.markets.filter((x) => x.version === 3 && x.review?.first === 4)
  assert.equal(choices.length, 3)
  assert.ok(choices.every((x) => x.review?.count === 3 && x.review.arbiter !== x.resolver))
  const resolved = s.markets.find((x) => x.id === 8 && x.version === 3)!
  assert.equal(resolved.result, 'yes')
  assert.ok(resolved.review?.challenger)
  assert.ok(resolved.review?.ruling)
  const events = s.activity.filter((x) => key(x) === key(resolved))
  for (const act of [
    'propose',
    'dispute',
    'ruling',
    'partial',
    'comment',
    'order',
    'filled',
    'cancelled',
    'claim',
    'execute',
  ]) {
    assert.ok(
      events.some((e) => e.action === act),
      act,
    )
  }
  assert.equal(events.find((e) => e.action === 'partial')?.bps, 2500)
  assert.ok(replay(resolved, events, events.find((e) => e.action === 'partial')!.address))
})
test('invalid outcomes permit immediate refund of the remaining stake', () => {
  const invalid = { ...m, invalid: true }
  assert.equal(phase(invalid, invalid.closes), 'Refund')
  assert.equal(
    claimDue(
      invalid,
      {
        id: m.id,
        version: m.version,
        yes: 12,
        no: 0,
        deposited: 5,
        seeded: 0,
        refundable: 3,
        claimed: false,
      },
      invalid.closes,
    ),
    3,
  )
})
test('price alerts only trigger once after a crossing on the exact market', () => {
  const t = m.opens + 5,
    id = key(m)
  const state: Alerts = {
    rules: [
      { id, kind: 'above', limit: 75, armed: false },
      { id, kind: 'result', limit: 0, armed: true },
    ],
    inbox: [],
  }
  const priced: Market = { ...m, yesPct: 85 }
  assert.equal(checkAlerts(state, [priced], t), state)
  const waiting = checkAlerts(state, [{ ...priced, yesPct: 60 }], t + 1)
  assert.equal(waiting.rules[0].armed, true)
  assert.equal(checkAlerts(waiting, [{ ...priced, version: 2 }], t + 2), waiting)
  const hit = checkAlerts(waiting, [priced], t + 3)
  assert.equal(hit.inbox.length, 1)
  assert.equal(checkAlerts(hit, [priced], t + 4), hit)
  const done = checkAlerts(hit, [{ ...priced, result: 'yes' }], m.closes + 12)
  assert.equal(done.rules.length, 0)
  assert.equal(done.inbox.length, 2)
})
test('trending ranks recent filled stake and excludes volume from deposits and unfilled orders', () => {
  const next = { ...m, id: 5 }
  const t = m.opens + 10_000
  const base = {
    version: m.version,
    id: m.id,
    hash: 'example',
    time: t,
    address: 'test',
    amount: 5,
    action: 'buy',
  }
  const stats = marketStats(
    [
      base,
      { ...base, id: 5, time: t - 3601, amount: 7 },
      { ...base, id: 5, action: 'order', amount: 200 },
      { ...base, action: 'seed', amount: 500 },
    ],
    t,
  )
  assert.equal(category(m), 'Technology')
  assert.equal(stats.get(key(m))!.volume, 5)
  assert.equal(ranked([next, m], stats, t, 'Trending')[0], m)
  assert.equal(ranked([next, m], stats, t, 'Volume')[0], next)
})
