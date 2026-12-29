import { Contract, scValToNative, xdr } from '@stellar/stellar-sdk'
import { read, server, sc, v1, xlm, retry } from './ledger'
import type { Activity, Asset, Market, Snapshot } from './model'
import deployment from '../chain/deployment.json'
import archive from '../chain/snapshot.json'

import type { Version, Review, Limit } from './model'
import v3 from '../chain/v3.json'
type Health = { latestLedger: number; oldestLedger: number }
const initial = archive as Snapshot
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
    invalid: m.result === 3,
    result: m.result === 1 ? 'yes' : m.result === 2 ? 'no' : null,
    seeded: xlm(m.seeded),
    reserve: xlm(m.reserve),
    yesPct: poolOdds(m, version >= 2 ? m.seeded : 0n),
    yesFace: xlm(m.yes_face),
    noFace: xlm(m.no_face),
    vault: xlm(m.vault),
    vaultTotal: xlm(m.vault_total),
    yesUnits: m.yes_units?.toString(),
    noUnits: m.no_units?.toString(),
    vaultOpen: version >= 2 && m.vault === m.vault_total,
  }
}
export const contractId = (v: Version) =>
  v === 3 ? v3.contractId : v === 2 ? deployment.contractId : v1
export function archived(v: Version) {
  return v === 1 || initial.contract === contractId(v) || initial.contracts?.[v] === contractId(v)
}

// RPC can end a page early after scanning 10,000 ledgers, even when the
// contract emitted no events in that span. Only stop at the requested head.
export async function history(
  version: Version,
  from = version === 3 ? v3.deployedLedger : version === 1 ? 6455570 : deployment.deployedLedger,
  markets: Market[] = [],
  health?: Health,
) {
  const head = health ?? (await server.getHealth())
  let start = Math.max(from, head.oldestLedger)
  if (start > head.latestLedger) return []
  const filters = [{ type: 'contract' as const, contractIds: [contractId(version)] }]
  const seeds = new Map(markets.map((m) => [m.id, BigInt(Math.round(m.seeded * 1e7))]))
  const found: Activity[] = []
  let cursor: string | undefined
  for (;;) {
    const response = await retry(() =>
      server.getEvents(
        cursor ? { filters, cursor, limit: 500 } : { filters, startLedger: start, limit: 500 },
      ),
    ).catch(async (error) => {
      // The first ledger can expire between getHealth and the initial request.
      if (cursor || start !== head.oldestLedger) throw error
      const current = await server.getHealth()
      if (current.oldestLedger <= start) throw error
      start = current.oldestLedger
      return server.getEvents({ filters, startLedger: start, limit: 500 })
    })
    for (const e of response.events) {
      const [tag, id, user] = e.topic.map((t) => scValToNative(t))
      if (e.inSuccessfulContractCall === false) continue
      const v = scValToNative(e.value)
      if (tag !== 'activity') {
        if (version === 3 && ['order', 'review', 'comment'].includes(tag)) {
          found.push({
            version,
            id,
            hash: e.txHash,
            eventId: e.id,
            time: Date.parse(e.ledgerClosedAt) / 1000,
            amount: 0,
            address: user,
            action:
              tag === 'order'
                ? ['order', 'filled', 'cancelled'][v.status]
                : tag === 'review'
                  ? v.action
                  : 'comment',
            text: tag === 'comment' ? (typeof v === 'string' ? v : v.text) : undefined,
            choice: v.choice,
            num: v.num,
          })
        }
        continue
      }
      found.push({
        id,
        version,
        hash: e.txHash,
        time: Date.parse(e.ledgerClosedAt) / 1000,
        address: user || v.user,
        action: v.action,
        amount: xlm(v.amount),
        yes: v.yes,
        bps: v.action === 'partial' ? Number(v.face) : undefined,
        face: ['start', 'settle', 'partial'].includes(v.action) ? undefined : xlm(v.face),
        yesPct: v.reserve != null ? poolOdds(v, version >= 2 ? (seeds.get(id) ?? 0n) : 0n) : undefined,
      })
    }
    const next = response.cursor
    if (!next || cursor === next) break
    // End-of-range cursors encode a Stellar TOID followed by MAX_UINT32.
    if (/^\d+-4294967295$/.test(next)) {
      const scanned = Number(BigInt(next.split('-')[0]) >> 32n)
      if (scanned >= Math.min(head.latestLedger, response.latestLedger)) break
    }
    cursor = next
  }
  return found.reverse()
}

export function mergeActivity(recent: Activity[], prior: Activity[]): Activity[] {
  const indexed = new Map<string, Activity>()
  // Newest-first, including reverse operation order within each transaction.
  for (const event of [...recent, ...prior]) {
    const key = [event.version, event.hash, event.id, event.action, event.eventId || ''].join('/')
    if (!indexed.has(key)) indexed.set(key, event)
  }
  return Array.from(indexed.values()).sort((a, b) => b.time - a.time)
}

// Read up to 90 keys per request. Build keys lazily so several weeks of
// quarter-hour rounds never allocate all the XDR structures in one batch.
export async function fetchEntries(
  chain: Contract,
  keys: { name: string; id: number; account?: string; num?: number }[],
  accept: (name: string, id: number, item: ReturnType<typeof scValToNative>, num?: number) => void,
) {
  let cursor = 0
  async function worker() {
    while (cursor < keys.length) {
      let end = Math.min(cursor + 90, keys.length)
      // Keep a market, its account and its pledge on one ledger snapshot.
      while (
        end < keys.length &&
        end > cursor &&
        keys[end].num == null &&
        keys[end].id === keys[end - 1].id
      )
        end--
      if (end === cursor) throw Error('Too many keys for one market.')
      const batch = keys.slice(cursor, end)
      cursor = end
      const page = batch.map(({ name, id, account, num }) => {
        const key = xdr.ScVal.scvVec([
          xdr.ScVal.scvSymbol(name),
          sc.id(id),
          ...(num != null ? [sc.id(num)] : []),
          ...(account ? [sc.address(account)] : []),
        ])
        return xdr.LedgerKey.contractData(
          new xdr.LedgerKeyContractData({
            contract: chain.address().toScAddress(),
            key,
            durability: xdr.ContractDataDurability.persistent(),
          }),
        )
      })
      const { entries } = await retry(() => server.getLedgerEntries(...page))
      for (const entry of entries) {
        const data = entry.val.contractData()
        const [name, id, num] = scValToNative(data.key())
        accept(name, id, scValToNative(data.val()), num)
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
// Fetch immutable group mappings with the mutable order counts. Never use a
// previously cached order status to enable execution after a refund or fill.
export async function attachBook(chain: Contract, markets: Market[]) {
  const groups = new Map<number, number>(),
    counts = new Map<number, number>()
  const reviews = new Map<number, Review>(),
    orders = new Map<number, Limit[]>()
  const keys = markets.flatMap((m) => [
    ...(m.oracle || m.review ? [] : [{ name: 'Group', id: m.id }]),
    { name: 'Orders', id: m.id },
  ])
  for (const m of markets) if (m.review) groups.set(m.id, m.review.first)
  await fetchEntries(chain, keys, (tag, id, value) => {
    ;(tag === 'Group' ? groups : counts).set(id, Number(value))
  })
  const extra: { name: string; id: number; num?: number }[] = Array.from(
    new Set(groups.values()),
    (id) => ({ name: 'Review', id }),
  )
  for (const [id, count] of counts)
    for (let num = 1; num <= count; num++) extra.push({ name: 'Order', id, num })
  await fetchEntries(chain, extra, (tag, id, v, num) => {
    if (tag === 'Review') reviews.set(id, { ...v, window: Number(v.window), until: Number(v.until) })
    if (tag === 'Order' && num != null) {
      if (!orders.has(id)) orders.set(id, [])
      orders
        .get(id)!
        .push({
          num,
          status: v.status,
          user: v.user,
          yes: v.yes,
          expires: Number(v.expires),
          amount: xlm(v.amount),
          min: xlm(v.min_face),
        })
    }
  })
  for (const m of markets) {
    const root = groups.get(m.id)
    if (root && !reviews.has(root)) throw Error('Missing resolution data')
    m.review = root ? reviews.get(root) : undefined
    m.orders = orders.get(m.id)?.sort((a, b) => b.num - a.num) ?? []
  }
}
export async function listMarkets(version: Version, count: number): Promise<Market[]> {
  const markets: Market[] = []
  const keys = Array.from({ length: count }, (_, i) => ({ name: 'Market', id: i + 1 }))
  await fetchEntries(new Contract(contractId(version)), keys, (_, id, item) =>
    markets.push(toMarket(item, id, version)),
  )
  if (version === 3) await attachBook(new Contract(contractId(version)), markets)
  return markets.sort((a, b) => a.id - b.id)
}
export async function publicSnapshot(version: Version): Promise<Snapshot> {
  const contract = contractId(version)
  const current = await server.getHealth()
  const markets = await listMarkets(version, await read(contract, 'count'))
  const prior = archived(version) ? initial.activity.filter((a) => a.version === version) : []
  const events = await history(version, undefined, markets, current)
  return {
    markets,
    activity: mergeActivity(events, prior),
    positions: [],
    ledger: current.latestLedger,
    contract,
    source: 'snapshot',
  }
}
