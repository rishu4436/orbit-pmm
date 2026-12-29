import browser from '../tests/browser-receipts.json'
import creator from '../tests/creator-receipts.json'
import demo from './walkthrough.json'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { server, read, sc, retry, stroops } from '../src/ledger.ts'
import manifest from './deployment.json'
import pilot from './pilot-receipts.json'
import qa from './qa-receipts.json'

for (const path of [
  '../release/orbit_pmm.wasm',
  '../contract/target/wasm32v1-none/release/orbit_pmm.wasm',
]) {
  const file = new URL(path, import.meta.url)
  if (!existsSync(file)) continue
  assert.equal(
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
    manifest.wasmHash,
    path,
  )
}
// Read-only. Receipt lookup is only possible during Testnet RPC retention.
for (const id of [manifest.contractId, qa.receipts.deploy.value]) {
  const bytes = await server.getContractWasmByContractId(id)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.wasmHash)
  console.log('Module verified:', id)
}
const groups = [pilot, qa.receipts]
for (const group of groups) {
  const entries = Object.entries(group).filter(([, x]) => 'hash' in x)
  for (let i = 0; i < entries.length; i += 4) {
    await Promise.all(
      entries.slice(i, i + 4).map(async ([label, r]) => {
        if (!('hash' in r)) return
        const result = await retry(() => server.getTransaction(r.hash))
        assert.equal(result.status, 'SUCCESS', label + ' ' + r.hash)
        if (result.status === 'SUCCESS') assert.equal(result.ledger, r.ledger)
      }),
    )
  }
  console.log('Confirmed receipts:', entries.length)
}
const instance = qa.receipts.deploy.value
const r = qa.receipts
assert.equal(BigInt(r.take.value), stroops(5))
assert.equal(BigInt(r.execute.value), stroops(10))
assert.equal(BigInt(r.refund.value), stroops(212))
assert.ok(BigInt(r.reuse.value) > stroops(12) && BigInt(r.switch.value) > stroops(5))
const a = await read(instance, 'market', sc.id(1)),
  b = await read(instance, 'market', sc.id(2))
assert.equal(a.result, 1)
assert.equal(b.result, 0)
assert.ok(a.reserve - a.paid <= 2n && a.reserve >= a.paid)
assert.equal(b.reserve, b.paid)
console.log('Settled pool and timeout reconciled.')

const extra = [
  ...browser.map((r) => r.url),
  ...demo.transactions,
  ...creator.verified.map((r) => r.hash),
]
for (const url of extra) {
  const hash = url.split('/').at(-1)!
  const tx = await retry(() => server.getTransaction(hash))
  assert.equal(tx.status, 'SUCCESS', hash)
}
console.log('Browser and walkthrough receipts:', extra.length)

const [manual, owner] = await Promise.all([
  read(creator.contract, 'market', sc.id(creator.market)),
  read(creator.contract, 'position', sc.id(creator.market), sc.address(creator.resolver)),
])
assert.equal(manual.question, creator.question)
assert.equal(manual.resolver, creator.resolver)
assert.equal(manual.result, creator.settled)
assert.equal(owner.claimed, creator.claimed)
assert.equal(owner.seeded, BigInt(creator.seeded))
assert.equal(owner.deposited, BigInt(creator.deposited))
assert.equal(owner.paid, BigInt(creator.paid))
assert.equal(manual.paid, manual.reserve)
console.log('Creator payout reconciled.')
