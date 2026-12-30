import { currentVersion } from './version'
import type { Action, Market } from './model'
import { PERIODS, type Period, type Ticker } from '../rounds/schedule'

export const categories = [
  'Crypto',
  'Technology',
  'Politics',
  'Sports',
  'Entertainment',
  'Community',
] as const
type Category = (typeof categories)[number]
type Create = Extract<Action, { type: 'create' }>
type Interval = Extract<Action, { type: 'interval' }>
export type Rules = {
  category: Category
  question: string
  outcomes: string[]
  source: string
  rules: string
  arbiter: string
  opens: number
  closes: number
  grace: number
  window: number
}
export const byteLength = (s: string) => new TextEncoder().encode(s).length
const maxAge = 90 * 86400
const separator = ' · '
const present = (s: string) => /[^\x00-\x20]/.test(s)

export function reviewDraft(draft: Create | null, now: number): Rules {
  const category = categories.find((c) => draft?.question.startsWith('[' + c + '] ')) ?? 'Community'
  return {
    category,
    question: draft?.question.replace('[' + category + '] ', '') ?? '',
    outcomes: draft?.options?.map((q) =>
      q.startsWith(draft.question + separator) ? q.slice(draft.question.length + separator.length) : q,
    ) ?? ['', ''],
    source: draft?.source ?? '',
    rules: draft?.rules ?? '',
    arbiter: draft?.arbiter ?? '',
    opens: draft?.opens ?? (Math.floor(now / 60) + 10) * 60,
    closes: draft?.closes ?? (Math.floor(now / 60) + 1440) * 60,
    grace: draft ? draft.deadline - draft.closes : 86400,
    window: draft?.window ?? 3600,
  }
}

// The contract limits UTF-8 bytes in each complete question, including
// the category and the outcome attached to a linked market.
export function reviewedMarket(d: Rules, multi: boolean, resolver: string, now: number): Create {
  const question = '[' + d.category + '] ' + d.question.trim()
  if (!categories.includes(d.category) || !present(d.question.trim())) throw Error('Enter a question.')
  const choices = d.outcomes.map((v) => v.trim())
  if (multi) {
    if (choices.length < 2 || choices.length > 6 || choices.some((c) => !present(c)))
      throw Error('Enter two to six outcomes.')
    if (new Set(choices).size !== choices.length) throw Error('Give each outcome a different name.')
  }
  const options = multi ? choices.map((c) => question + separator + c) : undefined
  if ((options ?? [question]).some((q) => byteLength(q) > 180))
    throw Error('Each question including category and outcome must fit in 180 bytes.')
  const source = d.source.trim(),
    rules = d.rules.trim(),
    arbiter = d.arbiter.trim()
  if (!present(source) || byteLength(source) > 256)
    throw Error('Enter an evidence source of up to 256 bytes.')
  if (!present(rules) || byteLength(rules) > 512)
    throw Error('Enter resolution rules of up to 512 bytes.')
  if (!/^G[A-Z2-7]{55}$/.test(arbiter)) throw Error('Enter the arbiter’s Stellar account address.')
  if (arbiter === resolver) throw Error('The arbiter must use a different account from the creator.')
  const { opens, closes, window, grace } = d
  const deadline = closes + grace
  if (![opens, closes, window, deadline].every(Number.isSafeInteger) || opens <= now || closes <= opens)
    throw Error('Set a future opening followed by a later closing time.')
  if (currentVersion === 4 && closes - opens < 20) throw Error('Trading needs at least 20 seconds.')
  if (window < 60 || grace <= window)
    throw Error(
      'The challenge period must last at least one minute and end before the refund deadline.',
    )
  if (deadline > now + maxAge) throw Error('The refund deadline must fall within 90 days of creation.')
  return {
    type: 'create',
    id: 0,
    version: currentVersion,
    question,
    ...(options ? { options } : {}),
    source,
    rules,
    arbiter,
    opens,
    closes,
    window,
    deadline,
  }
}

export async function validateArbiter(address: string) {
  const { StrKey } = await import('@stellar/stellar-sdk')
  if (!StrKey.isValidEd25519PublicKey(address)) throw Error('Check the arbiter’s Stellar address.')
}

// UTC grid slots are keyed by deployment, asset, duration and timestamp.
// Allow room for the entire round plus its 30-minute refund period.
export function intervalSlots(markets: Market[], asset: Ticker, period: Period, now: number) {
  if (!PERIODS.includes(period)) return []
  const taken = new Set(
    markets
      .filter(
        (m) =>
          m.version === currentVersion &&
          m.oracle &&
          m.asset === asset &&
          m.closes - m.opens === period,
      )
      .map((m) => m.opens),
  )
  const result: number[] = []
  const first = (Math.floor(now / period) + 1) * period
  const last = now + maxAge - period - 1800
  for (let slot = first; slot <= last; slot += period) if (!taken.has(slot)) result.push(slot)
  return result
}
export function intervalMarket(
  markets: Market[],
  asset: Ticker,
  seconds: Period,
  opens: number,
  now: number,
): Interval {
  if (!intervalSlots(markets, asset, seconds, now).includes(opens))
    throw Error('Choose an available opening.')
  return { id: 0, version: currentVersion, type: 'interval', asset, seconds, opens }
}
