import walkthrough from '../chain/walkthrough.json'
import assert from 'node:assert/strict'
import test from 'node:test'
import snapshot from '../chain/snapshot.json'
import receipts from './browser-receipts.json'
import type { Activity, Snapshot } from '../src/model'
import { replay, growthPreview } from '../src/replay'

const { activity, markets } = snapshot as Snapshot
const first = markets.find((m) => m.id === 1 && m.version === 2)!
const second = markets.find((m) => m.id === 2 && m.version === 2)!

test('all seeded v2 markets reconcile independently, even when v1 ids overlap', () => {
  for (const m of markets.filter((m) => m.version === 2 && m.seeded > 0)) {
    const users = new Set(
      activity.filter((e) => e.id === m.id && e.version === 2).map((e) => e.address),
    )
    let y = 0,
      n = 0
    for (const address of users) {
      const receipt = replay(m, activity, address)
      assert.ok(receipt)
      y += Math.round(receipt.yes * 1e7)
      n += Math.round(receipt.no * 1e7)
      for (const change of receipt.log) {
        assert.ok(change.yes >= 0 && change.no >= 0)
        assert.ok(change.deltaYes !== 0 || change.deltaNo !== 0)
      }
    }
    // No more than one stroop per holder is lost to integer prorating.
    if (!activity.some((e) => e.id === m.id && e.action === 'cashout')) {
      for (const diff of [Math.round(m.yesFace * 1e7) - y, Math.round(m.noFace * 1e7) - n]) {
        assert.ok(diff >= 0 && diff < users.size)
      }
    }
  }
})

test('the two browser trades, release and atomic reuse match the Testnet position reads', () => {
  const [a, b, take, reuse] = receipts.map((r) => r.url.split('/').pop()!)
  const address = activity.find((e) => e.hash === a)!.address
  const source = replay(first, activity, address)!
  const dest = replay(second, activity, address)!
  // Zero in on this receipt even when a later snapshot includes additional activity.
  const rows = source.log.filter((r) => [a, b, take, reuse].includes(r.event.hash))
  assert.deepEqual(
    rows.map((r) => r.event.hash),
    [reuse, take, b, a],
  )
  assert.deepEqual(
    rows.map((r) => [r.deltaYes, r.deltaNo]),
    [
      [-0.5, -0.5],
      [-1, -1],
      [0.0020154, 12.2614106],
      [5.7232221, 0],
    ],
  )
  assert.deepEqual([rows[0].yes, rows[0].no], [4.2252375, 10.7614106])
  const addition = dest.log.find((r) => r.event.hash === reuse)!
  assert.equal(addition.event.action, 'reuse')
  assert.deepEqual([addition.yes, addition.no], [0, 0.9922296])
})

function event(
  action: string,
  amount: number,
  address = 'alice',
  yes = false,
  face?: number,
): Activity {
  return { version: 2, id: 1, time: 1, hash: action + amount, address, action, amount, yes, face }
}
const seed = event('seed', 200, 'lp')
const hedge = [
  event('take_back', 20, 'alice', false, 7.5383123),
  event('buy', 100, 'bob'),
  event('buy', 40, 'bob', true),
  event('buy', 20, 'alice', false, 35.9663865),
  seed,
]
const afterHedge = { ...first, seeded: 200, reserve: 340, yesFace: 79.5477366, noFace: 175.2609083 }

test('one-sided Take Back uses its hedge cost and preserves the 3 stroop residual', () => {
  const p = replay(afterHedge, hedge, 'alice')!
  assert.deepEqual([p.yes, p.no], [0.0000003, 9.0025887])
  assert.deepEqual(
    p.log.map((x) => x.event),
    [hedge[0], hedge[2], hedge[3]],
  )
  assert.equal(p.log[1].deltaNo, 0.5290482)
  const bob = replay(afterHedge, hedge, 'bob')!
  assert.equal(bob.log[0].event.action, 'take_back')
  assert.ok(bob.log[0].deltaNo > 0)
  assert.deepEqual(replay(afterHedge, hedge, 'lp'), { yes: 0, no: 0, log: [] })
})

test('switch has two ordered events, cashout moves both legs to the vault, LP claim is separate', () => {
  // Standalone QA contract market 1, using the event values at the Testnet receipt hashes.
  const release = event('take_back', 5, 'alice', false, 0)
  const switched = { ...event('switch', 5, 'alice', false, 8.7474995), hash: release.hash }
  const events = [
    event('claim', 216.5819474),
    event('collect', 89.7367095),
    event('cashout', 53.6813431),
    switched,
    release,
    event('take_back', 15, 'alice', false, 0),
    event('take_back', 5, 'alice', false, 0),
    event('buy', 40),
    event('buy', 40, 'alice', true),
    event('fund', 100),
    seed,
  ]
  const m = {
    ...first,
    seeded: 200,
    reserve: 260,
    vault: 46.3186569,
    yesFace: 43.4180526,
    noFace: 71.9080872,
  }
  assert.equal(
    replay(
      m,
      events.filter((e) => e.action !== 'cashout'),
      'alice',
    ),
    null,
  )
  const p = replay(m, events, 'alice')!
  assert.deepEqual([p.yes, p.no], [0, 0])
  assert.deepEqual(
    p.log.slice(0, 3).map((r) => r.event.action),
    ['cashout', 'switch', 'take_back'],
  )
  assert.deepEqual([p.log[0].deltaYes, p.log[0].deltaNo], [-43.4180526, -71.9080872])
  assert.deepEqual([p.log[1].deltaYes, p.log[1].deltaNo], [0.0755925, 8.7474995])
})

test('incomplete, unsupported or inconsistent history is not shown', () => {
  const m = afterHedge
  assert.equal(replay({ ...m, version: 1 }, hedge, 'alice'), null)
  assert.equal(replay(m, hedge.slice(0, -1), 'alice'), null)
  assert.equal(replay(m, hedge.slice(1), 'alice'), null)
  assert.equal(replay(m, [event('unknown', 1), ...hedge], 'alice'), null)
  assert.equal(replay(m, [event('take_back', 20), ...hedge.slice(1)], 'alice'), null)
  assert.equal(replay(m, [event('buy', NaN), ...hedge], 'alice'), null)
  assert.equal(replay(m, [event('buy', 0), ...hedge], 'alice'), null)
  for (const key of ['yesFace', 'noFace', 'reserve', 'seeded'] as const) {
    assert.equal(replay({ ...m, [key]: m[key] + 0.0000001 }, hedge, 'alice'), null)
  }
})

test('opposing stake projection matches the confirmed v2 reward example', () => {
  const m = { ...first, reserve: 200, seeded: 200, yesFace: 0, noFace: 0, yesUnits: '0', noUnits: '0' }
  assert.deepEqual(growthPreview(m, false, 20, 40), {
    current: 35.9663865,
    after: 36.4954347,
    credit: 0.5290482,
  })
})

test('walkthrough demonstrates an opposing credit, unchanged same-side claim and atomic reinvestment', () => {
  const [buy, opposing, sameSide, take, route] = walkthrough.transactions.map((url) =>
    url.split('/').at(-1)!,
  )
  const event = (hash: string) =>
    activity.find((e) => e.hash === hash && e.id === 2 && e.version === 2)!
  const owner = event(buy).address
  const receipt = replay(second, activity, owner)!
  const after = (hash: string) => receipt.log.find((r) => r.event.hash === hash)
  assert.equal(after(buy)?.no, 37.5497458)
  assert.equal(after(opposing)?.deltaNo, 0.1969022)
  assert.equal(after(opposing)?.no, 37.746648)
  assert.deepEqual([event(sameSide).amount, event(sameSide).yes], [100, false])
  assert.equal(after(sameSide), undefined)
  assert.equal(after(take)?.no, 30.2386269)
  assert.equal(after(route)?.no, 22.6190422)
  const dest = replay(first, activity, owner)!.log.find((r) => r.event.hash === route)!
  assert.deepEqual([dest.event.amount, dest.deltaYes], [4, 5.7740713])
})
