// Frontend adapter. All values decimal XLM, all times Unix seconds. Full precision for signing stays in the adapter.
export type Asset = 'BTC' | 'ETH' | 'XLM' | 'SOL' | 'OTHER'
export type WalletMode = 'temporary' | 'freighter' | 'passkey'
export type Wallet = { address: string; mode: WalletMode }
export type Market = {
  id: number
  version: 1 | 2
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
  version: 1 | 2
  yes: number
  no: number
  deposited: number
  seeded: number
  claimed: boolean
  initialYes?: number
  initialNo?: number
  available?: number
  refundable?: number
  vault?: number
  paid?: number
}
export type Activity = {
  id: number
  version: 1 | 2
  hash: string
  time: number
  address: string
  action: string
  amount: number
  yes?: boolean
  face?: number
  yesPct?: number
}
export type Snapshot = {
  markets: Market[]
  positions: Position[]
  activity: Activity[]
  balance?: number
  ledger: number
  contract: string
  source: 'live' | 'snapshot'
}
type Base = { id: number; version: 1 | 2 }
export type Action = Base &
  (
    | { type: 'buy'; amount: number; yes: boolean; min: number }
    | { type: 'seed' | 'vault' | 'take' | 'cashout'; amount: number; maxCost?: number; min?: number }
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
    | { type: 'create'; question: string; opens: number; closes: number; deadline: number }
  )
export type Quote = {
  payout: number
  cost?: number
  eligible?: boolean
  cash?: number
  remainingYes?: number
  remainingNo?: number
  refund?: number
}
export type Receipt = { hash: string; marketId?: number }
