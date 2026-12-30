import test from 'node:test'
import assert from 'node:assert/strict'
import { workerTarget } from '../rounds/target'
import { currentVersion, v4Id, v4Enabled } from '../src/version'
import { opening, scenario } from '../src/scenario'
import { previewEntry, growthPreview, replay } from '../src/replay'
import { riskTerms } from '../src/pricing'
import { maximumSale, sizedOrder } from '../src/depth.ts'
import { phase, tradingEnd } from '../src/util'
import type { Activity, Position } from '../src/model'

test('v4 worker requires an explicit deployment and older targets remain distinct', () => {
  assert.equal(workerTarget('3', '300').version, 3)
  if (!v4Enabled) {
    assert.equal(currentVersion, 3)
    assert.throws(v4Id, /no Testnet deployment/)
    assert.throws(() => workerTarget('4', '300'), /no Testnet deployment/)
  } else {
    assert.equal(currentVersion, 4)
    assert.equal(workerTarget('4', '300').manifest.contractId, v4Id())
  }
})

test('v4 matches Soroban quotes to one stroop including the protected sale boundary', () => {
  const m = { ...opening, closes: 500, deadline: 800, floorBps: 9000 }
  const a = previewEntry(m, true, 20, 100)!
  assert.equal(a.face, 356479061n)
  assert.equal(a.market.lpFees, 0.6)
  const t = riskTerms(a.market, false, 100)
  assert.deepEqual([t.shock, t.fee, t.limit], [877n, 589n, 570851400n])
  const b = previewEntry(a.market, false, 10, 100)!
  assert.deepEqual([b.fee, b.credit, b.face], [5890000n, 1472500n, 214723577n])
  assert.equal(sizedOrder(a.market, false, 10, undefined, 100)?.payout, 21.4723577)
  assert.deepEqual(growthPreview(m, true, 20, 10, 100), {
    current: 35.6479061,
    after: 35.7951561,
    credit: 0.14725,
  })
  const p: Position = {
    version: 4,
    id: 1,
    claimed: false,
    yes: 35.6479061,
    no: 0,
    seeded: 0,
    deposited: 20,
    yesUnits: String(a.owner.yes),
    noUnits: '0',
  }
  assert.deepEqual(maximumSale(a.market, p, 100), { bps: 4866, cash: 7.999704, discount: 1780 })
  assert.equal(maximumSale(a.market, p, 480), null)
  assert.equal(maximumSale({ ...a.market, vault: 79 }, p, 100), null)
})

test('v4 history reconciles fees and opposing claims and rejects incomplete data', () => {
  const a = previewEntry(opening, true, 20, 100)!
  const b = previewEntry(a.market, false, 10, 100)!
  const base = { version: 4 as const, id: 1, time: 100, hash: 'tx' }
  const history: Activity[] = [
    { ...base, address: 'b', action: 'buy', yes: false, amount: 10, fee: 0.589, credit: 0.14725 },
    { ...base, address: 'a', action: 'buy', yes: true, amount: 20, fee: 0.6, credit: 0 },
    { ...base, address: 'lp', action: 'seed', amount: 200 },
  ]
  assert.equal(replay(b.market, history, 'a')?.yes, 35.7951561)
  assert.equal(replay({ ...b.market, lpFees: 1 }, history, 'a'), null)
  delete history[0].fee
  assert.equal(replay(b.market, history, 'a'), null)
})

test('v4 depth, fading odds shock, wallet limits and closing guard change executable size', () => {
  const m = previewEntry(opening, true, 20, 100)!.market
  const hot = riskTerms(m, true, 100),
    cool = riskTerms(m, true, 1000),
    late = riskTerms(m, true, 3600)
  assert.ok(hot.fee > cool.fee && cool.fee > 300n && hot.limit < cool.limit)
  assert.equal(cool.shock, 0n)
  assert.ok(late.fee > cool.fee && late.limit < cool.limit && late.wallet < cool.wallet)
  assert.equal(riskTerms(m, true, 100, hot.wallet - 1n).limit, 1n)
  assert.equal(sizedOrder(opening, true, 50.0000001, undefined, 100), null)
  assert.equal(tradingEnd(m), 3640)
  assert.equal(phase(m, 3639), 'Open')
  assert.equal(phase(m, 3640), 'Locked')
  assert.equal(phase(m, 3700), 'Closed')
  assert.equal(previewEntry(m, true, 1, 3640), null)
  assert.equal(tradingEnd({ ...m, version: 3 }), 3700)
})

test('v4 simulator shows how the vault floor constrains the available exit', () => {
  assert.equal(scenario(0, true, 20, 3600, 7500).exit?.cash, 15.298)
  assert.equal(scenario(0, true, 20, 3600, 9000).exit?.bps, 4866)
  assert.equal(scenario(0, true, 20, 3600, 10000).exit, null)
  assert.equal(scenario(0, true, 20, 60, 7500).order, null)
})
