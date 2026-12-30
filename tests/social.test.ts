import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { Keypair, hash } from '@stellar/stellar-sdk'
import { PGlite } from '@electric-sql/pglite'
import { socialStore } from '../server/store.ts'
import { loadTrade, publish } from '../server/social.ts'
import {
  buildNetwork,
  notifications,
  reputation,
  weekOf,
  race,
  message,
  isFill,
  fillId,
  type Action,
  type SocialEvent,
} from '../src/social.ts'
import type { Snapshot, Market } from '../src/model.ts'
import snapshot from '../chain/snapshot.json'
const s = snapshot as Snapshot,
  origin = 'https://orbit.test',
  now = 1798632000
const pair = Keypair.random(),
  other = Keypair.random(),
  author = pair.publicKey()
function signed(action: Action, key = pair, time = now) {
  const data = { nonce: randomBytes(16).toString('hex'), author: key.publicKey(), time, action }
  const signature = key
    .sign(hash(Buffer.from('Stellar Signed Message:\n' + message(origin, data))))
    .toString('base64')
  return { ...data, signature }
}
const post = { type: 'post', market: '3/1', yes: true, text: 'New release expected' } as const
test('Social actions persist in cursor order with signed profiles and matching trade proofs', async (t) => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const db = await socialStore(async (q, p) => (await pg.query<Record<string, unknown>>(q, p)).rows)
  const submit = (a: Action, k = pair) => publish(db, signed(a, k), origin, now)
  const profile = {
    type: 'profile',
    profile: { name: 'luna', bio: 'testing', avatar: 0, link: 'https://example.com' },
  } as const
  const request = signed(profile)
  await assert.rejects(publish(db, request, 'https://elsewhere.test', now), /signature/)
  await assert.rejects(publish(db, request, origin, now + 181), /Invalid/)
  await assert.rejects(publish(db, { ...request, action: post }, origin, now), /signature/)
  await publish(db, request, origin, now)
  await assert.rejects(publish(db, request, origin, now), /Already/)
  await assert.rejects(submit(profile, other), /reserved/)
  await assert.rejects(
    submit({ ...profile, profile: { ...profile.profile, link: 'http://example.com' } }),
    /HTTPS/,
  )
  await submit({ ...profile, profile: { ...profile.profile, bio: 'edited' } })
  const cursor = (await db.list()).cursor
  const fill = s.activity.find((e) => e.id === 1 && e.version === 3 && isFill(e))!
  const proof = fillId(fill)
  assert.deepEqual(await loadTrade(proof), fill)
  await assert.rejects(submit({ ...post, yes: fill.yes!, proof }), /does not match/)
  const match = { ...fill, yes: true, address: author }
  const verify = async () => match
  await assert.rejects(
    publish(db, signed({ ...post, proof, yes: false }), origin, now, undefined, verify),
    /does not match/,
  )
  await assert.rejects(
    publish(db, signed({ ...post, proof, market: '3/2' }), origin, now, undefined, verify),
    /does not match/,
  )
  await assert.rejects(submit({ ...post, market: '3/8' }), /close/)
  await submit({ type: 'follow', active: true, target: author }, other)
  const { id } = await publish(db, signed({ ...post, proof }), origin, now, undefined, verify)
  for (const type of ['like', 'repost'] as const)
    await submit({ type, active: true, target: id }, other)
  const reply = await submit({ type: 'reply', text: 'Source?', target: id }, other)
  await submit({ type: 'reply', text: 'Calendar', target: reply.id })
  await submit({ type: 'join', target: 'Technology', active: true }, other)
  assert.equal((await db.list(cursor)).events.length, 7)
  const snapshot = { ...s, activity: [match] }
  const n = buildNetwork((await db.list()).events, snapshot)
  assert.equal(n.profiles.get(author)?.bio, 'edited')
  assert.equal(n.stories.get(id)?.trade, match)
  assert.deepEqual(n.members('join', 'Technology'), [other.publicKey()])
  assert.equal(n.feed.filter((x) => x.story.id === id).length, 2)
  assert.deepEqual(
    notifications(n, snapshot, other.publicKey()).map((e) => e.href),
    ['#feed/post/' + id, '#feed/post/' + id],
  )
  assert.equal(
    notifications(n, snapshot, author).filter((e) => e.actor === other.publicKey()).length,
    4,
  )
  await submit({ type: 'like', target: id, active: false }, other)
  assert.equal(buildNetwork((await db.list()).events, s).members('like', id).length, 0)
})
test('Monday UTC standings count only the first eligible signed call per market after joining', () => {
  const week = weekOf(now)
  assert.equal(new Date(week * 1000).getUTCDay(), 1)
  const events: SocialEvent[] = []
  function add(action: Action, time = now) {
    events.push({ author, time, action, id: String(events.length) })
  }
  add({ ...post, yes: false })
  add({ type: 'challenge', target: String(week), active: true })
  add(post)
  add({ ...post, yes: false })
  const markets: Market[] = []
  for (const [i, result] of (['yes', 'no', null, 'no', 'yes', 'yes'] as const).entries()) {
    markets.push({
      ...s.markets[0],
      id: i + 1,
      version: 3,
      opens: week,
      closes: i === 4 ? week + 604801 : now + 5,
      result,
      invalid: i === 3,
    })
    if (i) add({ ...post, market: '3/' + (i + 1) }, i === 5 ? now + 5 : now)
  }
  const n = buildNetwork(events, { ...s, markets, activity: [] })
  assert.deepEqual(race(n, week), [{ address: author, hits: 1, misses: 1, pending: 1, points: 0 }])
  assert.deepEqual(race(n, week + 604800), [])
})
test('Streaks and specialist badges use scored holdings, never likes or opinion volume', () => {
  const n = buildNetwork([], s)
  const event = s.activity.find(isFill)!
  const records = [true, true, false, true, true, true].map((correct, i) => ({
    correct,
    event: { ...event, time: now - i },
  }))
  n.history.records.set(author, records)
  const r = reputation(n, author, now)
  assert.equal(r.streak, 2)
  assert.equal(r.best, 3)
  assert.equal(r.consistency, 100)
  assert.ok(r.badges.some((x) => x.endsWith('specialist')))
  assert.equal(r.stats.scored, 6)
})
