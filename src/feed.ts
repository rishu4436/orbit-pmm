import { scValToNative } from '@stellar/stellar-sdk'
import { read, server, sc, v1, xlm } from './ledger'
import type { Activity, Asset, Market, Snapshot } from './model'
import deployment from '../chain/deployment.json'

type Version = 1 | 2
type Pool = { reserve: bigint; yes_face: bigint; no_face: bigint }
type MarketData = Pool & {
  question: string
  opens: bigint
  closes: bigint
  deadline: bigint
  resolver: string
  asset?: string
  result: number
  seeded: bigint
  yes_units?: bigint
  no_units?: bigint
  vault?: bigint
  vault_total?: bigint
  open_price?: bigint
  close_price?: bigint
}
export function assetFromText(text: string): Asset {
  if (/\b(btc|bitcoin)\b/i.test(text)) return 'BTC'
  if (/\b(eth|ethereum)\b/i.test(text)) return 'ETH'
  if (/\b(xlm|stellar)\b/i.test(text)) return 'XLM'
  if (/\b(sol|solana)\b/i.test(text)) return 'SOL'
  return 'OTHER'
}
export function poolOdds(p: Pool, seeded = 0n) {
  const yes = Number(p.reserve - seeded / 2n - p.yes_face),
    no = Number(p.reserve - seeded / 2n - p.no_face)
  return yes + no > 0 ? Math.round((10000 * no) / (yes + no)) / 100 : 50
}
export function toMarket(m: MarketData, id: number, version: Version): Market {
  const target = m.open_price ? Number(m.open_price) / 1e14 : undefined
  const price = m.close_price ? Number(m.close_price) / 1e14 : undefined
  const oracle = m.asset === 'BTC' || m.asset === 'XLM'
  return {
    id,
    version,
    question: m.question,
    asset: oracle ? (m.asset as Asset) : assetFromText(m.question),
    opens: Number(m.opens),
    closes: Number(m.closes),
    deadline: Number(m.deadline),
    resolver: m.resolver,
    oracle,
    target,
    price,
    result: m.result === 1 ? 'yes' : m.result === 2 ? 'no' : null,
    seeded: xlm(m.seeded),
    reserve: xlm(m.reserve),
    yesPct: poolOdds(m, version === 2 ? m.seeded : 0n),
    yesFace: xlm(m.yes_face),
    noFace: xlm(m.no_face),
    vault: xlm(m.vault),
    yesUnits: m.yes_units?.toString(),
    noUnits: m.no_units?.toString(),
    vaultOpen: version === 2 && m.vault === m.vault_total,
  }
}
const contractId = (v: Version) => (v === 2 ? deployment.contractId : v1)
export async function history(
  version: Version,
  from = version === 1 ? 6455570 : deployment.deployedLedger,
  markets: Market[] = [],
) {
  const filters = [{ type: 'contract' as const, contractIds: [contractId(version)] }]
  const since = from
  const found: Activity[] = []
  let cursor: string | undefined
  for (let page = 0; page < 10; page++) {
    const response = await server.getEvents(
      cursor ? { filters, cursor, limit: 500 } : { filters, startLedger: since, limit: 500 },
    )
    for (const e of response.events) {
      const [tag, id, user] = e.topic.map((t) => scValToNative(t))
      if (tag !== 'activity' || e.inSuccessfulContractCall === false) continue
      const v = scValToNative(e.value)
      found.push({
        id,
        version,
        hash: e.txHash,
        time: Date.parse(e.ledgerClosedAt) / 1000,
        address: user || v.user,
        action: v.action,
        amount: xlm(v.amount),
        yes: v.yes,
        face: ['start', 'settle'].includes(v.action) ? undefined : xlm(v.face),
        yesPct:
          v.reserve != null
            ? poolOdds(
                v,
                version === 2
                  ? BigInt(Math.round((markets.find((m) => m.id === id)?.seeded ?? 0) * 1e7))
                  : 0n,
              )
            : undefined,
      })
    }
    if (response.events.length < 500 || !response.cursor) break
    cursor = response.cursor
  }
  return found.reverse()
}
export async function listMarkets(version: Version, count: number): Promise<Market[]> {
  const id = contractId(version)
  const markets: Market[] = []
  for (let i = 1; i <= count; i += 6) {
    const group = Array.from({ length: Math.min(6, count + 1 - i) }, (_, j) => i + j)
    markets.push(
      ...(await Promise.all(
        group.map(async (n) => toMarket(await read(id, 'market', sc.id(n)), n, version)),
      )),
    )
  }
  return markets
}
export async function publicSnapshot(version: Version): Promise<Snapshot> {
  const contract = contractId(version)
  const current = await server.getLatestLedger()
  const markets = await listMarkets(version, await read(contract, 'count'))
  const activity = await history(version, undefined, markets)
  return { markets, activity, positions: [], ledger: current.sequence, contract, source: 'snapshot' }
}
