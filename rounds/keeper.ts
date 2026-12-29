import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { Contract, Keypair, scValToNative, xdr } from '@stellar/stellar-sdk'
import { build, network, read as readLedger, sc, server, submit } from '../src/ledger.ts'
import {
  eligible,
  FEED,
  PERIOD,
  observationAction,
  schedule,
  TICKERS,
  type Observation,
  type Ticker,
} from './schedule.ts'

const feed = new Contract(FEED)
const key = Keypair.random() // This process owns one ephemeral Testnet-only LP wallet.
const source = key.publicKey()
const address = sc.address(source)
const symbol = (s: string) => xdr.ScVal.scvSymbol(s)
const u32 = sc.id
const u64 = sc.time
const seed = sc.money(100)

async function read<T>(contract: Contract, method: string, ...args: xdr.ScVal[]): Promise<T> {
  return readLedger(contract.contractId(), method, ...args)
}

async function invoke(contract: Contract, name: string, ...args: xdr.ScVal[]) {
  const account = await server.getAccount(source)
  const tx = await server.prepareTransaction(build(account, contract.call(name, ...args)))
  tx.sign(key)
  const receipt = await submit(tx)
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
    const price = await read<Observation | null | undefined>(
      feed,
      'price',
      priceArg(asset),
      u64(timestamp),
    )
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
const tracked = new Map<number, number>()
const done = new Map<Ticker, number>()

async function roundId(contract: Contract, asset: Ticker, opens: number) {
  return read<number>(contract, 'round_id', symbol(asset), u64(opens))
}

async function lookup(contract: Contract, asset: Ticker, opens: number, id: number) {
  const market = await read<Round>(contract, 'market', u32(id))
  if (
    market.opens !== BigInt(opens) ||
    market.asset !== asset ||
    market.closes !== BigInt(opens + PERIOD)
  )
    throw Error('Round details mismatch')
  return market
}

async function provision(contract: Contract, asset: Ticker, opens: number) {
  if (provisioned.get(asset) === opens) return
  let id = await roundId(contract, asset, opens)
  if (!id) id = Number(await invoke(contract, 'create_round', symbol(asset), u64(opens)))
  const market = await lookup(contract, asset, opens, id)
  if (market.seeded < 2n) await invoke(contract, 'seed', u32(id), address, seed)
  tracked.set(id, Number(market.closes))
  provisioned.set(asset, opens)
}

// Price arguments never come from the keeper. This read avoids wasting fees when
// data is late. The contract independently fetches and enforces the same observation.
async function observe(contract: Contract, asset: Ticker, boundary: number) {
  if (done.get(asset) === boundary) return
  const price = await read<Observation | null | undefined>(
    feed,
    'price',
    priceArg(asset),
    u64(boundary),
  )
  if (!eligible(price, boundary, await ledgerTime())) return
  for (const opens of [boundary - PERIOD, boundary]) {
    const id = await roundId(contract, asset, opens)
    if (!id) continue
    const m = await lookup(contract, asset, opens, id)
    const action = observationAction(m, boundary)
    if (action) await invoke(contract, action, u32(id))
  }
  done.set(asset, boundary)
}

async function collect(contract: Contract, now: number) {
  for (const [id, closes] of tracked) {
    if (closes > now) continue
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

async function run(watch: boolean) {
  const deployment = JSON.parse(
    await readFile(new URL('../chain/deployment.json', import.meta.url), 'utf8'),
  )
  if (!deployment.contractId || deployment.oracle !== FEED)
    throw Error('Missing v2 deployment or wrong feed')
  const contract = new Contract(deployment.contractId)
  console.log('Stellar Testnet', contract.contractId(), 'LP', source)
  const response = await fetch('https://friendbot.stellar.org/?addr=' + source, {
    signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) throw Error('Friendbot funding failed: ' + response.status)
  do {
    const ok = await perform('cycle', async () => {
      const slot = schedule(await ledgerTime())
      let success = true
      for (const asset of TICKERS) {
        if (slot.inWindow) {
          const current = await perform('observe ' + asset, () =>
            observe(contract, asset, slot.boundary),
          )
          success &&= current
        }
      }
      for (const asset of TICKERS) {
        const funded = await perform('provision ' + asset, () => provision(contract, asset, slot.next))
        success &&= funded
      }
      await collect(contract, await ledgerTime())
      if (!success) throw Error('Incomplete round cycle')
    })
    if (!watch) {
      if (!ok) process.exitCode = 1
      return
    }
    const now = Math.floor(Date.now() / 1000)
    const wait = schedule(now).sleep
    await delay(1000 * (ok ? wait : Math.min(20, wait)))
  } while (watch)
}

await verifyNetwork()
if (process.argv.includes('--check')) await Promise.all(TICKERS.map(check))
else if (process.argv.includes('--once') || process.argv.includes('--watch'))
  await run(process.argv.includes('--watch'))
else throw Error('Choose --check, --once, or --watch')
