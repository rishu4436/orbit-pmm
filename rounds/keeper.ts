import { target } from './target.ts'
import { setTimeout as delay } from 'node:timers/promises'
import { Contract, Keypair, scValToNative, xdr } from '@stellar/stellar-sdk'
import { build, network, read as readLedger, sc, server, submit } from '../src/ledger.ts'
import {
  eligible,
  FEED,
  observationAction,
  schedule,
  TICKERS,
  type Observation,
  type Ticker,
} from './schedule.ts'

const { period, manifest: deployment } = target
const feed = new Contract(FEED)
let key = Keypair.random()
let preparedUntil = 0
const contract = new Contract(deployment.contractId)
const created = new Map<Ticker, number>()
const funded = new Map<Ticker, number>()
const active = new Map<Ticker, { id: number; opens: number }>()
let lastOperation: { method: string; ledger: number; hash: string } | undefined
let lastLedgerTime = 0

// An interrupted Friendbot response can still have funded the wallet.
// Recheck it on-chain before requesting funding again.
export async function ensureAccount(wallet: Keypair) {
  const account = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: wallet.xdrPublicKey() }))
  const { entries } = await server.getLedgerEntries(account)
  if (entries.length) return BigInt(entries[0].val.account().balance().toString())
  const response = await fetch('https://friendbot.stellar.org/?addr=' + wallet.publicKey(), {
    signal: AbortSignal.timeout(45000),
  })
  if (!response.ok) throw Error('Friendbot funding failed: ' + response.status)
  await server.getAccount(wallet.publicKey())
  return 10_000n * 10_000_000n
}

async function prepare() {
  if (Date.now() < preparedUntil) return
  if (deployment.oracle !== FEED) throw Error('Wrong feed')
  await verifyNetwork()
  if ((await ensureAccount(key)) < 300n * 10_000_000n) {
    // Stay able to pay fees and seed another pair of pools after LP losses.
    const replacement = Keypair.random()
    await ensureAccount(replacement)
    key = replacement
  }
  preparedUntil = Date.now() + 300_000
}
const symbol = (s: string) => xdr.ScVal.scvSymbol(s)
const u32 = sc.id
const u64 = sc.time
const seed = sc.money(100)

async function read<T>(contract: Contract, method: string, ...args: xdr.ScVal[]): Promise<T> {
  return readLedger(contract.contractId(), method, ...args)
}

// A lost RPC response is not confirmation of failure. Hold a single outstanding
// creation or seed per asset until the ledger confirms it or its time bound passes.
const uncertain = new Map<string, { hash: string; until: number }>()
async function recover(key: string) {
  const record = uncertain.get(key)
  if (!record) return
  const receipt = await server.getTransaction(record.hash)
  if (receipt.status === 'NOT_FOUND' && Number(receipt.latestLedgerCloseTime) <= record.until)
    throw Error('Awaiting previous transaction')
  uncertain.delete(key)
  if (receipt.status === 'SUCCESS' && receipt.returnValue) return scValToNative(receipt.returnValue)
}
async function invoke(contract: Contract, name: string, ...args: xdr.ScVal[]) {
  const account = await server.getAccount(key.publicKey())
  const tx = await server.prepareTransaction(build(account, contract.call(name, ...args)))
  tx.sign(key)
  const label =
    name === target.create
      ? 'create:' + scValToNative(args[0])
      : name === 'seed'
        ? 'seed:' + scValToNative(args[0])
        : null
  if (label) uncertain.set(label, { hash: tx.hash().toString('hex'), until: Number(tx.timeBounds!.maxTime) })
  const receipt = await submit(tx)
  if (label) uncertain.delete(label)
  lastOperation = { method: name, ledger: receipt.ledger, hash: receipt.hash }
  console.log(
    JSON.stringify(
      {
        ...receipt,
        method: name,
        args: args.map((v) => scValToNative(v)),
      },
      (_, v) => (typeof v === 'bigint' ? v.toString() : v),
    ),
  )
  return receipt.value
}

async function ledgerTime() {
  const latest = (await server.getLatestLedger()) as { closeTime?: string }
  const time = Number(latest.closeTime)
  if (!Number.isSafeInteger(time) || Math.abs(time - Date.now() / 1000) > 60)
    throw Error('Current Testnet ledger time unavailable')
  lastLedgerTime = time
  return time
}

function priceArg(ticker: Ticker) {
  return xdr.ScVal.scvVec([symbol('Other'), symbol(ticker)])
}

async function verifyNetwork() {
  const [info, decimals, resolution] = await Promise.all([
    server.getNetwork(),
    read<number>(feed, 'decimals'),
    read<number>(feed, 'resolution'),
  ])
  if (info.passphrase !== network || decimals !== 14 || resolution !== 300)
    throw Error('Unexpected Stellar network or Reflector feed')
}

// Just after a 5-minute boundary the new observation may not have reached
// Stellar yet. Wait briefly for the next valid quote, never accept the old one.
async function check(asset: Ticker) {
  for (let i = 0; ; i++) {
    const observation = await read<Observation | null | undefined>(feed, 'lastprice', priceArg(asset))
    if (!observation || observation.price <= 0n) throw Error(`Missing ${asset} observation`)
    const timestamp = Number(observation.timestamp)
    const price = await read<Observation | null | undefined>(feed, 'price', priceArg(asset), u64(timestamp))
    if (price?.timestamp !== observation.timestamp || price.price !== observation.price)
      throw Error(`${asset} historical lookup mismatch`)
    const lag = (await ledgerTime()) - timestamp
    if (lag > 300 && i < 5) {
      await delay(10000)
      continue
    }
    if (lag < 0 || lag > 300) throw Error('Stale latest observation for ' + asset)
    console.log(
      asset,
      Number(price.price) / 1e14,
      'USD',
      new Date(timestamp * 1000).toISOString(),
      lag,
      'seconds old',
    )
    return
  }
}

type Round = {
  opens: bigint
  closes: bigint
  deadline: bigint
  asset: Ticker
  seeded: bigint
  open_price: bigint
  close_price: bigint
  result: number
}
type Position = { seeded: bigint; claimed: boolean }

const provisioned = new Map<Ticker, number>()
const tracked = new Map<number, { closes: number; owner: string }>()
const done = new Map<Ticker, number>()

async function roundId(contract: Contract, asset: Ticker, opens: number) {
  return read<number>(contract, target.lookup, ...target.args(asset, opens))
}

async function lookup(contract: Contract, asset: Ticker, opens: number, id: number) {
  const market = await read<Round>(contract, 'market', u32(id))
  if (market.opens !== BigInt(opens) || market.asset !== asset || market.closes !== BigInt(opens + period))
    throw Error('Round details mismatch')
  return market
}

async function provision(contract: Contract, asset: Ticker, opens: number) {
  if (provisioned.get(asset) === opens) return
  const recovered = await recover('create:' + asset)
  if (recovered) created.set(asset, Number(recovered))
  let id = await roundId(contract, asset, opens)
  if (!id) {
    id = Number(await invoke(contract, target.create, ...target.args(asset, opens)))
    created.set(asset, id)
  }
  await recover('seed:' + id)
  const market = await lookup(contract, asset, opens, id)
  if (market.seeded < 2n) {
    // Creation is unique per asset, duration and boundary. Only the writer with the
    // successful receipt may seed, even during overlapping deployments.
    if (created.get(asset) !== id) throw Error('Awaiting creator funding')
    const owner = key.publicKey()
    tracked.set(id, { owner, closes: Number(market.closes) })
    await invoke(contract, 'seed', u32(id), sc.address(owner), seed)
  }
  provisioned.set(asset, opens)
  funded.set(asset, id)
}

// Price arguments never come from the keeper. This read avoids wasting fees when
// data is late. The contract independently fetches and enforces the same observation.
async function observe(contract: Contract, asset: Ticker, boundary: number) {
  if (done.get(asset) === boundary) return
  const price = await read<Observation | null | undefined>(feed, 'price', priceArg(asset), u64(boundary))
  if (!eligible(price, boundary, await ledgerTime(), period)) return
  for (const opens of [boundary - period, boundary]) {
    const id = await roundId(contract, asset, opens)
    if (!id) continue
    const m = await lookup(contract, asset, opens, id)
    const action = observationAction(m, boundary)
    if (action) await invoke(contract, action, u32(id))
    if (m.seeded >= 2n && opens === boundary && (m.open_price || action === 'start_round'))
      active.set(asset, { id, opens })
  }
  done.set(asset, boundary)
}

async function collect(contract: Contract, now: number) {
  for (const [id, { closes, owner }] of tracked) {
    const address = sc.address(owner)
    if (closes > now) continue
    uncertain.delete('seed:' + id)
    const m = await read<Round>(contract, 'market', u32(id))
    if (!m.result && now < Number(m.deadline)) continue
    const p = await read<Position>(contract, 'position', u32(id), address)
    if (p.seeded > 0n && !p.claimed) await invoke(contract, 'claim', u32(id), address)
    tracked.delete(id)
  }
}

async function perform(label: string, work: () => Promise<void>) {
  try {
    await work()
    return true
  } catch (e) {
    const message = e instanceof Error ? e.message.split('\n')[0] : 'request failed'
    console.error(new Date().toISOString(), label, message)
    return false
  }
}

export function roundStatus() {
  return {
    version: target.version,
    seconds: period,
    lastLedgerTime,
    active: Object.fromEntries([...active].filter(([, v]) => v.opens + period > lastLedgerTime)),
    funded: Object.fromEntries(
      [...funded].map(([asset, id]) => [asset, { id, opens: provisioned.get(asset) }]),
    ),
    outstandingLPs: tracked.size,
    unconfirmed: uncertain.size,
    lastOperation,
  }
}

// Both the CLI and HTTP service await a full cycle before scheduling the next.
export async function keeperCycle() {
  await prepare()
  const slot = schedule(await ledgerTime(), period)
  let success = true
  if (slot.inWindow) {
    for (const asset of TICKERS) {
      const ok = await perform('observe ' + asset, () => observe(contract, asset, slot.boundary))
      success &&= ok
    }
  }
  for (const asset of TICKERS) {
    const ok = await perform('provision ' + asset, () => provision(contract, asset, slot.next))
    success &&= ok
  }
  await collect(contract, await ledgerTime())
  if (!success) throw Error('Incomplete round cycle')
}

async function cli() {
  if (process.argv.includes('--check')) {
    await verifyNetwork()
    await Promise.all(TICKERS.map(check))
    return
  }
  const watch = process.argv.includes('--watch')
  if (!watch && !process.argv.includes('--once')) throw Error('Choose --check, --once, or --watch')
  console.log('Stellar Testnet', contract.contractId(), period, 'seconds', 'LP', key.publicKey())
  do {
    const ok = await perform('cycle', keeperCycle)
    if (!watch) {
      if (!ok) process.exitCode = 1
      return
    }
    const wait = schedule(Math.floor(Date.now() / 1000), period).sleep
    await delay(1000 * (ok ? wait : Math.min(20, wait)))
  } while (watch)
}

if (/(^|[/\\])keeper\.(ts|js)$/.test(process.argv[1] ?? ''))
  void cli().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
