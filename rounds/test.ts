import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eligible, schedule, PERIOD, observationAction } from './schedule.ts'

const t = 1798555500
test('recurring rounds use UTC quarter hours and leave time for funding', () => {
  assert.equal(schedule(t).boundary, t)
  assert.equal(schedule(t).next, t + PERIOD)
  assert.equal(schedule(t + PERIOD - 91).next, t + PERIOD)
  assert.equal(schedule(t + PERIOD - 90).next, t + 2 * PERIOD)
  assert.equal(schedule(t + PERIOD - 1).sleep, 1)
  assert.equal(schedule(t + PERIOD).boundary, t + PERIOD)
  for (let i = 0; i < 86400; i++) {
    const plan = schedule(t + i)
    assert.equal(plan.next % PERIOD, 0)
    assert.ok(plan.next > t + i + 90)
    assert.ok(plan.sleep > 0 && plan.sleep <= plan.boundary + PERIOD - t - i)
  }
})
test('only an exact, positive, fresh boundary observation can enter the contract', () => {
  const data = { timestamp: BigInt(t), price: 10910432881587n }
  assert.ok(eligible(data, t, t))
  assert.ok(eligible(data, t, t + 299))
  assert.ok(!eligible(data, t, t + 300))
  assert.ok(!eligible(data, t, t - 1))
  assert.ok(!eligible(undefined, t, t))
  assert.ok(!eligible(null, t, t))
  assert.ok(!eligible({ ...data, price: 0n }, t, t))
  assert.ok(!eligible({ ...data, price: -1n }, t, t))
  assert.ok(!eligible({ ...data, timestamp: BigInt(t - 300) }, t, t))
  assert.ok(!eligible({ ...data, timestamp: BigInt(t + 1) }, t, t))
  assert.ok(!eligible({ ...data, timestamp: BigInt(t + 1) }, t + 1, t + 1))
})
test('new and past rounds cannot be confused, replayed or settled without an open', () => {
  const initial = {
    opens: BigInt(t),
    closes: BigInt(t + PERIOD),
    seeded: 100n,
    open_price: 0n,
    result: 0,
  }
  const active = { ...initial, open_price: 10910432881587n }
  assert.equal(observationAction(initial, t), 'start_round')
  assert.equal(observationAction(active, t + PERIOD), 'settle')
  assert.equal(observationAction({ ...initial, seeded: 0n }, t), undefined)
  assert.equal(observationAction(initial, t + PERIOD), undefined)
  assert.equal(observationAction(active, t), undefined)
  assert.equal(observationAction(active, t + 2 * PERIOD), undefined)
  assert.equal(observationAction({ ...active, result: 1 }, t + PERIOD), undefined)
})

test('v3 calendars use aligned UTC boundaries and a common 300-second oracle window', () => {
  const day = Math.floor(t / 86400) * 86400
  for (const period of [300, 900, 3600, 86400] as const) {
    for (const elapsed of [
      0,
      1,
      period - 91,
      period - 90,
      period - 1,
      period,
      period + 299,
      period + 300,
      7 * 86400 + 452,
    ]) {
      const now = day + elapsed
      const plan = schedule(now, period)
      assert.equal(plan.boundary, Math.floor(now / period) * period)
      assert.equal(plan.next % period, 0)
      assert.ok(plan.next > now + 90 && plan.next <= now + period + 90)
      assert.equal(plan.inWindow, now - plan.boundary < 300)
      assert.ok(plan.sleep > 0 && now + plan.sleep <= plan.boundary + period)
    }
    const observation = { price: 123n, timestamp: BigInt(day + period) }
    assert.ok(eligible(observation, day + period, day + period + 299, period))
    assert.ok(!eligible(observation, day + period, day + period + 300, period))
    if (period !== 300)
      assert.ok(!eligible({ ...observation, timestamp: BigInt(day + 300) }, day + 300, day + 300, period))
  }
})
