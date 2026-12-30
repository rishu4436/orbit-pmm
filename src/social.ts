import type { Activity, Market, Snapshot } from './model'
import { key } from './util'
import { category } from './discovery'
import { analyze, performance } from './analytics'
export const avatars = ['Orbit', 'Aurora', 'Eclipse', 'Nova', 'Dawn', 'Ocean', 'Flare', 'Mint'] as const
export type Profile = { name: string; avatar: number; bio: string; link: string }
export type Action =
  | { type: 'profile'; profile: Profile }
  | { type: 'post'; market: string; yes: boolean; text: string; proof?: string }
  | { type: 'reply'; target: string; text: string }
  | { type: 'like' | 'repost' | 'follow' | 'join' | 'challenge'; target: string; active: boolean }
export type SocialEvent = { id: string; time: number; author: string; action: Action }
export type RequestData = { author: string; time: number; nonce: string; action: Action }
export const message = (origin: string, r: RequestData) =>
  'Orbit PMM social · Stellar Testnet\n' +
  origin +
  '\n' +
  JSON.stringify([r.author, r.time, r.nonce, r.action])
export const isFill = (e: Activity) =>
  e.version >= 2 &&
  ['buy', 'reuse', 'switch'].includes(e.action) &&
  typeof e.yes === 'boolean' &&
  !!e.face
export const fillId = (e: Activity) =>
  'tx-' + e.hash + '-' + e.version + '-' + e.id + (e.eventId ? '-' + encodeURIComponent(e.eventId) : '')
export type Story = {
  id: string
  author: string
  time: number
  market: string
  text: string
  yes: boolean
  trade?: Activity
}
export function buildNetwork(events: SocialEvent[], s: Snapshot) {
  const profiles = new Map<string, Profile>(),
    stories = new Map<string, Story>(),
    replies = new Map<string, SocialEvent[]>(),
    links = new Map<string, SocialEvent>()
  const markets = new Map(s.markets.map((m) => [key(m), m]))
  for (const e of s.activity)
    if (isFill(e) && markets.has(key(e)))
      stories.set(fillId(e), {
        id: fillId(e),
        author: e.address,
        time: e.time,
        market: key(e),
        yes: e.yes!,
        text: '',
        trade: e,
      })
  for (const e of events) {
    const a = e.action
    if (a.type === 'profile') profiles.set(e.author, a.profile)
    else if (a.type === 'post') {
      const trade = a.proof ? stories.get(a.proof)?.trade : undefined
      const matched =
        trade &&
        trade.address === e.author &&
        trade.yes === a.yes &&
        key(trade) === a.market &&
        trade.time <= e.time
      stories.set(e.id, {
        id: e.id,
        author: e.author,
        time: e.time,
        market: a.market,
        yes: a.yes,
        text: a.text,
        trade: matched ? trade : undefined,
      })
    } else if (a.type === 'reply') {
      const children = replies.get(a.target) ?? []
      children.push(e)
      replies.set(a.target, children)
    } else {
      const k = a.type + ':' + a.target + ':' + e.author
      if (a.active) links.set(k, e)
      else links.delete(k)
    }
  }
  const edges = [...links.values()]
  function has(type: Action['type'], target: string, author?: string) {
    return links.has(type + ':' + target + ':' + author)
  }
  function members(type: Action['type'], target: string) {
    return edges
      .filter((e) => e.action.type === type && 'target' in e.action && e.action.target === target)
      .map((e) => e.author)
  }
  const feed = [...stories.values()].map((story) => ({ story, by: '', time: story.time }))
  for (const e of edges)
    if (e.action.type === 'repost') {
      const story = stories.get(e.action.target)
      if (story) feed.push({ story, by: e.author, time: e.time })
    }
  feed.sort((a, b) => b.time - a.time)
  return { events, profiles, stories, replies, edges, has, members, feed, markets, history: analyze(s) }
}
export type Network = ReturnType<typeof buildNetwork>
export const weekOf = (time: number) => Math.floor((time - 345600) / 604800) * 604800 + 345600
export function race(n: Network, week: number) {
  const players = new Map<
    string,
    { address: string; hits: number; misses: number; pending: number; points: number }
  >()
  const start = new Map<string, number>(),
    seen = new Set<string>()
  for (const e of n.events) {
    const a = e.action
    if (e.time < week || e.time >= week + 604800) continue
    if (a.type === 'challenge' && a.target === String(week) && a.active && !players.has(e.author)) {
      players.set(e.author, { address: e.author, hits: 0, misses: 0, pending: 0, points: 0 })
      start.set(e.author, e.time)
    }
    if (a.type !== 'post' || !players.has(e.author)) continue
    const m = n.markets.get(a.market)
    if (
      !m ||
      m.invalid ||
      m.opens > e.time ||
      m.closes > week + 604800 ||
      e.time >= m.closes ||
      e.time < start.get(e.author)!
    )
      continue
    const k = e.author + ':' + a.market
    if (seen.has(k)) continue
    seen.add(k)
    const row = players.get(e.author)!
    if (!m.result) row.pending++
    else if ((m.result === 'yes') === a.yes) {
      row.hits++
      row.points++
    } else {
      row.misses++
      row.points--
    }
  }
  return [...players.values()].sort(
    (a, b) => b.points - a.points || b.hits - a.hits || a.address.localeCompare(b.address),
  )
}
export function reputation(n: Network, address: string, now: number) {
  const stats = performance(n.history, address, now)
  const scored = (n.history.records.get(address) ?? [])
    .filter((r) => r.correct != null && r.event.time <= now)
    .sort((a, b) => b.event.time - a.event.time)
  const byTopic = new Map<string, { wins: number; total: number }>()
  let streak = 0,
    best = 0,
    run = 0
  for (const r of scored) {
    const topic = category(n.markets.get(key(r.event))!)
    const row = byTopic.get(topic) ?? { wins: 0, total: 0 }
    row.total++
    if (r.correct) row.wins++
    byTopic.set(topic, row)
    run = r.correct ? run + 1 : 0
    best = Math.max(run, best)
  }
  while (scored[streak]?.correct) streak++
  const badges = [
    stats.trades > 0 ? 'First fill' : '',
    best >= 3 ? 'Three in a row' : '',
    stats.scored >= 10 ? '10 markets scored' : '',
    stats.pnl != null && stats.pnl > 0 ? 'Positive P&L' : '',
    ...Array.from(byTopic, ([topic, r]) =>
      r.total >= 5 && r.wins / r.total >= 0.7 ? topic + ' specialist' : '',
    ),
  ].filter(Boolean)
  const weeks = new Set(scored.map((r) => weekOf(r.event.time)))
  const profitable = [...weeks].filter((w) => {
    const calls = scored.filter((r) => weekOf(r.event.time) === w)
    return calls.filter((r) => r.correct).length > calls.length / 2
  }).length
  return {
    stats,
    streak,
    best,
    badges,
    byTopic,
    consistency: weeks.size ? Math.round((100 * profitable) / weeks.size) : null,
    weeks: weeks.size,
  }
}
export function marketPnl(n: Network, address: string, m: Market) {
  const values = (n.history.records.get(address) ?? []).filter(
    (x) => key(x.event) === key(m) && x.pnl != null,
  )
  return values.length ? Number(values.reduce((a, b) => a + b.pnl!, 0n)) / 1e7 : null
}
export function notifications(n: Network, s: Snapshot, me: string) {
  const notes: { id: string; time: number; label: string; actor?: string; href: string }[] = []
  const byId = new Map(n.events.map((e) => [e.id, e]))
  const watching = new Map<string, number>(),
    interested = new Map<string, number>()
  const mark = (k: string, time: number) =>
    interested.set(k, Math.min(interested.get(k) ?? Infinity, time))
  for (const e of n.edges)
    if (e.action.type === 'follow' && e.author === me) watching.set(e.action.target, e.time)
  for (const e of n.events) {
    const a = e.action
    if (e.author === me) {
      if (a.type === 'post') mark(a.market, e.time)
      continue
    }
    if (a.type === 'post' && e.time >= (watching.get(e.author) ?? Infinity))
      notes.push({
        id: e.id,
        time: e.time,
        label: 'posted a prediction',
        actor: e.author,
        href: '#feed/post/' + e.id,
      })
    if (!('target' in a) || ('active' in a && !a.active)) continue
    if (a.type === 'follow' && a.target === me)
      notes.push({
        id: e.id,
        time: e.time,
        label: 'followed you',
        actor: e.author,
        href: '#traders/' + e.author,
      })
    if (a.type === 'reply' || a.type === 'like' || a.type === 'repost') {
      const parent = byId.get(a.target)
      if ((parent?.author ?? n.stories.get(a.target)?.author) !== me) continue
      let root = a.target
      while (byId.get(root)?.action.type === 'reply') {
        root = (byId.get(root)!.action as { target: string }).target
      }
      notes.push({
        id: e.id,
        time: e.time,
        label:
          a.type === 'reply'
            ? 'replied to you'
            : a.type === 'like'
              ? 'liked your prediction'
              : 'reposted your prediction',
        actor: e.author,
        href: '#feed/post/' + root,
      })
    }
  }
  for (const e of s.activity) if (isFill(e) && e.address === me) mark(key(e), e.time)
  for (const e of s.activity) {
    const k = key(e),
      m = n.markets.get(k)
    if (!m) continue
    if (isFill(e) && (e.address === me || e.time >= (watching.get(e.address) ?? Infinity)))
      notes.push({
        id: fillId(e),
        time: e.time,
        actor: e.address === me ? undefined : e.address,
        label:
          (e.address === me ? 'Your fill' : 'bought') +
          ' · ' +
          (e.yes ? 'Yes' : 'No') +
          ' · ' +
          e.amount +
          ' XLM',
        href: '#feed/post/' + fillId(e),
      })
    if (
      ['resolve', 'settle', 'invalid'].includes(e.action) &&
      e.time >= (interested.get(k) ?? Infinity)
    )
      notes.push({
        id: e.hash + k,
        time: e.time,
        label: (m.invalid ? 'Void' : m.result?.toUpperCase()) + ' · ' + m.question,
        href: '#market/' + k,
      })
  }
  return notes.sort((a, b) => b.time - a.time)
}
