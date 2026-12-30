import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cashoutProjection,
  liquidity,
  maximumSale,
  releaseProjection,
  sizedOrder,
  tradeHistory,
  volumeBars,
  windowedOdds,
} from '../src/depth.ts'
import type { Activity, Market, Position } from '../src/model'
import { buy, stroops, xlm, type Leg, type Trader } from '../src/replay'

const m: Market = {
  version: 2,
  id: 3,
  question: 'BTC above 100K?',
  asset: 'BTC',
  opens: 0,
  closes: 3600,
  deadline: 7200,
  result: null,
  oracle: false,
  resolver: 'creator',
  seeded: 200,
  reserve: 200,
  yesPct: 50,
  yesFace: 0,
  noFace: 0,
  yesUnits: '0',
  noUnits: '0',
  vault: 100,
  vaultTotal: 120,
}
function event(action: string, time: number, amount: number, yes: boolean, yesPct: number): Activity {
  return { address: 'alice', version: m.version, id: m.id, hash: action, time, amount, yes, action, yesPct }
}

test('odds and volume keep within-ledger order, market and contract boundaries', () => {
  const history = tradeHistory(m, [
    { ...event('buy', 2100, 30, true, 60), version: 1 },
    { ...event('buy', 2100, 25, true, 55), id: 5 },
    event('cashout', 2100, 15, true, 45),
    event('switch', 2100, 5, true, 45),
    event('take_back', 2100, 5, false, 40),
    event('reuse', 2000, 30, false, 35),
    event('buy', 1000, 20, true, 56),
    event('seed', 0, 200, true, 50),
  ])
  assert.deepEqual(
    history.map((x) => x.action),
    ['buy', 'reuse', 'take_back', 'switch'],
  )
  const { samples, trades, total, yes, start, end } = windowedOdds({ ...m, yesPct: 45 }, history, '15m', 2500)
  assert.deepEqual([total, yes, start, end], [35, 5, 1600, 2500])
  assert.deepEqual(
    samples.map((x) => x.price),
    [56, 35, 40, 45, 45],
  )
  assert.equal(windowedOdds(m, history, 'All', 4600).end, m.closes)
  assert.deepEqual(
    volumeBars(trades, start, end, true).map((b) => [b.yes, b.no]),
    [
      [0, 30],
      [5, 0],
    ],
  )
  assert.deepEqual(
    volumeBars(trades, start, end, false, 2).map((b) => [b.yes, b.no]),
    [
      [0, 30],
      [5, 0],
    ],
  )
  assert.deepEqual(
    volumeBars(trades, start, end, true, 1).map((b) => [b.count, b.yes, b.no]),
    [[2, 5, 30]],
  )
})

test('single fill odds, exact quote, impact and capped market', () => {
  const fill = sizedOrder(m, false, 20)!
  assert.deepEqual(fill.position, { yes: 0, no: 35.9663865, refund: 20 })
  assert.equal(fill.payout, 35.9663865)
  assert.ok(fill.yesPct < 50)
  assert.equal(fill.spot, 100 / 195)
  assert.ok(Math.abs(fill.effective - 20 / 35.9663865) < Number.EPSILON)
  assert.ok(fill.impact! > 0 && fill.impact! < sizedOrder(m, false, 40)!.impact!)
  assert.equal(sizedOrder(m, true, 20)!.payout, fill.payout)
  assert.equal(sizedOrder({ ...m, version: 1 }, false, 20), null)
  assert.equal(sizedOrder({ ...m, yesUnits: undefined }, false, 20), null)
  assert.equal(sizedOrder(m, true, 10000000), null)
  assert.equal(sizedOrder(m, true, 0.00000001), null)
})

const pool = {
  ...m,
  reserve: 300,
  yesFace: 80,
  noFace: 80,
  yesUnits: '8000000000000000',
  noUnits: '8000000000000000',
}
const p: Position = {
  id: 3,
  version: 2,
  seeded: 0,
  deposited: 50,
  claimed: false,
  yes: 40,
  no: 40,
  yesUnits: '4000000000000000',
  noUnits: '4000000000000000',
}
test('release and switch preserve payout floors, refund basis and LP ownership', () => {
  const release = { cost: 0, payout: 5, remainingYes: 35, remainingNo: 35, refund: 45 }
  assert.deepEqual(releaseProjection(pool, p, 5, release), { yes: 35, no: 35, refund: 45 })
  assert.deepEqual(releaseProjection(pool, { ...p, seeded: 100 }, 5, release), {
    yes: 145,
    no: 145,
    refund: 145,
  })
  const after = {
    ...pool,
    reserve: 295,
    yesFace: 75,
    noFace: 75,
    yesUnits: '7500000000000000',
    noUnits: '7500000000000000',
  }
  const payout = sizedOrder(after, false, 5)!.payout
  const switched = releaseProjection(pool, p, 5, { ...release, payout }, false)!
  assert.ok(switched.yes > 35 && switched.no > 35 && switched.refund === 50)
  assert.equal(releaseProjection(pool, p, 5, { ...release, refund: 46 }), null)
  assert.equal(releaseProjection(pool, p, 5, { ...release, remainingNo: 36 }), null)
  assert.equal(releaseProjection(pool, p, 5, release, true), null)
  assert.equal(releaseProjection(pool, { ...p, claimed: true }, 5, release), null)
  assert.equal(releaseProjection(pool, { ...p, version: 3 }, 5, release), null)
  assert.deepEqual(liquidity(pool, { ...p, seeded: 100 }), { share: 0.5, lpYes: 220, lpNo: 220, spent: 20 })
})

test('the contract hedge example reproduces the three-stroop residual', () => {
  const yes: Leg = { units: 0n, face: 0n },
    no: Leg = { units: 0n, face: 0n }
  const alice: Trader = { yes: 0n, no: 0n, deposited: 0n },
    bob = { ...alice }
  buy(stroops(200), stroops(100), yes, no, alice, false, stroops(20))
  buy(stroops(220), stroops(100), yes, no, bob, true, stroops(40))
  buy(stroops(260), stroops(100), yes, no, bob, false, stroops(100))
  const market = {
    ...m,
    reserve: 360,
    yesUnits: String(yes.units),
    noUnits: String(no.units),
    yesFace: xlm(yes.face),
    noFace: xlm(no.face),
  }
  const owner = { ...p, deposited: 20, yesUnits: String(alice.yes), noUnits: String(alice.no) }
  const preview = { cost: 7.5383123, payout: 20, remainingYes: 0.0000003, remainingNo: 9.0025887, refund: 0 }
  assert.deepEqual(releaseProjection(market, owner, 20, preview), {
    yes: 0.0000003,
    no: 9.0025887,
    refund: 0,
  })
})

test('full and partial cashouts retain LP payouts and require a matching funded bid', () => {
  const owner = { ...p, seeded: 100 }
  const q = { cash: 36, payout: 36 }
  assert.deepEqual(cashoutProjection(pool, owner, q), { yes: 110, no: 110, refund: 100 })
  const part = { cash: 9, payout: 9 }
  assert.equal(cashoutProjection(pool, owner, part, 2500), null)
  assert.deepEqual(cashoutProjection({ ...pool, version: 3 }, { ...owner, version: 3 }, part, 2500), {
    yes: 140,
    no: 140,
    refund: 137.5,
  })
  assert.equal(cashoutProjection({ ...pool, vault: 0 }, owner, q), null)
  assert.equal(cashoutProjection(pool, owner, part), null)
})

test('max cash-out finds the last affordable basis point and leaves LP shares alone', () => {
  const market = { ...pool, version: 3 as const, vault: 9.0035999 }
  const trader = { ...p, version: 3 as const, seeded: 100 }
  assert.deepEqual(maximumSale(market, trader), { bps: 2500, cash: 9 })
  assert.deepEqual(maximumSale({ ...market, vault: 9.0036 }, trader), { bps: 2501, cash: 9.0036 })
  assert.deepEqual(maximumSale({ ...market, vault: 36 }, trader), { bps: 10000, cash: 36 })
  assert.deepEqual(cashoutProjection(market, trader, { cash: 9, payout: 9 }, 2500), {
    yes: 140,
    no: 140,
    refund: 137.5,
  })
  assert.equal(maximumSale({ ...market, vault: 0.0035999 }, trader), null)
  assert.equal(maximumSale({ ...market, vault: 0 }, trader), null)
  assert.equal(maximumSale(market, { ...trader, claimed: true }), null)
  assert.equal(maximumSale(market, { ...trader, yesUnits: undefined }), null)
  assert.equal(maximumSale(pool, p), null)
})
