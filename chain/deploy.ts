// Run via node --use-env-proxy --import tsx chain/deploy.ts <test-wallet-directory> [wasm-path]
// Local key files are generated for these Testnet fixtures only. Keep the directory outside the web root.
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  nativeToScVal,
} from '@stellar/stellar-sdk'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { retry, server, sc, read, build, submit, wait } from '../src/ledger.ts'

if (!process.argv[2])
  throw Error('Supply a dedicated Testnet wallet directory outside the project root.')
const dir = resolve(process.argv[2])
const fresh = process.env.NEW_PILOT === '1'
if (fresh && existsSync(dir + '/testwallet0.secret'))
  throw Error('New pilot requires a new Testnet wallet directory.')
if (dir.startsWith(process.cwd())) throw Error('Choose a private directory outside the web root.')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const token = Asset.native().contractId(Networks.TESTNET)
const file = 'chain/deployment.json'
const config = JSON.parse(readFileSync(file, 'utf8'))
if (fresh) Object.assign(config, { contractId: '', reader: '', wasmHash: '', deployedLedger: 0 })
if (config.contractId && !existsSync(dir + '/testwallet0.secret'))
  throw Error('This pilot was already deployed. Use NEW_PILOT=1 to provision a new fixture.')
const now = () => Math.floor(Date.now() / 1000)
const dump = (name: string, value: unknown) => {
  writeFileSync(
    name + '.tmp',
    JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n',
  )
  renameSync(name + '.tmp', name)
}
const receiptPath = 'chain/pilot-receipts.json'
const receipts: Record<string, any> =
  !fresh && existsSync(receiptPath) ? JSON.parse(readFileSync(receiptPath, 'utf8')) : {}
const wallet = async (i: number) => {
  const path = dir + '/testwallet' + i + '.secret'
  if (!existsSync(path)) writeFileSync(path, Keypair.random().secret(), { mode: 0o600, flag: 'wx' })
  const key = Keypair.fromSecret(readFileSync(path, 'utf8').trim())
  try {
    await server.getAccount(key.publicKey())
  } catch {
    const r = await fetch('https://friendbot.stellar.org/?addr=' + key.publicKey(), {
      signal: AbortSignal.timeout(45000),
    })
    if (!r.ok) throw Error('Friendbot busy: ' + r.status)
    await server.getAccount(key.publicKey())
  }
  return key
}
const main = await wallet(0)
const user = main.publicKey()
if (config.reader && config.reader !== user)
  throw Error('The supplied Testnet account does not own this pilot.')
const auth = sc.address(user)

async function transact(signer: Keypair, label: string, op: Parameters<typeof build>[1]) {
  if (receipts[label]) return receipts[label].value
  const tx = build(await server.getAccount(signer.publicKey()), op)
  const built = await retry(() => server.prepareTransaction(tx))
  built.sign(signer)
  const receipt = await submit(built)
  receipts[label] = { ...receipt, address: signer.publicKey() }
  dump(receiptPath, receipts)
  console.log(label, receipt.hash, receipt.value)
  return receipt.value
}
async function deploy() {
  const wasm = readFileSync(process.argv[3] || 'contract/target/wasm32v1-none/release/orbit_pmm.wasm')
  const wasmHash = createHash('sha256').update(wasm).digest()
  if (config.contractId && config.wasmHash !== wasmHash.toString('hex'))
    throw Error('Deployment already recorded with different code.')
  if (!config.contractId) {
    await transact(main, 'wasm', Operation.uploadContractWasm({ wasm }))
    const id = await transact(
      main,
      'deploy',
      Operation.createCustomContract({
        address: new Address(user),
        wasmHash,
        constructorArgs: [sc.address(token), sc.address(config.oracle)],
      }),
    )
    Object.assign(config, {
      reader: user,
      contractId: id,
      wasmHash: wasmHash.toString('hex'),
      deployedLedger: receipts.deploy.ledger,
    })
  }
  const fetched = await server.getContractWasmByContractId(config.contractId)
  if (!wasm.equals(fetched)) throw Error('Deployment verification failed')
  console.log('Verified Stellar Testnet module', config.contractId)
  dump(file, config)
}

const templates: [string, number, number, number][] = [
  ['BTC', 50000, 4, 410],
  ['XLM', 0.12, 7, 320],
  ['ETH', 1600, 3, 265],
  ['SOL', 60, 5, 230],
  ['BTC', 55000, 14, 185],
]
async function seed() {
  const maker = new Contract(config.contractId)
  const duo = await Promise.all([wallet(1), wallet(2)])
  let start = receipts.start?.time
  if (!start) {
    start = now() + 140
    receipts.start = { time: start }
    dump(receiptPath, receipts)
  }
  const today = new Date(start * 1000)
  today.setUTCHours(0, 0, 0, 0)
  for (const [symbol, strike, days, amount] of templates) {
    const label = symbol + '-' + days
    const end = Math.floor(today.valueOf() / 1000) + days * 86400
    const date = new Date(end * 1000).toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    })
    const name = (
      { BTC: 'Bitcoin', ETH: 'Ethereum', XLM: 'XLM', SOL: 'Solana' } as Record<string, string>
    )[symbol]
    const question =
      'Will ' + name + ' be above $' + strike.toLocaleString('en-US') + ' on ' + date + '?'
    const id = await transact(
      main,
      'create-' + label,
      maker.call(
        'create',
        auth,
        sc.text(question),
        sc.time(start),
        sc.time(end),
        sc.time(end + 3 * 86400),
      ),
    )
    await transact(main, 'seed-' + label, maker.call('seed', sc.id(id), auth, sc.money(amount)))
  }
  for (const [symbol, , days] of templates) {
    const label = symbol + '-' + days
    const id = receipts['create-' + label].value
    await transact(main, 'vault-' + label, maker.call('fund_vault', sc.id(id), auth, sc.money(100)))
  }
  while (now() < start + 5) await wait(1000)
  const orders = [
    [32, -18, 42, 28, -44, 35, -11, 24, 17, -6, 15, 22],
    [-27, 14, -5, -10, 12, 36, -28, -10, 8, -7, -9, 23],
    [31, -7, -13, 14, -29, 7, 15, -26, 21, 9, -16, -19],
    [-20, -10, 13, -10, 9, 17, -10, -16, 14, 9, 22, 18],
    [12, -22, 15, -6, 19, -27, -22, 11, -7, -16, 4, -9],
  ]
  const wallets = [main, ...duo]
  for (let step = 0; step < orders[0].length; step++) {
    for (let off = 0; off < templates.length; off += 3) {
      await Promise.all(
        templates.slice(off, off + 3).map(async ([symbol, , days], j) => {
          const index = off + j
          const trader = wallets[(j + step + 1) % wallets.length]
          const value = orders[index][step]
          const label = symbol + '-' + days
          const id = receipts['create-' + label].value
          const name = 'trade-' + label + '-' + step
          if (receipts[name]) return
          await wait(180 * j)
          const quote = await read(
            config.contractId,
            'quote',
            sc.id(id),
            sc.side(value > 0),
            sc.money(Math.abs(value)),
          )
          const minimum = nativeToScVal((quote * 97n) / 100n, { type: 'i128' })
          await transact(
            trader,
            name,
            maker.call(
              'buy',
              sc.id(id),
              sc.address(trader.publicKey()),
              sc.side(value > 0),
              sc.money(Math.abs(value)),
              minimum,
            ),
          )
        }),
      )
    }
  }
}
await deploy()
if (!process.env.SKIP_SEED) await seed()
