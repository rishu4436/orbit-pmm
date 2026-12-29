import type { Activity, Market, Snapshot } from './model'
import { key } from './util'
import { replay, stroops, xlm, type TradeBook } from './replay'

export type Period = 'Week' | 'Month' | 'All time'
export type Metric = 'Realized P&L' | 'Accuracy' | 'Volume'
type Entry = {
  event: Activity
  volume?: bigint
  pnl?: bigint
  correct?: boolean
}
type History = { records: Map<string, Entry[]>; missing: number }
export type Performance = {
  address: string
  volume: number
  pnl: number | null
  accuracy: number | null
  wins: number
  scored: number
  markets: number
  trades: number
  realized: Entry[]
}

const buys = new Set(['buy', 'switch', 'reuse'])
const changes = new Set([...buys, 'take_back', 'partial', 'cashout'])

// An LP's claim can include a trading payout. Reconcile the combined payment
// down to the stroop, then retain only the prediction component.
function accounting(m: Market, events: Activity[], book: TradeBook): Map<string, Entry[]> | null {
  const entries = new Map<string, Entry[]>()
  const claims = new Map<string, Activity>()
  const liquidity = new Map<string, bigint>()
  let vault = 0n
  let final: Activity | undefined
  function add(address: string, record: Entry) {
    const prev = entries.get(address)
    if (prev) prev.push(record)
    else entries.set(address, [record])
  }
  for (const event of events) {
    const { action, address, amount } = event
    if (buys.has(action)) add(address, { event, volume: stroops(amount) })
    if (action === 'seed') liquidity.set(address, (liquidity.get(address) ?? 0n) + stroops(amount))
    if (action === 'fund') vault += stroops(amount)
    if (action === 'claim') {
      if (claims.has(address)) return null
      claims.set(address, event)
    }
    if (action === 'settle' || action === 'resolve') {
      if (final || !m.result || event.yes !== (m.result === 'yes')) return null
      final = event
    }
  }
  if (m.vaultTotal != null && vault !== stroops(m.vaultTotal)) return null
  // Release of principal has zero gain. Switch/reuse redeposits appear as
  // separate fills, so their remaining basis is already in the replayed book.
  for (const { event, basis } of book.sales) {
    const proceeds = stroops(event.amount)
    add(event.address, { event, pnl: proceeds - basis })
    vault -= proceeds
  }
  if (m.vault != null && vault !== stroops(m.vault)) return null
  if (m.vaultOpen === false && !book.sales.length) return null
  if (m.invalid || !m.result) {
    // A timeout or invalidation returns remaining principal and seed contributions.
    for (const [address, claim] of claims) {
      const stake = book.holdings.get(address)?.deposited ?? 0n
      if (
        (!m.invalid && claim.time < m.deadline) ||
        stroops(claim.amount) !== stake + (liquidity.get(address) ?? 0n)
      )
        return null
    }
    return entries
  }
  if (!final) return null
  const winningPool = stroops(m.reserve) - stroops(m.result === 'yes' ? m.yesFace : m.noFace)
  for (const [address, claim] of claims) {
    const paid = book.holdings.get(address)?.[m.result] ?? 0n
    const lp = ((liquidity.get(address) ?? 0n) * winningPool) / stroops(m.seeded)
    if (claim.time < final.time || stroops(claim.amount) !== paid + lp) return null
  }
  for (const [address, h] of book.holdings) {
    // A two-sided position is not an unambiguous forecast. Never score
    // sold positions, LP shares, timeouts or invalid markets as predictions.
    const amount = h[m.result]
    const hasYes = h.yes > 0n
    const hasNo = h.no > 0n
    if (hasYes !== hasNo) add(address, { event: final, correct: amount > 0n })
    const claim = claims.get(address)
    if (amount && claim) add(address, { event: claim, pnl: amount - h.deposited })
    else if (!amount && h.deposited) add(address, { event: final, pnl: -h.deposited })
  }
  return entries
}

// One pass per versioned market, independent of the number of ranked traders.
// Exclude legacy v1 pools, whose accounting and events predate unit shares.
export function analyze(s: Snapshot): History {
  const groups = new Map<string, Activity[]>()
  for (const event of s.activity) {
    if (event.version === 1) continue
    const id = key(event)
    const group = groups.get(id)
    if (group) group.push(event)
    else groups.set(id, [event])
  }
  const records = new Map<string, Entry[]>()
  let missing = 0
  for (const market of s.markets) {
    if (market.version === 1) continue
    const events = groups.get(key(market)) ?? []
    const first = events.find((e) => changes.has(e.action))
    if (!first) {
      if (market.yesFace || market.noFace || market.reserve > market.seeded) missing++
      continue
    }
    let verified: TradeBook | undefined
    replay(market, events, first.address, (book) => {
      verified = book
    })
    const local = verified && accounting(market, events, verified)
    if (!local) {
      missing++
      continue
    }
    for (const [address, entries] of local) {
      const prior = records.get(address)
      if (prior) prior.push(...entries)
      else records.set(address, entries)
    }
  }
  return { records, missing }
}

export function performance(
  history: History,
  address: string,
  t: number,
  period: Period = 'All time',
): Performance {
  const from = period === 'All time' ? 0 : t - (period === 'Week' ? 7 : 30) * 86400
  const entries = (history.records.get(address) ?? []).filter(
    ({ event }) => event.time >= from && event.time <= t,
  )
  const realized = entries.filter((e) => e.pnl != null).sort((a, b) => b.event.time - a.event.time)
  const scored = entries.filter((e) => e.correct != null).length
  const wins = entries.filter((e) => e.correct).length
  return {
    address,
    trades: entries.filter((e) => e.volume != null).length,
    markets: new Set(entries.map((e) => key(e.event))).size,
    volume: xlm(entries.reduce((sum, r) => sum + (r.volume ?? 0n), 0n)),
    pnl: realized.length ? xlm(realized.reduce((sum, r) => sum + r.pnl!, 0n)) : null,
    wins,
    scored,
    accuracy: scored ? (100 * wins) / scored : null,
    realized,
  }
}

export function leaders(history: History, t: number, period: Period, metric: Metric) {
  const field = metric === 'Realized P&L' ? 'pnl' : metric === 'Accuracy' ? 'accuracy' : 'volume'
  return [...history.records.keys()]
    .map((address) => performance(history, address, t, period))
    .filter((row) => row.markets > 0)
    .sort(
      (a, b) =>
        (b[field] ?? -Infinity) - (a[field] ?? -Infinity) ||
        b.scored - a.scored ||
        b.volume - a.volume ||
        a.address.localeCompare(b.address),
    )
}

export function creatorRecord(s: Snapshot, address: string, t: number) {
  const markets = s.markets.filter(
    (m) => !m.oracle && m.resolver === address && (!m.review?.first || m.review.first === m.id),
  )
  const resolved = markets.filter((m) => m.result && !m.invalid).length
  const invalid = markets.filter((m) => m.invalid).length
  // A stale bundled snapshot cannot certify a missed deadline beyond its last event.
  const asOf = s.source === 'live' ? t : Math.min(t, s.activity[0]?.time ?? 0)
  const expired = markets.filter((m) => !m.result && !m.invalid && asOf >= m.deadline).length
  const challenged = markets.filter((m) => m.review?.challenger).length
  return {
    markets,
    resolved,
    invalid,
    expired,
    challenged,
    pending: markets.length - resolved - invalid - expired,
  }
}
