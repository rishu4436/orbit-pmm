import type { Market, Position } from './model'
import { maximumSale } from './depth.ts'
import { riskTerms } from './pricing'
import { previewEntry, xlm } from './replay'

export const opening: Market = {
  version: 4,
  id: 1,
  question: 'Simulated market',
  resolver: '',
  asset: 'OTHER',
  oracle: false,
  opens: 100,
  closes: 3700,
  deadline: 4000,
  result: null,
  seeded: 200,
  reserve: 200,
  lpFees: 0,
  yesFace: 0,
  noFace: 0,
  yesUnits: '0',
  noUnits: '0',
  yesPct: 50,
  vaultTotal: 80,
  vault: 80,
  floorBps: 7500,
}

export function scenario(flow: number, yes: boolean, amount: number, left: number, floorBps: number) {
  const now = opening.closes - left
  const start = { ...opening, floorBps }
  const prior = flow ? previewEntry(start, flow > 0, Math.abs(flow), opening.opens) : null
  const market = prior?.market ?? start
  const terms = riskTerms(market, yes, now)
  const order = previewEntry(market, yes, amount, now)
  if (!order) return { market, terms, order: null, exit: null }
  const position: Position = {
    id: market.id,
    version: 4,
    yes: yes ? xlm(order.face) : 0,
    no: yes ? 0 : xlm(order.face),
    seeded: 0,
    claimed: false,
    deposited: amount,
    yesUnits: String(order.owner.yes),
    noUnits: String(order.owner.no),
  }
  const exit = maximumSale(order.market, position, now)
  return { market, terms, order, exit }
}
