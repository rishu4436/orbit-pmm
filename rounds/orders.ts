// Permissionless v3/v4 execution. Never accept wallet secrets, market IDs, order
// terms or destination addresses from the outside. Rediscover escrow on restart.
import { Contract, Keypair } from '@stellar/stellar-sdk'
import { build, fetchEntries, network, read, sc, server, submit, wait } from '../src/ledger.ts'
import v3 from '../chain/v3.json'
import { target } from './target.ts'
import { ensureAccount } from './keeper.ts'

const deployment = target.version === 4 ? target.manifest : v3
const contract = new Contract(deployment.contractId)
const sponsor = Keypair.random()
type Ticket = { id: number; num: number }
type Order = Ticket & { expires: bigint; status: number; amount: bigint; min_face: bigint }
type Action = 'fill_order' | 'cancel_order'
const pageSize = 90
const checks = 12
const writes = 3
const stats = {
  ledger: 0,
  checked: 0,
  waiting: 0,
  eligible: 0,
  expired: 0,
  failed: 0,
  filled: 0,
  refunded: 0,
  lastReceipt: null as null | (Ticket & { method: Action; hash: string; ledger: number }),
}
let nextMarket = 1
const nextOrder = new Map<number, number>()
let pending: (Ticket & { method: Action; hash: string; until: number }) | undefined

export function orderStatus() {
  return { ...stats, pendingHash: pending?.hash ?? null, nextMarket }
}

// Rotate through live storage, including closed markets with unclaimed refunds.
// Limit both allocations and RPC work even if a market has millions of old orders.
async function discover(count: number) {
  const start = nextMarket <= count ? nextMarket : 1
  const end = Math.min(count, start + pageSize - 1)
  const keys = Array.from({ length: end - start + 1 }, (_, i) => ({ name: 'Orders', id: start + i }))
  const counts = new Map<number, number>()
  await fetchEntries(contract, keys, (_, id, total) => counts.set(id, total))
  const tickets: Ticket[] = []

  // Interleave markets so one long queue cannot block the others.
  for (let offset = 0; tickets.length < pageSize; offset++) {
    const before = tickets.length
    for (const { id } of keys) {
      const total = counts.get(id) ?? 0
      if (offset >= total) continue
      const num = (((nextOrder.get(id) ?? 1) - 1 + offset) % total) + 1
      tickets.push({ id, num })
      if (tickets.length === pageSize) break
    }
    if (tickets.length === before) break
  }
  const orders = new Map<string, Order>()
  await fetchEntries(
    contract,
    tickets.map((t) => ({ name: 'Order', ...t })),
    (_, id, o, num) => {
      orders.set(id + '/' + num, { ...o, id, num })
    },
  )
  nextMarket = end === count ? 1 : end + 1
  return tickets.map(({ id, num }) => ({ id, num, order: orders.get(id + '/' + num) }))
}

function advance(id: number, count: number) {
  nextMarket = id === count ? 1 : id + 1
}

function confirmed(receipt: NonNullable<typeof pending>, ledger: number) {
  const { id, num, method, hash } = receipt
  if (method === 'fill_order') stats.filled++
  else stats.refunded++
  stats.lastReceipt = { id, num, method, hash, ledger }
  console.log('Orbit order', JSON.stringify(stats.lastReceipt))
  pending = undefined
}

async function reconcile() {
  if (!pending) return
  const prior = await server.getTransaction(pending.hash)
  if (prior.status === 'SUCCESS') return confirmed(pending, prior.ledger)
  if (prior.status === 'NOT_FOUND' && !(Number(prior.latestLedgerCloseTime) > pending.until))
    throw Error('Waiting for order transaction confirmation')
  pending = undefined
}

async function execute(o: Order, method: Action) {
  await ensureAccount(sponsor)
  const account = await server.getAccount(sponsor.publicKey())
  const op = contract.call(method, sc.id(o.id), sc.id(o.num))
  // Simulate again against current state with the actual fee payer. The
  // contract checks status, expiry and payout atomically at inclusion.
  const tx = await server.prepareTransaction(build(account, op))
  tx.sign(sponsor)
  pending = {
    id: o.id,
    num: o.num,
    method,
    hash: tx.hash().toString('hex'),
    until: Number(tx.timeBounds!.maxTime),
  }
  const result = await submit(tx)
  confirmed(pending, result.ledger)
}

export async function orderCycle(checkOnly = false) {
  const [info, tip] = await Promise.all([server.getNetwork(), server.getLatestLedger()])
  if (info.passphrase !== network) throw Error('Unexpected network')
  const now = Number((tip as { closeTime?: string }).closeTime)
  if (!Number.isSafeInteger(now) || Math.abs(Date.now() / 1000 - now) > 60)
    throw Error('Stale Testnet ledger')
  if (!checkOnly) await reconcile()
  const count: number = await read(deployment.contractId, 'count')
  const tickets = await discover(count)
  Object.assign(stats, {
    ledger: tip.sequence,
    checked: 0,
    waiting: 0,
    eligible: 0,
    expired: 0,
    failed: 0,
  })
  let attempts = 0
  for (const { id, num, order: o } of tickets) {
    // Advance only as far as we actually checked. On an early exit, give
    // the next market the first slot and keep the rest for a future pass.
    nextOrder.set(id, num + 1)
    if (o?.status !== 0) continue
    const expired = o.expires <= BigInt(now)
    const method = expired ? 'cancel_order' : 'fill_order'
    stats.checked++
    try {
      const value = await read(deployment.contractId, method, sc.id(o.id), sc.id(o.num))
      if (typeof value !== 'bigint' || (expired ? value !== o.amount : value < o.min_face))
        throw Error('Inconsistent simulation')
      if (expired) stats.expired++
      else stats.eligible++
      if (!checkOnly) {
        attempts++
        await execute(o, method)
      }
    } catch (error) {
      // Do not reuse the fee payer until an ambiguous submission is reconciled.
      if (pending) throw error
      // Market closed, unseeded, at capacity, below minimum, too small or raced.
      if (/Error\(Contract, #(?:6|7|9|10|16|26|28|30|31)\)/.test(String(error))) stats.waiting++
      else stats.failed++
    }
    if (attempts === writes || stats.checked === checks) {
      advance(id, count)
      break
    }
  }
  if (stats.failed) throw Error('Order checks failed. Retrying from ledger state.')
}

async function cli() {
  const check = process.argv.includes('--check')
  const watch = process.argv.includes('--watch')
  if (!check && !watch && !process.argv.includes('--once'))
    throw Error('Choose --check, --once or --watch')
  do {
    try {
      await orderCycle(check)
      if (!watch) console.log(orderStatus())
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Order cycle failed')
      if (!watch) process.exitCode = 1
    }
    if (watch) await wait(10000)
  } while (watch)
}
if (/(^|[/\\])orders\.(ts|js)$/.test(process.argv[1] ?? '')) void cli()
