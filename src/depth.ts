import { tradingEnd } from './util'
import { riskTerms, feeFor } from './pricing'
import type { Activity, Market, Position, Quote } from './model'
import { buy, observed, payout, retire, stroops, xlm, type Leg, type Trader } from './replay'

export type Draft = { yes: boolean; amount: number }
export type Fill = { time: number; price: number; amount: number; side?: boolean; action?: string }
export type Window = 'Trades' | '15m' | '1h' | '1d' | 'All'
const intervals = { '15m': 900, '1h': 3600, '1d': 86400 }
const CAP = 100_000_000_000_000n
const ratio = (a: bigint, b: bigint) => (b ? Number(a) / Number(b) : 0)
const byTrade = new Set(['buy', 'reuse', 'switch'])

// Activity arrives newest first. Preserve ledger order even if several fills share a timestamp.
// Only filled predictions count toward traded volume, including the purchase leg of a switch.
export function tradeHistory(m: Market, activity: Activity[]): Fill[] {
  const points: Fill[] = []
  for (let i = activity.length - 1; i >= 0; i--) {
    const e = activity[i]
    if (e.id !== m.id || e.version !== m.version || !Number.isFinite(e.time)) continue
    const fill = byTrade.has(e.action)
    if (!fill && e.action !== 'take_back') continue
    points.push({
      time: e.time,
      price: e.yesPct ?? NaN,
      amount: fill ? e.amount : 0,
      side: fill ? e.yes : undefined,
      action: e.action,
    })
  }
  return points
}

export function windowedOdds(m: Market, fills: Fill[], frame: Window, now: number) {
  const end = Math.max(m.opens, Math.min(now, m.closes))
  const start =
    frame === 'Trades' || frame === 'All' ? m.opens : Math.max(m.opens, end - intervals[frame])
  const within = fills.filter((f) => f.time >= start && f.time <= end)
  const trades = within.filter((f) => f.amount > 0)
  const total = trades.reduce((a, b) => a + b.amount, 0)
  const yes = trades.reduce((a, b) => a + (b.side ? b.amount : 0), 0)
  const prior = fills.filter((f) => f.time < start && Number.isFinite(f.price)).at(-1)
  const odds = within.filter((f) => Number.isFinite(f.price))
  const opening = prior?.price ?? (odds.length ? 50 : m.yesPct)
  const samples: Fill[] = [{ time: start, price: opening, amount: 0 }, ...odds]
  if (frame !== 'Trades' || samples.length < 2 || samples.at(-1)!.price !== m.yesPct)
    samples.push({ time: end, price: m.yesPct, amount: 0 })
  return { samples, trades, total, yes, start, end }
}

export function volumeBars(trades: Fill[], start: number, end: number, byIndex: boolean, count = 32) {
  const per = byIndex ? Math.max(1, Math.ceil(trades.length / count)) : 0
  const size = per ? Math.max(1, Math.ceil(trades.length / per)) : count
  const duration = Math.max(end - start, 1)
  const bars = Array.from({ length: size }, (_, i) => ({
    time: per ? (trades[per * i]?.time ?? start) : Math.floor(start + (i * duration) / size),
    yes: 0,
    no: 0,
    count: 0,
  }))
  trades.forEach((trade, i) => {
    const j = per
      ? Math.floor(i / per)
      : Math.min(size - 1, Math.max(0, Math.floor(((trade.time - start) / duration) * size)))
    const bar = bars[j]
    bar[trade.side ? 'yes' : 'no'] += trade.amount
    bar.count++
  })
  return bars
}

type Pool = {
  market: Market
  reserve: bigint
  seed: bigint
  yes: Leg
  no: Leg
  owner: Trader
  lp: bigint
}
function pool(m: Market, p?: Position): Pool | null {
  if (m.version < 2 || !m.yesUnits || !m.noUnits || stroops(m.seeded) < 2n || p?.claimed) return null
  if (p && (p.id !== m.id || p.version !== m.version || !p.yesUnits || !p.noUnits)) return null
  return {
    market: m,
    reserve: stroops(m.reserve),
    seed: stroops(m.seeded),
    yes: { units: BigInt(m.yesUnits), face: stroops(m.yesFace) },
    no: { units: BigInt(m.noUnits), face: stroops(m.noFace) },
    owner: {
      deposited: stroops(p?.deposited ?? 0),
      yes: BigInt(p?.yesUnits ?? 0),
      no: BigInt(p?.noUnits ?? 0),
    },
    lp: stroops(p?.seeded ?? 0),
  }
}
function after(pool: Pool) {
  const { reserve, seed, owner, lp } = pool
  const leg = (side: 'yes' | 'no') =>
    xlm(payout(pool[side], owner[side]) + (lp * (reserve - pool[side].face)) / seed)
  return { yes: leg('yes'), no: leg('no'), refund: xlm(owner.deposited + lp) }
}
function fill(state: Pool, yes: boolean, amount: bigint, now = Math.floor(Date.now() / 1000)) {
  if (amount <= 0n || state.reserve + amount > CAP) return null
  const { reserve, seed, owner } = state
  const half = seed / 2n
  const m = state.market
  const fees = stroops(m.lpFees ?? 0)
  const t = m.version === 4 ? riskTerms(m, yes, now, owner.deposited) : undefined
  if (t && amount > t.limit) return null
  const fee = t ? feeFor(amount, t.fee) : 0n
  const credit = (yes ? state.no : state.yes).face ? fee / 4n : 0n
  const a = reserve - fees - half - state[yes ? 'yes' : 'no'].face
  const b = reserve - fees - half - state[yes ? 'no' : 'yes'].face
  if (a < 0n || b < 0n) return null
  const face = buy(
    reserve - fees,
    half,
    state.yes,
    state.no,
    owner,
    yes,
    amount,
    t ? { fee, credit } : undefined,
  )
  if (t && face <= amount) return null
  if (!face) return null
  state.reserve += amount
  const spot = t ? ratio(10000n * b, (10000n - t.fee) * (a + b)) : ratio(100n * b, 100n * b + 95n * a)
  const effective = ratio(amount, face)
  const ry = state.reserve - fees - fee + credit - half - state.yes.face
  const rn = state.reserve - fees - fee + credit - half - state.no.face
  return {
    payout: xlm(face),
    spot,
    effective,
    impact: spot ? (effective / spot - 1) * 100 : null,
    yesPct: ry + rn ? 100 * ratio(rn, ry + rn) : 50,
    position: after(state),
  }
}
export function sizedOrder(m: Market, yes: boolean, amount: number, p?: Position, now?: number) {
  const state = pool(m, p)
  return state && fill(state, yes, stroops(amount), now)
}

// Use the hedge cost returned by the contract. Only present a simulation when both
// residual claim floors and the timeout basis agree with the live preview.
export function releaseProjection(
  m: Market,
  p: Position,
  amount: number,
  q: Quote,
  switchTo?: boolean,
  now = Math.floor(Date.now() / 1000),
) {
  const state = pool(m, p)
  if ((m.version === 4 && now >= tradingEnd(m)) || !state || q.eligible === false || q.cost == null)
    return null
  const amountIn = stroops(amount),
    cost = stroops(q.cost)
  if (amountIn <= 0n || amountIn > state.owner.deposited || cost < 0n) return null
  const { yes, no, owner } = state
  const short = payout(yes, owner.yes) < payout(no, owner.no)
  if (cost && m.version === 4) {
    const fee = feeFor(cost, riskTerms(m, short, now).fee)
    if (
      !buy(state.reserve - stroops(m.lpFees ?? 0), state.seed / 2n, yes, no, owner, short, cost, {
        fee,
        credit: 0n,
        hedge: true,
      })
    )
      return null
    state.reserve += cost
  } else if (cost && !fill(state, short, cost)) return null
  const burn = amountIn + cost
  if (!retire(yes, owner, 'yes', burn) || !retire(no, owner, 'no', burn)) return null
  state.reserve -= burn
  owner.deposited -= burn
  if (
    xlm(payout(yes, owner.yes)) !== q.remainingYes ||
    xlm(payout(no, owner.no)) !== q.remainingNo ||
    xlm(owner.deposited) !== q.refund
  )
    return null
  if (switchTo == null) return after(state)
  if (m.version === 4) state.market = observed(m, state.reserve, yes, no, stroops(m.lpFees ?? 0), now)
  const receipt = fill(state, switchTo, amountIn, now)
  return receipt && receipt.payout === q.payout ? receipt.position : null
}

export function liquidity(m: Market, p?: Position) {
  const share = m.seeded ? (p?.seeded || 0) / m.seeded : 0
  const lpYes = xlm(stroops(m.reserve) - stroops(m.yesFace))
  const lpNo = xlm(stroops(m.reserve) - stroops(m.noFace))
  return {
    share,
    lpYes,
    lpNo,
    spent:
      m.vaultTotal != null
        ? Math.max(0, xlm(stroops(m.vaultTotal) - stroops(m.vault || 0)))
        : m.vaultOpen
          ? 0
          : null,
  }
}

// Match sell_part and bid in the contract before applying the cash constraint.
// V3 gross bids are monotone in bps even through integer rounding plateaus.
function sale(state: Pool, bps: number, now = Math.floor(Date.now() / 1000)) {
  const { owner, yes, no, seed, reserve } = state
  const m = state.market
  const available = reserve - seed / 2n - stroops(m.lpFees ?? 0)
  const ry = available - yes.face,
    rn = available - no.face
  if (ry + rn <= 0n) return null
  const sold = (v: bigint) => (v * BigInt(bps)) / 10000n
  const y = sold(owner.yes),
    n = sold(owner.no),
    basis = sold(owner.deposited)
  const mark = (payout(yes, y) * rn + payout(no, n) * ry) / (ry + rn)
  let discount = 1000n
  let bid = ((mark < basis ? mark : basis) * 9n) / 10n
  if (m.version === 4) {
    if (now >= tradingEnd(m)) return null
    const total = stroops(m.vaultTotal ?? 0)
    if (total <= 0n || !m.floorBps || (!m.inventory && m.vault !== m.vaultTotal)) return null
    const { shock, late } = riskTerms(m, true, now)
    const vy = BigInt(m.inventory?.yes ?? 0),
      vn = BigInt(m.inventory?.no ?? 0)
    const abs = (x: bigint) => (x < 0n ? -x : x)
    const min = (a: bigint, b: bigint) => (a < b ? a : b)
    const afterY = payout(yes, vy + y),
      afterN = payout(no, vn + n)
    const skew = abs(afterY - afterN)
    const premium =
      skew > abs(payout(yes, vy) - payout(no, vn)) ? min(2500n, (skew * 2500n) / total) : 0n
    discount = 800n + premium + min(700n, shock / 2n) + (late * 2000n) / 10000n
    bid = (min(mark, basis) * (10000n - discount)) / 10000n
    const covered =
      stroops(m.vault ?? 0) + min(basis + BigInt(m.inventory?.basis ?? 0), min(afterY, afterN))
    if (covered - bid < (total * BigInt(m.floorBps) + 9999n) / 10000n) return null
  }
  return { y, n, basis, bid, discount }
}

export function maximumSale(m: Market, p: Position, now = Math.floor(Date.now() / 1000)) {
  const state = pool(m, p)
  const cash = stroops(m.vault ?? 0)
  if (m.version < 3 || !state || cash <= 0n) return null
  if (m.version === 4) {
    if (now >= tradingEnd(m) || !m.floorBps || (!m.inventory && m.vault !== m.vaultTotal)) return null
    // Inventory relief can create disjoint executable ranges. Search from
    // the largest fraction down and always re-quote the result on-chain.
    for (let bps = 10000; bps > 0; bps--) {
      const offer = sale(state, bps, now)
      if (offer && offer.bid > 0n && offer.bid <= cash)
        return { bps, cash: xlm(offer.bid), discount: Number(offer.discount) }
    }
    return null
  }
  let low = 0,
    high = 10000
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    const offer = sale(state, mid)
    if (!offer) return null
    if (offer.bid <= cash) low = mid
    else high = mid - 1
  }
  const offer = sale(state, low)
  return offer && offer.bid > 0n ? { bps: low, cash: xlm(offer.bid) } : null
}

// The exit vault buys only the user's trader units. LP shares stay in place.
// Require the exact same prorated basis and bid as the quoted transaction.
export function cashoutProjection(m: Market, p: Position, q: Quote, bps = 10000) {
  const state = pool(m, p)
  if (
    !state ||
    !q.cash ||
    !Number.isInteger(bps) ||
    bps <= 0 ||
    bps > 10000 ||
    (m.version < 3 && bps !== 10000)
  )
    return null
  const offer = sale(state, bps)
  if (!offer || offer.bid > stroops(m.vault ?? 0) || xlm(offer.bid) !== q.cash) return null
  const { owner } = state
  const { y, n, basis } = offer
  owner.yes -= y
  owner.no -= n
  owner.deposited -= basis
  return after(state)
}
