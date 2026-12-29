import type { Activity, Market, Snapshot } from './model'
import { key, phase } from './util'
import walkthrough from '../chain/walkthrough.json'
import { replay } from './replay'

export const categories = ['Crypto', 'Sports', 'Technology', 'Politics', 'Entertainment', 'Community']
export const category = (m: Market) => {
  const prefix = m.question.match(/^\[([^\]]+)\]/)?.[1]
  return prefix && categories.includes(prefix) ? prefix : m.asset === 'OTHER' ? 'Community' : 'Crypto'
}
export function title(m: Market) {
  const tag = category(m)
  return m.question.startsWith('[' + tag + '] ') ? m.question.slice(tag.length + 3) : m.question
}
export function marketStats(activity: Activity[], now: number) {
  const totals = new Map<
    string,
    { volume: number; day: number; recent: number; wallets: Set<string> }
  >()
  for (const a of activity) {
    if (!['buy', 'switch', 'reuse'].includes(a.action) || a.time > now) continue
    const id = key(a)
    const stats = totals.get(id) ?? { volume: 0, day: 0, recent: 0, wallets: new Set<string>() }
    stats.volume += a.amount
    stats.wallets.add(a.address)
    if (now - a.time < 86400) stats.day += a.amount
    if (now - a.time < 3600) stats.recent += a.amount
    totals.set(id, stats)
  }
  return totals
}
export function ranked(
  list: Market[],
  stats: ReturnType<typeof marketStats>,
  now: number,
  sort: string,
) {
  if (!['Trending', 'Volume', 'Featured'].includes(sort)) return list
  const score = (m: Market) => {
    const data = stats.get(key(m))
    if (sort === 'Trending') return (data?.day || 0) + (data?.recent || 0)
    return data?.volume || 0
  }
  if (sort === 'Featured') {
    // Distribute the first page across topics instead of showing the same event repeatedly.
    const first = new Set<string>()
    const order = new Map<string, number>()
    for (const m of list) {
      const tag = category(m)
      const priority = phase(m, now) === 'Open' && m.version === 3
      order.set(key(m), priority && !first.has(tag) ? 0 : phase(m, now) === 'Open' ? 1 : 2)
      if (priority) first.add(tag)
    }
    return list
      .slice()
      .sort(
        (a, b) =>
          order.get(key(a))! - order.get(key(b))! || (order.get(key(a)) === 0 ? a.id - b.id : 0),
      )
  }
  return list.slice().sort((a, b) => score(b) - score(a))
}

// Use the three recorded trades in the walkthrough. The comparison is a
// hypothetical fee-free pari-mutuel pool seeded evenly across the two sides.
// It applies exactly the same order flow through each of those trades.
export function featured(s: Snapshot) {
  const market = s.markets.find((m) => m.version === 2 && m.id === 2)
  if (!market) return
  const hashes = walkthrough.transactions.slice(0, 3).map((url) => url.split('/').pop())
  const events = s.activity.filter((e) => key(e) === key(market))
  const entry = events.find((e) => e.hash === hashes[0])
  if (!entry) return
  const receipt = replay(market, events, entry.address)
  if (!receipt) return
  let yes = market.seeded / 2,
    no = yes,
    orbit = 0
  const series: { event: Activity; orbit: number; shared: number }[] = []
  for (const event of [...events].reverse()) {
    if (['buy', 'switch', 'reuse'].includes(event.action)) {
      if (event.yes) yes += event.amount
      else no += event.amount
    }
    if (hashes[series.length] !== event.hash) continue
    const step = receipt.log.find((l) => l.event.hash === event.hash)
    if (step) orbit = step.no
    if (orbit <= 0 || no <= 0) return
    series.push({ event, orbit, shared: (entry.amount * (yes + no)) / no })
    if (series.length === 3) return { series, market, owner: entry.address }
  }
}
