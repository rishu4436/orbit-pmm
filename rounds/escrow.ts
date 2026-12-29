// A fee-paying Testnet relayer. It cannot choose an amount, outcome or recipient.
// Only signed pledges emitted by the deployed contract are considered.
import { Contract, Keypair, scValToNative, xdr } from '@stellar/stellar-sdk'
import { build, network, read, sc, server, submit, wait } from '../src/ledger.ts'
import manifest from '../chain/deployment.json'

type Job = { id: number; owner: string; checkAt: number }
const pending = new Map<string, Job>()
const contract = new Contract(manifest.contractId)
const sponsor = Keypair.random()
let funded = false
let nextLedger = manifest.deployedLedger
const key = (id: number, owner: string) => id + '-' + owner
async function scan() {
  const ledgers = await server.getHealth()
  const latest = ledgers.latestLedger
  if (nextLedger > latest) return
  const startLedger = Math.max(nextLedger, ledgers.oldestLedger)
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
      ...(cursor ? { cursor } : { startLedger }),
    })
    for (const e of batch.events) {
      if (e.inSuccessfulContractCall === false) continue
      const v = scValToNative(e.value)
      if (!topics.includes(v.action)) continue
      const [, id, owner] = e.topic.map((k) => scValToNative(k))
      if (v.action === 'pledge') pending.set(key(id, owner), { id, owner, checkAt: 0 })
      else pending.delete(key(id, owner))
    }
    cursor = batch.events.length === 500 ? batch.cursor : undefined
  } while (cursor)
  nextLedger = latest + 1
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
  if (!funded) {
    const res = await fetch('https://friendbot.stellar.org/?addr=' + sponsor.publicKey(), {
      signal: AbortSignal.timeout(45000),
    })
    if (!res.ok) throw Error('Testnet funding temporarily unavailable')
    funded = true
  }
  const feePayer = await server.getAccount(sponsor.publicKey())
  const tx = await server.prepareTransaction(
    build(feePayer, contract.call('execute', sc.id(id), sc.address(owner))),
  )
  tx.sign(sponsor)
  const receipt = await submit(tx)
  pending.delete(key(id, owner))
  console.log('Pledge released', id, receipt.hash)
}
if ((await server.getNetwork()).passphrase !== network) throw Error('Unexpected network')
do {
  try {
    await scan()
    const now = Math.floor(Date.now() / 1000)
    for (const job of pending.values()) {
      try {
        await processJob(job, now)
      } catch (e) {
        job.checkAt = now + 120
        console.error('Retrying pledge', job.id, String(e).slice(0, 100))
      }
    }
    if (!process.argv.includes('--watch'))
      console.log('Scanned through', nextLedger - 1, 'pending', pending.size)
  } catch (e) {
    console.error(String(e).slice(0, 220))
    if (!process.argv.includes('--watch')) process.exitCode = 1
  }
  if (!process.argv.includes('--watch')) break
  await wait(30000)
} while (true)
