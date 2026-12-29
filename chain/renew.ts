// Extend the life of the v2 deployment and archived pilot positions without changing their values.
import assert from 'node:assert/strict'
import {
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk'
import { network, sc, server, submit, wait } from '../src/ledger.ts'
import manifest from './deployment.json'
import snapshot from './snapshot.json'
import { ensureAccount } from '../rounds/keeper.ts'

assert.equal((await server.getNetwork()).passphrase, network)
assert.equal(manifest.contractId, snapshot.contract)
const contract = new Contract(manifest.contractId)
const bump = 1_036_800 // Roughly 60 days at five seconds per ledger.
const minimum = bump - 17_280
const keys = new Map<string, xdr.LedgerKey>()
function add(k: xdr.LedgerKey) {
  keys.set(k.toXDR('base64'), k)
}
function data(tag: string, id: number, owner?: string) {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: contract.address().toScAddress(),
      key: xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol(tag),
        sc.id(id),
        ...(owner ? [sc.address(owner)] : []),
      ]),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  )
}
add(contract.getFootprint())
add(
  xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: Buffer.from(manifest.wasmHash, 'hex') }),
  ),
)
for (const m of snapshot.markets) {
  if (m.version !== 2 || m.oracle) continue
  add(data('Market', m.id))
  add(data('Vault', m.id))
  for (const a of snapshot.activity) {
    if (a.version !== 2 || a.id !== m.id || !a.address?.startsWith('G')) continue
    if (['buy', 'reuse', 'switch', 'seed', 'fund'].includes(a.action))
      add(data('Account', m.id, a.address))
    if (a.action === 'pledge') add(data('Action', m.id, a.address))
  }
}
const feePayer = Keypair.random()
let funded = false
const list = [...keys.values()]
for (let i = 0; i < list.length; i += 24) {
  const batch = list.slice(i, i + 24)
  const prior = await server.getLedgerEntries(...batch)
  if (i === 0)
    for (const k of list.slice(0, 2))
      assert.ok(prior.entries.some((e) => e.key.toXDR('base64') === k.toXDR('base64')))
  const entries = prior.entries.filter(
    (e) => (e.liveUntilLedgerSeq ?? 0) < prior.latestLedger + minimum,
  )
  console.log('Ledger', prior.latestLedger, 'found', prior.entries.length, 'due', entries.length)
  if (!entries.length || !process.argv.includes('--extend')) continue
  if (!funded) {
    await ensureAccount(feePayer)
    funded = true
  }
  const payer = await server.getAccount(feePayer.publicKey())
  const tx = new TransactionBuilder(payer, { fee: '5000', networkPassphrase: network })
    .addOperation(Operation.extendFootprintTtl({ extendTo: bump }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(entries.map((e) => e.key)).build())
    .setTimeout(120)
    .build()
  const prepared = await server.prepareTransaction(tx)
  assert.ok(BigInt(prepared.fee) < 100n * 10000000n)
  prepared.sign(feePayer)
  const receipt = await submit(prepared)
  console.log('Extended', receipt.hash, 'ledger', receipt.ledger)
  await wait(1000)
  const after = await server.getLedgerEntries(...entries.map((e) => e.key))
  for (const e of entries) {
    const match = after.entries.find((x) => x.key.toXDR('base64') === e.key.toXDR('base64'))
    assert.ok(match && (match.liveUntilLedgerSeq ?? 0) >= prior.latestLedger + minimum)
    assert.equal(match.val.toXDR('base64'), e.val.toXDR('base64'))
  }
  console.log(
    'Checked each value and expiry through at least ledger',
    Math.min(...after.entries.map((e) => e.liveUntilLedgerSeq ?? 0)),
  )
}
