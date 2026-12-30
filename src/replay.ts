import { riskTerms, feeFor } from './pricing'
import type { Activity, Market } from './model'

type Change = { event: Activity; yes: number; no: number; deltaYes: number; deltaNo: number }
type Receipt = { yes: number; no: number; log: Change[] }
export type Leg = { face: bigint; units: bigint }
export type Trader = { yes: bigint; no: bigint; deposited: bigint }
export type TradeBook = {
  holdings: Map<string, Trader>
  sales: { event: Activity; basis: bigint }[]
}

const nonTrading = new Set([
  'create',
  'start',
  'resolve',
  'settle',
  'claim',
  'collect',
  'pledge',
  'execute',
  'order',
  'filled',
  'cancelled',
  'comment',
  'invalid',
  'propose',
  'dispute',
  'ruling',
  'adjudicate',
  'finalize',
])
const scale = 10_000_000n
export const xlm = (n: bigint) => Number(n) / Number(scale)
export const stroops = (n: number) => {
  const raw = Math.round(n * Number(scale))
  return Number.isSafeInteger(raw) && n >= 0 && xlm(BigInt(raw)) === n ? BigInt(raw) : -1n
}
export const payout = (side: Leg, units: bigint) => (side.units ? (units * side.face) / side.units : 0n)

// Mirrors purchase and retire in contract/src/lib.rs. Claims use integer shares,
// not the sum of rounded receipt amounts. Issuance floors, retirement rounds up.
export function buy(
  reserve: bigint,
  halfSeed: bigint,
  yes: Leg,
  no: Leg,
  owner: Trader,
  onYes: boolean,
  amount: bigint,
  terms?: { fee: bigint; credit: bigint; hedge?: boolean },
) {
  const side = onYes ? yes : no
  const other = onYes ? no : yes
  const fee = terms?.fee ?? amount / 20n
  if (fee < 0n || fee >= amount || (terms && terms.credit < 0n)) return 0n
  const net = amount - fee
  const face =
    (terms && !terms.hedge ? net : amount) +
    ((reserve - halfSeed - side.face) * net) / (reserve - halfSeed - other.face + net)
  const units = side.face ? (face * side.units) / side.face : face * scale
  other.face += terms?.credit ?? (fee * other.face) / (other.face + halfSeed)
  side.face += face
  side.units += units
  owner[onYes ? 'yes' : 'no'] += units
  owner.deposited += amount
  return payout(side, units)
}

export function retire(leg: Leg, owner: Trader, key: 'yes' | 'no', amount: bigint) {
  if (!leg.face || !leg.units) return false
  const burn = (amount * leg.units + leg.face - 1n) / leg.face
  if (burn > owner[key]) return false
  owner[key] -= burn
  leg.units -= burn
  leg.face = leg.units ? leg.face - amount : 0n
  return true
}

/** Rebuild a trader's two conditional payouts. Omit the receipt if the events
 * cannot reproduce the market. LP shares and vault collections are separate. */
export function replay(
  m: Market,
  activity: Activity[],
  address: string,
  onVerified?: (book: TradeBook) => void,
): Receipt | null {
  if (m.version === 1 || !address) return null
  const log: Change[] = []
  const sales: TradeBook['sales'] = []
  const yes: Leg = { face: 0n, units: 0n }
  const no: Leg = { face: 0n, units: 0n }
  const accounts = new Map<string, Trader>()
  const me: Trader = { yes: 0n, no: 0n, deposited: 0n }
  accounts.set(address, me)
  let fees = 0n
  let reserve = 0n,
    seed = 0n,
    y = 0n,
    n = 0n
  let trading = false
  let vault: bigint | undefined

  // Keep the ledger's order, including multiple events at the same timestamp.
  for (let i = activity.length - 1; i >= 0; i--) {
    const event = activity[i]
    if (event.id !== m.id || event.version !== m.version) continue
    const { action } = event
    if (nonTrading.has(action)) continue
    const amount = stroops(event.amount)
    if (amount <= 0n) return null
    if (action === 'fund') {
      vault = (vault ?? 0n) + amount
      continue
    }
    if (action === 'seed') {
      if (trading) return null
      seed += amount
      reserve += amount
      continue
    }
    if (seed < 2n || !event.address) return null
    trading = true
    const owner = accounts.get(event.address) ?? { yes: 0n, no: 0n, deposited: 0n }
    accounts.set(event.address, owner)
    if (action === 'buy' || action === 'reuse' || action === 'switch') {
      if (typeof event.yes !== 'boolean') return null
      const terms =
        m.version === 4
          ? { fee: stroops(event.fee ?? -1), credit: stroops(event.credit ?? -1) }
          : undefined
      if (terms && terms.credit !== ((event.yes ? no : yes).face ? terms.fee / 4n : 0n)) return null
      const floor = buy(reserve - fees, seed / 2n, yes, no, owner, event.yes, amount, terms)
      if (terms) fees += terms.fee - terms.credit
      if (floor <= 0n || (event.face !== undefined && stroops(event.face) !== floor)) return null
      reserve += amount
    } else if (action === 'take_back') {
      // Both legs must cover the cash plus the internally financed hedge.
      // A route emits this event followed by a separate switch/reuse fill.
      const cost = stroops(event.face ?? -1)
      if (amount > owner.deposited || cost < 0n) return null
      if (cost > 0n) {
        const shortYes = payout(yes, owner.yes) < payout(no, owner.no)
        const terms =
          m.version === 4 ? { fee: stroops(event.fee ?? -1), credit: 0n, hedge: true } : undefined
        if (buy(reserve - fees, seed / 2n, yes, no, owner, shortYes, cost, terms) <= 0n) return null
      }
      const removed = amount + cost
      if (!retire(yes, owner, 'yes', removed) || !retire(no, owner, 'no', removed)) return null
      owner.deposited -= removed
      reserve -= amount
    } else if (action === 'cashout' || action === 'partial') {
      // The vault now owns these units. They stay in circulation.
      const bps = action === 'cashout' ? 10_000 : event.bps
      if (
        !bps ||
        !Number.isInteger(bps) ||
        bps < 1 ||
        bps > 10_000 ||
        (action === 'partial' && bps === 10_000)
      )
        return null
      const sold = (n: bigint) => (n * BigInt(bps)) / 10_000n
      const basis = sold(owner.deposited)
      if (basis < amount || vault === undefined || vault < amount) return null
      sales.push({ event, basis })
      vault -= amount
      owner.yes -= sold(owner.yes)
      owner.no -= sold(owner.no)
      owner.deposited -= basis
    } else return null

    const nextY = payout(yes, me.yes)
    const nextN = payout(no, me.no)
    if (nextY !== y || nextN !== n) {
      log.push({
        event,
        yes: xlm(nextY),
        no: xlm(nextN),
        deltaYes: xlm(nextY - y),
        deltaNo: xlm(nextN - n),
      })
      y = nextY
      n = nextN
    }
  }
  if (
    !seed ||
    (m.version === 4 && fees !== stroops(m.lpFees ?? -1)) ||
    (vault !== undefined && m.vault !== undefined && vault !== stroops(m.vault)) ||
    seed !== stroops(m.seeded) ||
    reserve !== stroops(m.reserve) ||
    yes.face !== stroops(m.yesFace) ||
    no.face !== stroops(m.noFace)
  )
    return null
  if (onVerified) {
    const holdings = new Map<string, Trader>()
    for (const [owner, h] of accounts)
      holdings.set(owner, { yes: payout(yes, h.yes), no: payout(no, h.no), deposited: h.deposited })
    onVerified({ holdings, sales })
  }
  return { yes: xlm(y), no: xlm(n), log: log.reverse() }
}

// If this order fills and a single opposing order follows it, how much will
// the incremental claim be worth? Whole stroops, same floor as purchase().
export function growthPreview(
  m: Market,
  onYes: boolean,
  order: number,
  opposing: number,
  now = Math.floor(Date.now() / 1000),
) {
  if (m.version === 4) {
    const a = previewEntry(m, onYes, order, now)
    const b = a && previewEntry(a.market, !onYes, opposing, now)
    if (!a || !b) return null
    const leg = onYes
      ? { face: stroops(b.market.yesFace), units: BigInt(b.market.yesUnits!) }
      : { face: stroops(b.market.noFace), units: BigInt(b.market.noUnits!) }
    const after = payout(leg, onYes ? a.owner.yes : a.owner.no)
    return { current: xlm(a.face), after: xlm(after), credit: xlm(after - a.face) }
  }
  if (m.version === 1 || !m.yesUnits || !m.noUnits || !m.seeded) return null
  const yes = { face: stroops(m.yesFace), units: BigInt(m.yesUnits) }
  const no = { face: stroops(m.noFace), units: BigInt(m.noUnits) }
  const owner = { yes: 0n, no: 0n, deposited: 0n },
    other = { ...owner }
  const reserve = stroops(m.reserve),
    half = stroops(m.seeded) / 2n,
    amount = stroops(order),
    next = stroops(opposing)
  if (amount <= 0n || next <= 0n || reserve + amount + next > 100000000000000n || half === 0n)
    return null
  const current = buy(reserve, half, yes, no, owner, onYes, amount)
  buy(reserve + amount, half, yes, no, other, !onYes, next)
  const after = payout(onYes ? yes : no, onYes ? owner.yes : owner.no)
  return { current: xlm(current), after: xlm(after), credit: xlm(after - current) }
}

// Rebuild the post-trade fields used for the next quote. A hedge and burn
// produce one observation, just as they do in release() on the contract.
export function observed(
  m: Market,
  reserve: bigint,
  yes: Leg,
  no: Leg,
  lpFees: bigint,
  now: number,
): Market {
  const before = riskTerms(m, true, now)
  const next = {
    ...m,
    reserve: xlm(reserve),
    lpFees: xlm(lpFees),
    yesFace: xlm(yes.face),
    noFace: xlm(no.face),
    yesUnits: String(yes.units),
    noUnits: String(no.units),
  }
  const { odds } = riskTerms(next, true, now)
  return {
    ...next,
    yesPct: Number(odds) / 100,
    shock: Math.max(Number(before.shock), Math.abs(Number(odds - before.odds))),
    updated: now,
  }
}

// One independent trader buying into a hypothetical v4 market.
export function previewEntry(m: Market, onYes: boolean, order: number, now: number) {
  if (m.version !== 4 || !m.yesUnits || !m.noUnits || now < m.opens || m.seeded <= 0) return null
  const amount = stroops(order)
  const terms = riskTerms(m, onYes, now)
  if (amount <= 0n || amount > terms.limit) return null
  const yes = { face: stroops(m.yesFace), units: BigInt(m.yesUnits) },
    no = { face: stroops(m.noFace), units: BigInt(m.noUnits) }
  const owner = { yes: 0n, no: 0n, deposited: 0n }
  const fee = feeFor(amount, terms.fee),
    credit = (onYes ? no : yes).face ? fee / 4n : 0n
  const reserve = stroops(m.reserve),
    fees = stroops(m.lpFees ?? 0)
  const face = buy(reserve - fees, stroops(m.seeded) / 2n, yes, no, owner, onYes, amount, {
    fee,
    credit,
  })
  if (face <= amount) return null
  const market = observed(m, reserve + amount, yes, no, fees + fee - credit, now)
  return { market, face, owner, fee, credit }
}
