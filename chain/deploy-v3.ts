// Testnet only. With no --deploy flag this checks an existing public deployment.
import { Address, Asset, Keypair, Networks, Operation, scValToNative } from '@stellar/stellar-sdk'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build, network, read, retry, sc, server, submit } from '../src/ledger.ts'
import previous from './deployment.json'

assert.equal(network, Networks.TESTNET)
const token = Asset.native().contractId(Networks.TESTNET)
const cfg = process.argv.slice(2)
const v4 = cfg[0] === '--v4'
if (v4) cfg.shift()
const version = v4 ? 'v4' : 'v3'
if (
  !['--deploy', '--verify'].includes(cfg[0] ?? '--verify') ||
  cfg.length > 2 ||
  cfg[1]?.startsWith('-')
) {
  throw Error('Use --verify or --deploy, optionally followed by an output directory.')
}
const dir = cfg[1] ?? (v4 && cfg[0] === '--deploy' ? 'release/v4' : 'chain')
const manifest = join(dir, version + '.json')
const proof = join(dir, version + '-receipts.json')
const binary = v4
  ? 'contract/target/wasm32v1-none/release/orbit_pmm_v4.wasm'
  : 'contract/target/v3/wasm32v1-none/release/orbit_pmm.wasm'
const digest = (wasm: Buffer) => createHash('sha256').update(wasm).digest('hex')
function save(path: string, data: unknown) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
}

async function deploy() {
  if (existsSync(manifest) || existsSync(proof)) {
    throw Error('Choose a new output directory to preserve the existing receipts.')
  }
  // No Testnet activity until this exact release build passes the economic gate.
  if (v4) execFileSync('npm', ['run', 'check:v4'], { stdio: 'inherit' })
  mkdirSync(dir, { recursive: true })
  const wasm = readFileSync(binary)
  const wasmHash = digest(wasm)
  const signer = Keypair.random()
  const reader = signer.publicKey()
  const funding = await fetch('https://friendbot.stellar.org/?addr=' + reader, {
    signal: AbortSignal.timeout(45000),
  })
  if (!funding.ok) throw Error('Friendbot response ' + funding.status)
  async function send(op: Parameters<typeof build>[1]) {
    const tx = build(await server.getAccount(reader), op)
    const prepared = await retry(() => server.prepareTransaction(tx))
    prepared.sign(signer)
    const receipt = await submit(prepared)
    console.log('Confirmed', receipt.hash, 'on ledger', receipt.ledger)
    return receipt
  }
  const upload = await send(Operation.uploadContractWasm({ wasm }))
  assert.equal(Buffer.from(upload.value).toString('hex'), wasmHash)
  const deployment = await send(
    Operation.createCustomContract({
      address: new Address(reader),
      wasmHash: Buffer.from(wasmHash, 'hex'),
      constructorArgs: [sc.address(token), sc.address(previous.oracle)],
    }),
  )
  const contractId = deployment.value
  assert.match(contractId, /^C[A-Z2-7]{55}$/)
  save(proof, {
    network: 'Stellar Testnet',
    account: reader,
    token,
    oracle: previous.oracle,
    wasmHash,
    receipts: { wasm: { ...upload, value: wasmHash }, deploy: deployment },
  })
  save(manifest, {
    contractId,
    reader,
    oracle: previous.oracle,
    deployedLedger: deployment.ledger,
    wasmHash,
  })
}

if (cfg[0] === '--deploy') await deploy()
const config = JSON.parse(readFileSync(manifest, 'utf8'))
const record = JSON.parse(readFileSync(proof, 'utf8'))
assert.equal(record.token, token)
assert.equal(config.oracle, previous.oracle)
assert.equal(record.oracle, config.oracle)
assert.equal(config.reader, record.account)
assert.equal(record.receipts.deploy.value, config.contractId)
assert.equal(record.receipts.deploy.ledger, config.deployedLedger)
assert.equal(record.receipts.wasm.value, config.wasmHash)
assert.equal(record.wasmHash, config.wasmHash)
const moduleBytes = await retry(() => server.getContractWasmByContractId(config.contractId))
assert.equal(digest(moduleBytes), config.wasmHash)
if (existsSync(binary)) assert.ok(readFileSync(binary).equals(moduleBytes))
for (const receipt of [record.receipts.wasm, record.receipts.deploy]) {
  const tx = await retry(() => server.getTransaction(receipt.hash))
  if (tx.status === 'NOT_FOUND' && tx.oldestLedger > receipt.ledger) {
    console.log('Outside RPC transaction history', receipt.hash)
    continue
  }
  assert.equal(tx.status, 'SUCCESS')
  assert.equal(tx.ledger, receipt.ledger)
  assert.ok(tx.returnValue)
  const result = scValToNative(tx.returnValue)
  const op = tx.envelopeXdr.v1().tx().operations()[0].body().invokeHostFunctionOp().hostFunction()
  if (receipt === record.receipts.wasm) {
    assert.equal(op.switch().name, 'hostFunctionTypeUploadContractWasm')
    assert.equal(Buffer.from(result).toString('hex'), config.wasmHash)
  } else {
    assert.equal(op.switch().name, 'hostFunctionTypeCreateContractV2')
    assert.equal(result, config.contractId)
    const args = op
      .createContractV2()
      .constructorArgs()
      .map((arg) => scValToNative(arg))
    assert.deepEqual(args, [token, config.oracle])
  }
}
const markets = await read(config.contractId, 'count')
const orders = await read(config.contractId, 'order_count', sc.id(1))
console.log('Verified Stellar Testnet', version, config.contractId, {
  markets,
  ordersInFirstMarket: orders,
})
