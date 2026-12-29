// All times in ledger seconds. The contract enforces exactly the same boundaries.
export const PERIOD = 900
export const FRESHNESS = 300
export const FEED = 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63'
export const TICKERS = ['XLM', 'BTC'] as const
export type Ticker = (typeof TICKERS)[number]
export type Observation = { price: bigint; timestamp: bigint }

export function schedule(now: number) {
  const boundary = Math.floor(now / PERIOD) * PERIOD
  const left = boundary + PERIOD - now
  // Allow time to include a create and seed transaction for each asset.
  const next = boundary + (left > 90 ? PERIOD : 2 * PERIOD)
  return {
    boundary,
    next,
    inWindow: now < boundary + FRESHNESS,
    // During an observation window check often; otherwise sleep until the next transition.
    sleep: Math.min(left, now < boundary + FRESHNESS ? 20 : 180),
  }
}

export function eligible(price: Observation | null | undefined, boundary: number, now: number) {
  return (
    boundary % PERIOD === 0 &&
    now >= boundary &&
    now < boundary + FRESHNESS &&
    price != null &&
    price.price > 0n &&
    price.timestamp === BigInt(boundary)
  )
}

// A round with no recorded opening is refundable after its deadline.
// Never use the first price we see after a missed opening as a substitute.
export function observationAction(
  round: { opens: bigint; closes: bigint; seeded: bigint; open_price: bigint; result: number },
  boundary: number,
) {
  if (round.result || round.seeded < 2n) return
  if (round.opens === BigInt(boundary) && round.open_price === 0n) return 'start_round'
  if (round.closes === BigInt(boundary) && round.open_price > 0n) return 'settle'
}
