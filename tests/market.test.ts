import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phase, key, claimDue, validAmount, visibleMarkets, series } from '../src/util'
import data from '../chain/snapshot.json'
import type { Snapshot } from '../src/model'
const snapshot = data as Snapshot
const m = snapshot.markets.find((m) => m.id === 1 && m.version === 2)!
test('trading and claim boundaries are mutually exclusive', () => {
  assert.equal(phase(m, m.opens - 1), 'Seeding')
  assert.equal(phase(m, m.opens), 'Open')
  assert.equal(phase(m, m.closes), 'Closed')
  assert.equal(phase(m, m.deadline), 'Refund')
  assert.equal(phase({ ...m, result: 'yes' }, m.deadline), 'Resolved')
  assert.equal(phase({ ...m, oracle: true, target: undefined }, m.opens), 'Awaiting price')
  assert.equal(phase({ ...m, seeded: 0 }, m.opens), 'Unfunded')
})
test('trade input accepts seven fractional digits and rejects malformed quantities', () => {
  for (const n of ['0', '-5', '1e5', '0.00000001', '10000000.1', 'Infinity', ''])
    assert.equal(validAmount(n), false, n)
  for (const n of ['10', '0.0000001', '1.03', '10000000']) assert.equal(validAmount(n), true, n)
})
test('bookmarks retain market identity across versions, and chart matches the current price', () => {
  const matches = visibleMarkets(snapshot, 'Saved', 'bitcoin', 'Featured', [key(m)], m.opens)
  assert.deepEqual(matches, [m])
  const chart = series(m, snapshot.activity)
  assert.ok(chart.length >= 12)
  assert.equal(chart.at(-1), m.yesPct)
})

test('a resolved position pays only the winning leg, and a timeout refunds the remaining basis', () => {
  const p = { id: m.id, version: m.version, deposited: 8, seeded: 5, yes: 12, no: 19, claimed: false }
  assert.equal(claimDue(m, p, m.closes), 0)
  assert.equal(claimDue(m, p, m.deadline), 13)
  assert.equal(claimDue(m, { ...p, refundable: 10 }, m.deadline), 10)
  const settled = { ...m, result: 'no' as const }
  assert.equal(claimDue(settled, p, m.deadline), 19)
  assert.equal(claimDue({ ...m, result: 'yes' }, p, m.deadline), 12)
  assert.equal(claimDue(settled, { ...p, claimed: true }, m.deadline), 0)
  assert.equal(claimDue(settled, undefined, m.deadline), 0)
})
