// A fee-paying Testnet relayer. It cannot choose an amount, outcome or recipient.
// Only signed pledges emitted by the deployed contract are considered.
import { Contract, Keypair, scValToNative, xdr } from '@stellar/stellar-sdk'
import { build, network, read, sc, server, submit, wait } from '../src/ledger.ts'
import { target } from './target.ts'
import { ensureAccount } from './keeper.ts'

type Job = { id: number; owner: string; checkAt: number }
const { manifest } = target
const pending = new Map<string, Job>()
const contract = new Contract(manifest.contractId)
const sponsor = Keypair.random()
let paid = 0
let oldestScanned: number | undefined
let skippedLedgers = 0
let lastScan: number | undefined
let latestSeen = 0
let nextLedger = manifest.deployedLedger
const key = (id: number, owner: string) => id + '-' + owner
async function scan() {
  const ledgers = await server.getHealth()
  const latest = ledgers.latestLedger
  latestSeen = latest
  if (nextLedger > latest) return
  // A rolling RPC window may have pruned the original cursor during downtime.
  // Retain in-memory jobs, report gaps, and replay all events still available.
  const from = Math.max(nextLedger, ledgers.oldestLedger)
  if (!Number.isSafeInteger(from)) throw Error('Unknown history window')
  skippedLedgers += from - nextLedger
  nextLedger = from
  oldestScanned ??= from
  for (let chunk = 0; nextLedger <= latest && chunk < 10; chunk++) {
    // endLedger is exclusive. Omitting it on the final page includes the tip.
    const end = nextLedger + 5000
    await scanPage(nextLedger, end <= latest ? end : undefined)
    nextLedger = Math.min(end, latest + 1)
    lastScan = Date.now()
  }
}

async function scanPage(startLedger: number, endLedger?: number) {
  const contractIds = [manifest.contractId]
  const topics = ['pledge', 'execute']
  // Activity has a single shared event topic. Classify on the event payload.
  let cursor: string | undefined
  do {
    const filters = [
      {
        type: 'contract' as const,
        contractIds,
        topics: [[xdr.ScVal.scvSymbol('activity').toXDR('base64'), '*', '*']],
      },
    ]
    const batch = await server.getEvents({
      filters,
      limit: 500,
      ...(cursor ? { cursor } : { startLedger, endLedger }),
    })
    for (const e of batch.events) {
      if (endLedger && e.ledger >= endLedger) return
      if (e.inSuccessfulContractCall === false) continue
      const v = scValToNative(e.value)
      if (!topics.includes(v.action)) continue
      const [, id, owner] = e.topic.map((k) => scValToNative(k))
      if (v.action === 'pledge') pending.set(key(id, owner), { id, owner, checkAt: 0 })
      else pending.delete(key(id, owner))
    }
    if (batch.events.length === 500 && (!batch.cursor || batch.cursor === cursor))
      throw Error('Incomplete event page')
    cursor = batch.events.length === 500 ? batch.cursor : undefined
  } while (cursor)
}
async function processJob(job: Job, now: number) {
  const { id, owner } = job
  if (now < job.checkAt) return
  const market = await read(manifest.contractId, 'market', sc.id(id))
  if (!market.result && now < Number(market.deadline)) {
    job.checkAt = Math.max(now + 30, Number(market.closes))
    return
  }
  const pledge = await read(manifest.contractId, 'action', sc.id(id), sc.address(owner))
  if (!pledge || pledge.executed) {
    pending.delete(key(id, owner))
    return
  }
  await ensureAccount(sponsor)
  const feePayer = await server.getAccount(sponsor.publicKey())
  const tx = await server.prepareTransaction(
    build(feePayer, contract.call('execute', sc.id(id), sc.address(owner))),
  )
  tx.sign(sponsor)
  const receipt = await submit(tx)
  pending.delete(key(id, owner))
  paid++
  console.log('Pledge released', id, receipt.hash)
}
export function escrowStatus() {
  return {
    version: target.version,
    pending: pending.size,
    released: paid,
    oldestScanned,
    skippedLedgers,
    lastScan,
    scannedThrough: lastScan ? nextLedger - 1 : null,
    remainingLedgers: Math.max(0, latestSeen - nextLedger + 1),
  }
}
export async function escrowCycle() {
  if ((await server.getNetwork()).passphrase !== network) throw Error('Unexpected network')
  let retry = false
  try {
    await scan()
  } catch {
    retry = true
  }
  // Preserve discovered pledges even when the history endpoint is temporarily unavailable.
  const now = Math.floor(Date.now() / 1000)
  let handled = 0
  for (const job of pending.values()) {
    if (job.checkAt > now) continue
    try {
      await processJob(job, now)
    } catch {
      job.checkAt = now + 90
      retry = true
    }
    if (++handled === 12) break
  }
  if (retry) throw Error('Retrying event history or pending pledges')
}

async function cli() {
  const watch = process.argv.includes('--watch')
  do {
    try {
      await escrowCycle()
      if (!watch) console.log(escrowStatus())
    } catch (e) {
      console.error(e instanceof Error ? e.message : 'Escrow scan failed')
      if (!watch) process.exitCode = 1
    }
    if (watch) await wait(30000)
  } while (watch)
}
if (/(^|[/\\])escrow\.(ts|js)$/.test(process.argv[1] ?? '')) void cli()
