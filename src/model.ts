export type Version = 1 | 2 | 3 | 4
export type Review = {
  first: number
  count: number
  source: string
  rules: string
  arbiter: string
  window: number
  choice: number
  evidence: string
  until: number
  challenger?: string
  objection: string
  ruling: string
}
export type Limit = {
  num: number
  user: string
  yes: boolean
  amount: number
  min: number
  expires: number
  status: number
}
// Frontend adapter. All values decimal XLM, all times Unix seconds. Full precision for signing stays in the adapter.
export type Asset = 'BTC' | 'ETH' | 'XLM' | 'SOL' | 'OTHER'
export type WalletMode = 'temporary' | 'freighter' | 'passkey' | 'device'
export type Wallet = { address: string; mode: WalletMode }
export type Market = {
  id: number
  version: Version
  invalid?: boolean
  review?: Review
  vaultTotal?: number
  floorBps?: number
  lpFees?: number
  inventory?: { yes: string; no: string; basis: string }
  shock?: number
  updated?: number
  orders?: Limit[]
  question: string
  asset: Asset
  opens: number
  closes: number
  deadline: number
  resolver: string
  oracle: boolean
  target?: number
  price?: number
  result: 'yes' | 'no' | null
  seeded: number
  reserve: number
  yesPct: number // 0-100
  yesFace: number
  noFace: number
  yesUnits?: string
  noUnits?: string
  vault?: number
  vaultOpen?: boolean
  treasury?: { recipient: string; amount: number; yes: boolean; executed: boolean }
}
export type Position = {
  id: number
  version: Version
  yes: number
  no: number
  deposited: number
  seeded: number
  claimed: boolean
  yesUnits?: string
  noUnits?: string
  initialYes?: number
  initialNo?: number
  available?: number
  refundable?: number
  vault?: number
  paid?: number
}
export type Activity = {
  id: number
  version: Version
  hash: string
  time: number
  address: string
  action: string
  amount: number
  yes?: boolean
  face?: number
  yesPct?: number
  text?: string
  num?: number
  choice?: number
  bps?: number
  eventId?: string
  fee?: number
  credit?: number
}
export type Snapshot = {
  markets: Market[]
  positions: Position[]
  activity: Activity[]
  balance?: number
  ledger: number
  contracts?: Partial<Record<Version, string>>
  contract: string
  source: 'live' | 'snapshot'
}
type Base = { id: number; version: Version }
export type Action = Base &
  (
    | { type: 'buy'; amount: number; yes: boolean; min: number }
    | {
        type: 'seed' | 'vault' | 'take' | 'cashout'
        amount: number
        floorBps?: number
        maxCost?: number
        min?: number
        bps?: number
      }
    | {
        type: 'reuse'
        amount: number
        destination: number
        stake?: number
        maxCost?: number
        yes: boolean
        min: number
      }
    | { type: 'switch'; maxCost?: number; amount: number; yes: boolean; min: number }
    | { type: 'claim' | 'settle' | 'execute' | 'collect' | 'start' }
    | { type: 'resolve'; yes: boolean }
    | { type: 'treasury'; amount: number; yes: boolean; recipient: string }
    | { type: 'interval'; asset: 'BTC' | 'XLM'; seconds: number; opens: number }
    | { type: 'propose' | 'adjudicate'; choice: number; text: string }
    | { type: 'dispute' | 'comment'; text: string }
    | { type: 'finalize' }
    | { type: 'limit'; amount: number; min: number; expires: number; yes: boolean }
    | { type: 'fill_order' | 'cancel_order'; num: number }
    | {
        type: 'create'
        options?: string[]
        rules?: string
        source?: string
        arbiter?: string
        window?: number
        question: string
        opens: number
        closes: number
        deadline: number
      }
  )
export type Quote = {
  fee?: number
  feeBps?: number
  credit?: number
  limit?: number
  discountBps?: number
  required?: number
  covered?: number
  payout: number
  cost?: number
  eligible?: boolean
  cash?: number
  remainingYes?: number
  remainingNo?: number
  refund?: number
}
export type Receipt = { hash: string; marketId?: number }
