import { currentVersion } from '../src/version'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Market } from '../src/model'
import {
  categories,
  reviewDraft,
  reviewedMarket,
  validateArbiter,
  intervalMarket,
  intervalSlots,
} from '../src/creation'
import { PERIODS } from '../rounds/schedule'
import v3 from '../chain/v3.json'
import v2 from '../chain/deployment.json'
const now = 1800057600
const resolver = v3.reader
const rules = {
  ...reviewDraft(null, now),
  question: 'Who wins?',
  category: 'Sports' as const,
  source: 'Official results',
  rules: 'Only the final podium counts.',
  arbiter: v2.reader,
  outcomes: ['Athlete A', 'Athlete B', 'Athlete C'],
}
test('new reviewed markets target the current deployment and include category in every binary or linked question', () => {
  for (const category of categories) {
    const binary = reviewedMarket({ ...rules, category }, false, resolver, now)
    assert.equal(binary.question, '[' + category + '] Who wins?')
    assert.equal(binary.version, currentVersion)
    assert.equal('options' in binary, false)
  }
  const group = reviewedMarket(rules, true, resolver, now)
  assert.deepEqual(
    group.options,
    rules.outcomes.map((o) => '[Sports] Who wins? · ' + o),
  )
  assert.deepEqual(reviewDraft(group, now), rules)
  assert.equal(group.deadline, rules.closes + rules.grace)
  const six = reviewedMarket(
    { ...rules, outcomes: ['1', '2', '3', '4', '5', '6'] },
    true,
    resolver,
    now,
  )
  assert.equal(six.options?.length, 6)
})
test('complete questions, source and rules follow UTF-8 contract limits', () => {
  const full = { ...rules, question: 'a'.repeat(171), source: '🎯'.repeat(64), rules: '🏆'.repeat(128) }
  assert.equal(reviewedMarket(full, false, resolver, now).question.length, 180)
  assert.throws(() => reviewedMarket(full, true, resolver, now), /180 bytes/)
  for (const fields of [
    { question: ' ' },
    { question: '🥇'.repeat(43) },
    { source: full.source + 'a' },
    { rules: full.rules + 'b' },
    { rules: ' ' },
    { source: ' ' },
  ])
    assert.throws(() => reviewedMarket({ ...rules, ...fields }, false, resolver, now))
  for (const outcomes of [[], ['1'], ['1', ' '], ['1', ' 1 '], ['1', '2', '3', '4', '5', '6', '7']])
    assert.throws(() => reviewedMarket({ ...rules, outcomes }, true, resolver, now))
})
test('review requires independent arbiter, future opening, challenge period and 90-day deadline', async () => {
  await validateArbiter(rules.arbiter)
  await assert.rejects(validateArbiter('G'.repeat(56)), /address/)
  for (const fields of [
    { arbiter: resolver },
    { arbiter: v3.contractId },
    { window: 59 },
    { window: rules.grace },
    { opens: now },
    { opens: rules.closes },
    { closes: now + 90 * 86400 },
    { opens: NaN },
  ])
    assert.throws(() => reviewedMarket({ ...rules, ...fields }, true, resolver, now))
  assert.equal(reviewedMarket({ ...rules, window: 60, grace: 61 }, true, resolver, now).window, 60)
})
test('only open current calendar slots are offered, keyed by asset, duration and deployment', () => {
  for (const seconds of PERIODS) {
    const start = intervalSlots([], 'BTC', seconds, now)[0]
    const market = {
      oracle: true,
      asset: 'BTC',
      version: currentVersion,
      opens: start,
      closes: start + seconds,
    } as Market
    const slots = intervalSlots([market], 'BTC', seconds, now)
    assert.equal(slots[0], start + seconds)
    assert.ok(
      slots.every((t) => t > now && t % seconds === 0 && t + seconds + 1800 <= now + 90 * 86400),
    )
    assert.equal(intervalSlots([{ ...market, version: 2 }], 'BTC', seconds, now)[0], start)
    assert.equal(
      intervalSlots([{ ...market, closes: start + seconds + 900 }], 'BTC', seconds, now)[0],
      start,
    )
    assert.equal(intervalSlots([market], 'XLM', seconds, now)[0], start)
    assert.deepEqual(intervalMarket([market], 'XLM', seconds, start, now), {
      id: 0,
      version: currentVersion,
      type: 'interval',
      opens: start,
      seconds,
      asset: 'XLM',
    })
    assert.throws(() => intervalMarket([market], 'BTC', seconds, start, now))
    assert.throws(() => intervalMarket([], 'BTC', seconds, start, start))
  }
})
