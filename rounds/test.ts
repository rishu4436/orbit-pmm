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
