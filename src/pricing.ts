import type { Market } from './model'
import { tradingEnd } from './util'

const BP = 10000n
const min = (a: bigint, b: bigint) => (a < b ? a : b)
const abs = (a: bigint) => (a < 0n ? -a : a)
export function riskTerms(m: Market, yes: boolean, now: number, held = 0n) {
  const n = (value: number) => BigInt(Math.round(value * 1e7))
  const seed = n(m.seeded),
    reserve = n(m.reserve)
  const available = reserve - n(m.lpFees ?? 0) - seed / 2n
  const a = available - n(m.yesFace),
    b = available - n(m.noFace)
  const odds = a + b === 0n ? 5000n : (b * BP) / (a + b)
  const window = Math.max(1, Math.min(3600, Math.floor((m.closes - m.opens) / 4)))
  const late = BigInt(Math.floor((10000 * Math.max(0, window - Math.max(0, m.closes - now))) / window))
  const shock = BigInt(
    Math.floor(((m.shock ?? 0) * Math.max(0, 900 - Math.max(0, now - (m.updated ?? 0)))) / 900),
  )
  const fee = 300n + (abs(2n * odds - BP) * 400n) / BP + min(300n, shock / 4n) + (late * 800n) / BP
  const scale = BP - (late * 7n) / 10n - min(1500n, shock / 2n)
  const wallet = (seed * scale) / BP
  const limit =
    now >= tradingEnd(m) || wallet <= held
      ? 0n
      : min(
          100000000000000n - reserve,
          min(wallet - held, (min(seed, yes ? a : b) * scale) / (2n * BP)),
        )
  return { fee, limit, wallet, shock, late, odds }
}
export const feeFor = (amount: bigint, rate: bigint) => (amount * rate + 9999n) / 10000n
