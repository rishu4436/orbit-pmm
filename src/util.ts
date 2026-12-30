import type { Action, Activity, Market, Position, Snapshot } from './model'
export const v1 = 'CAHOK532O42MJBIXL5JHZHUG4O2DCL5KE7ORMG6HLIADZL4QQ3OJFE5C'
export const explorer = (type: string, id: string) =>
  'https://stellar.expert/explorer/testnet/' + type + '/' + encodeURIComponent(id)
export const name = (a: Market['asset']) =>
  ({ BTC: 'Bitcoin', ETH: 'Ethereum', XLM: 'Stellar', SOL: 'Solana', OTHER: 'Community' })[a]
export const fmt = (n: number, d = 2) =>
  Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: d }) : '—'
export const money = (n: number) => fmt(n, n > 0 && n < 0.01 ? 7 : 4) + ' XLM'
export const price = (n: number) => '$' + fmt(n, n < 10 ? 7 : 2)
export const stamp = (t: number) =>
  new Date(t * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
export const now = () => Math.floor(Date.now() / 1000)
export const short = (s: string) => (s.length > 16 ? s.slice(0, 5) + '…' + s.slice(-5) : s)
export const key = (p: { id: number; version: number }) => p.version + '/' + p.id
export const route = (p: { id: number; version: number }) => '#market/' + key(p)
export const roundLabel = (m: Market) =>
  ({ 300: '5 min', 900: '15 min', 3600: '1 hour', 86400: '1 day' })[m.closes - m.opens] ?? 'Round'
export const tradingEnd = (m: Market) =>
  m.version === 4 ? m.closes - Math.min(60, Math.floor((m.closes - m.opens) / 20)) : m.closes
export const phase = (m: Market, t: number) =>
  m.result
    ? 'Resolved'
    : m.invalid || t >= m.deadline
      ? 'Refund'
      : t >= m.closes
        ? 'Closed'
        : t >= tradingEnd(m)
          ? 'Locked'
          : t < m.opens
            ? 'Seeding'
            : !m.seeded
              ? 'Unfunded'
              : m.oracle && !m.target
                ? 'Awaiting price'
                : 'Open'
export function claimDue(m: Market, p: Position | undefined, t: number) {
  if (!p || p.claimed) return 0
  if (m.result) return m.result === 'yes' ? p.yes : p.no
  return m.invalid || t >= m.deadline ? (p.refundable ?? p.deposited + p.seeded) : 0
}
export function roundWindow(m: Market) {
  const clock = (t: number) =>
    new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const date = new Date(m.opens * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return date + ' · ' + clock(m.opens) + '–' + clock(m.closes)
}
export const clock = (diff: number) => {
  if (diff <= 0) return '0s'
  if (diff >= 86400) return Math.floor(diff / 86400) + 'd ' + Math.floor((diff % 86400) / 3600) + 'h'
  if (diff >= 3600) return Math.floor(diff / 3600) + 'h ' + Math.floor((diff % 3600) / 60) + 'm'
  return Math.floor(diff / 60) + 'm ' + (diff % 60) + 's'
}
export const timeLeft = (m: Market, t: number) => {
  const s = phase(m, t)
  if (s === 'Resolved') return 'Settled · ' + m.result?.toUpperCase()
  if (s === 'Seeding') return 'Opens in ' + clock(m.opens - t)
  if (s === 'Open') return clock(tradingEnd(m) - t) + ' left'
  if (s === 'Locked') return 'Resolution opens in ' + clock(m.closes - t)
  if (s === 'Closed') return 'Awaiting result'
  return s
}
export const actNames: Record<string, string> = {
  partial: 'Partial sale',
  order: 'Limit placed',
  filled: 'Limit filled',
  cancelled: 'Limit refunded',
  comment: 'Comment',
  propose: 'Proposal',
  dispute: 'Challenge',
  ruling: 'Ruling',
  invalid: 'Invalid result',
  buy: 'Prediction',
  seed: 'Liquidity',
  create: 'Market created',
  create_public: 'Market created',
  create_round: 'New round',
  claim: 'Claim',
  fund_vault: 'Vault deposit',
  vault: 'Vault deposit',
  fund: 'Vault deposit',
  pledge: 'Pledge',
  take_back: 'Take Back',
  take: 'Take Back',
  reuse: 'Reinvest',
  switch: 'Switch',
  switch_side: 'Switch',
  cashout: 'Cash out',
  start: 'Opening price',
  start_round: 'Opening price',
  settle: 'Settlement',
  resolve: 'Resolution',
  collect: 'Vault payout',
  execute: 'Escrow release',
  treasury: 'Pledge',
}
export const displayAct = (a: Activity) => actNames[a.action] || a.action.replaceAll('_', ' ')
export function series(m: Market, events: Activity[]) {
  const samples = events
    .filter(
      (e) =>
        key(e) === key(m) &&
        ['buy', 'switch', 'take_back', 'reuse'].includes(e.action) &&
        e.yesPct != null &&
        Number.isFinite(e.yesPct),
    )
    .reverse()
    .map((a) => a.yesPct!)
  if (!samples.length) return [m.yesPct, m.yesPct]
  if (Math.abs(samples[samples.length - 1] - m.yesPct) > 0.001) samples.push(m.yesPct)
  return [50, ...samples]
}
export const validAmount = (value: string) =>
  /^\d{1,8}(?:\.\d{0,7})?$/.test(value) && +value > 0 && +value <= 10000000
export const errorText = (e: unknown) =>
  (e instanceof Error
    ? e.message
    : typeof e === 'string'
      ? e
      : 'Could not complete the request.'
  ).slice(0, 230)
export function actionTitle(a: Action) {
  switch (a.type) {
    case 'create':
      return 'Create market'
    case 'buy':
      return 'Buy ' + (a.yes ? 'Yes' : 'No')
    case 'interval':
      return 'Schedule round'
    case 'limit':
      return 'Place ' + (a.yes ? 'Yes' : 'No') + ' limit order'
    case 'propose':
      return 'Propose outcome'
    case 'adjudicate':
      return 'Rule on dispute'
    case 'dispute':
      return 'Challenge outcome'
    case 'comment':
      return 'Post public comment'
    case 'finalize':
      return 'Finalize result'
    case 'fill_order':
      return 'Fill limit order'
    case 'cancel_order':
      return 'Refund limit order'
    case 'seed':
      return 'Add liquidity'
    case 'claim':
      return 'Claim funds'
    case 'take':
      return 'Take Back'
    case 'reuse':
      return 'Take Back & reinvest'
    case 'switch':
      return 'Switch to ' + (a.yes ? 'Yes' : 'No')
    case 'cashout':
      return 'Cash out'
    case 'vault':
      return 'Fund vault'
    case 'collect':
      return 'Collect vault share'
    case 'treasury':
      return 'Fund pledge'
    case 'execute':
      return 'Release escrow'
    case 'settle':
      return 'Settle with Reflector'
    case 'resolve':
      return 'Resolve ' + (a.yes ? 'Yes' : 'No')
    case 'start':
      return 'Record opening price'
  }
}
export function visibleMarkets(
  s: Snapshot,
  filter: string,
  search: string,
  sort: string,
  bookmarks: string[],
  t: number,
) {
  const term = search.trim().toLowerCase()
  return s.markets
    .filter((m) => {
      const status = phase(m, t)
      if (filter === 'Saved' && !bookmarks.includes(key(m))) return false
      if (filter === 'Live' && status !== 'Open') return false
      if (filter === 'Upcoming' && status !== 'Seeding') return false
      if (
        filter === 'Ended' &&
        !['Locked', 'Closed', 'Resolved', 'Refund', 'Unfunded'].includes(status)
      )
        return false
      if (filter === 'Pilot' && m.version !== 1) return false
      return !term || [name(m.asset), m.asset, m.question].join(' ').toLowerCase().includes(term)
    })
    .sort((a, b) => {
      if (sort === 'Ending soon')
        return Number(a.closes < t) - Number(b.closes < t) || a.closes - b.closes
      if (sort === 'Most liquidity') return b.reserve - a.reserve
      if (sort === 'Newest') return b.opens - a.opens
      const order = (m: Market) =>
        phase(m, t) === 'Open'
          ? m.version === 1
            ? 3
            : m.oracle
              ? 1
              : 0
          : phase(m, t) === 'Seeding'
            ? 2
            : 4
      return (
        order(a) - order(b) ||
        (order(a) === 4 ? b.closes - a.closes : 0) ||
        (a.oracle || b.oracle ? a.opens - b.opens : b.reserve - a.reserve) ||
        a.id - b.id
      )
    })
}
