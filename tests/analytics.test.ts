import test from 'node:test'
import assert from 'node:assert/strict'
import archive from '../chain/snapshot.json'
import walkthrough from '../chain/walkthrough.json'
import type { Activity, Market, Snapshot } from '../src/model'
import { analyze, creatorRecord, leaders, performance } from '../src/analytics'
import { replay } from '../src/replay'

const sample = archive as Snapshot
const base: Market = {
  id: 1,
  version: 2,
  asset: 'OTHER',
  question: 'Example?',
  resolver: 'creator',
  oracle: false,
  opens: 100,
  closes: 200,
  deadline: 300,
  result: 'yes',
  seeded: 200,
  reserve: 220,
  yesPct: 50,
  yesFace: 35.9663865,
  noFace: 0,
  vault: 0,
}
function event(action: string, amount = 0, address = 'trader', time = 110): Activity {
  return { action, amount, address, time, id: 1, version: 2, hash: action + time, yes: true }
}
const seed = event('seed', 200, 'lp', 80)
const buy = event('buy', 20)
const resolved = event('resolve', 0, 'creator', 210)
const claim = event('claim', 35.9663865, 'trader', 250)
function snapshot(m: Market, events: Activity[]): Snapshot {
  return {
    ...sample,
    markets: [m],
    activity: events.map((e) => ({ ...e, id: m.id, version: m.version })),
  }
}

test('one-sided accuracy is measured at resolution, profit at claim, loss at settlement', () => {
  const s = snapshot(base, [resolved, buy, seed])
  const before = performance(analyze(s), 'trader', 300)
  assert.deepEqual([before.volume, before.pnl, before.accuracy], [20, null, 100])
  const paid = performance(analyze(snapshot(base, [claim, resolved, buy, seed])), 'trader', 300)
  assert.deepEqual([paid.wins, paid.scored, paid.trades, paid.pnl], [1, 1, 1, 15.9663865])
  const loss = snapshot({ ...base, result: 'no' }, [{ ...resolved, yes: false }, buy, seed])
  const lost = performance(analyze(loss), 'trader', 300)
  assert.deepEqual([lost.pnl, lost.wins, lost.accuracy], [-20, 0, 0])
})

test('LP and pledge amounts do not inflate returns, including combined LP + trader claims', () => {
  const events = [
    { ...claim, amount: 220 },
    resolved,
    event('pledge', 80),
    buy,
    { ...seed, address: 'trader' },
  ]
  const mixed = performance(analyze(snapshot(base, events)), 'trader', 300)
  assert.deepEqual([mixed.volume, mixed.pnl, mixed.wins], [20, 15.9663865, 1])
  const standalone = analyze(
    snapshot(base, [event('claim', 184.0336135, 'lp', 255), claim, resolved, buy, seed]),
  )
  assert.equal(standalone.records.has('lp'), false)
  assert.equal(standalone.missing, 0)
})

test('never count phantom P&L from incomplete market events, unmatched claim or legacy v1', () => {
  for (const events of [
    [claim, resolved, buy],
    [claim, buy, seed],
    [resolved, seed],
    [{ ...claim, amount: 50 }, resolved, buy, seed],
    [],
  ]) {
    const h = analyze(snapshot(base, events))
    assert.equal(h.missing, 1)
    assert.equal(h.records.size, 0)
  }
  const v1 = analyze(snapshot({ ...base, version: 1 }, [claim, resolved, buy, seed]))
  assert.equal(v1.records.size, 0)
})

test('switch, Take Back and exit use net cost basis. A sale never counts as a losing prediction', () => {
  const take = (amount: number, time: number) => ({
    ...event('take_back', amount, 'trader', time),
    face: 0,
  })
  const release = take(5, 150)
  const events = [
    event('cashout', 53.6813431, 'trader', 160),
    { ...event('switch', 5, 'trader', 150), yes: false, hash: release.hash },
    release,
    take(15, 140),
    take(5, 130),
    { ...event('buy', 40, 'trader', 120), yes: false },
    event('buy', 40),
    event('fund', 100, 'lp', 85),
    seed,
  ]
  const m = {
    ...base,
    result: null,
    reserve: 260,
    vault: 46.3186569,
    vaultOpen: false,
    yesFace: 43.4180526,
    noFace: 71.9080872,
  }
  const h = analyze(snapshot(m, events))
  const p = performance(h, 'trader', 300)
  assert.deepEqual([p.volume, p.trades, p.pnl, p.accuracy], [85, 3, -6.3186569, null])
  assert.equal(analyze(snapshot(m, events.slice(1))).missing, 1)
})

test('v3 partial vault sale removes proportional units and basis before settlement', () => {
  const partial = { ...event('partial', 4.5, 'trader', 150), bps: 2500 }
  const events = [
    { ...claim, amount: 26.9747898 },
    resolved,
    partial,
    event('comment'),
    event('order'),
    buy,
    event('fund', 100, 'lp', 85),
    seed,
  ]
  const m: Market = { ...base, version: 3, vault: 95.5, vaultOpen: false }
  const s = snapshot(m, events)
  const p = performance(analyze(s), 'trader', 300)
  assert.deepEqual([p.pnl, p.accuracy, p.trades, p.realized.length], [11.4747898, 100, 1, 2])
  assert.equal(replay(m, s.activity, 'trader')?.yes, 26.9747898)
  assert.equal(
    analyze(
      snapshot(
        m,
        events.map((e) => (e.action === 'partial' ? { ...e, bps: 10001 } : e)),
      ),
    ).missing,
    1,
  )
})

test('reconciled Testnet walkthrough counts reinvested principal once on its destination', () => {
  const owner = sample.activity.find((e) => walkthrough.transactions[0].endsWith(e.hash))!.address
  const h = analyze(sample)
  const cutoff = sample.activity.find((e) => walkthrough.transactions.at(-1)!.endsWith(e.hash))!.time
  const p = performance(h, owner, cutoff)
  assert.deepEqual([p.trades, p.volume, p.pnl, p.accuracy], [2, 24, null, null])
})

test('rolling periods use actual transaction times for returns and outcomes, not original order times', () => {
  const now = 60 * 86400
  const h = analyze(
    snapshot(base, [{ ...claim, time: now - 2 }, { ...resolved, time: now - 10 * 86400 }, buy, seed]),
  )
  const weekly = leaders(h, now, 'Week', 'Realized P&L')[0]
  assert.deepEqual([weekly.pnl, weekly.trades, weekly.scored], [15.9663865, 0, 0])
  assert.equal(leaders(h, now, 'Month', 'Accuracy')[0].accuracy, 100)
  assert.equal(leaders(h, now, 'All time', 'Volume')[0].volume, 20)
  assert.deepEqual(leaders(h, now + 8 * 86400, 'Week', 'Volume'), [])
})

test('refunds and invalid outcomes do not change prediction accuracy. Grouped creator markets count once', () => {
  const timedOut = { ...base, result: null }
  const refundEvents = [{ ...claim, amount: 20, time: 305 }, buy, seed]
  for (const market of [timedOut, { ...timedOut, invalid: true }]) {
    const p = performance(analyze(snapshot(market, refundEvents)), 'trader', 310)
    assert.deepEqual([p.accuracy, p.pnl], [null, null])
  }
  const group = { first: 2, count: 2 } as NonNullable<Market['review']>
  const markets = [
    base,
    { ...timedOut, id: 2, review: group },
    { ...timedOut, id: 3, review: group },
    { ...base, id: 4, oracle: true },
    { ...timedOut, id: 5, invalid: true },
    { ...timedOut, id: 6, deadline: 500 },
  ]
  const r = creatorRecord({ ...sample, markets }, 'creator', 310)
  assert.deepEqual([r.markets.length, r.resolved, r.pending, r.invalid, r.expired], [4, 1, 1, 1, 1])
})
