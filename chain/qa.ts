// Isolated Testnet lifecycle using the deployed module and independent QA assets.
import { Address, Asset, Contract, Keypair, Networks, Operation } from '@stellar/stellar-sdk'
import { strict as assert } from 'node:assert'
import { writeFileSync } from 'node:fs'
import { retry, server, sc, read, build, submit, wait, stroops } from '../src/ledger.ts'
import pilot from './deployment.json'
const key = Keypair.random(),
  user = key.publicKey()
const auth = sc.address(user)
const r = await fetch('https://friendbot.stellar.org/?addr=' + user, {
  signal: AbortSignal.timeout(45000),
})
if (!r.ok) throw Error('Friendbot busy: ' + r.status)
const receipts: Record<string, any> = {}
const save = () =>
  writeFileSync(
    'chain/qa-receipts.json',
    JSON.stringify(
      { wasmHash: pilot.wasmHash, account: user, receipts },
      (_, v) => (typeof v === 'bigint' ? v.toString() : v),
      2,
    ) + '\n',
  )
async function send(label: string, op: Parameters<typeof build>[1]) {
  console.log('Submitting', label)
  const tx = build(await server.getAccount(user), op)
  const prepared = await retry(() => server.prepareTransaction(tx))
  prepared.sign(key)
  const receipt = await submit(prepared)
  receipts[label] = receipt
  console.log(label, receipt.hash, receipt.value)
  return receipt.value
}
const id = await send(
  'deploy',
  Operation.createCustomContract({
    address: new Address(user),
    wasmHash: Buffer.from(pilot.wasmHash, 'hex'),
    constructorArgs: [
      sc.address(Asset.native().contractId(Networks.TESTNET)),
      sc.address(pilot.oracle),
    ],
  }),
)
const qa = new Contract(id)
const y = sc.side(true),
  n = sc.side(false),
  money = sc.money,
  a = sc.id(1),
  b = sc.id(2)
const now = () => Math.floor(Date.now() / 1000)
const until = async (t: number) => {
  while (now() < t + 4) await wait(1000)
}
const opens = now() + 72,
  closes = opens + 105
for (let i = 1; i <= 2; i++) {
  await send(
    'create' + i,
    qa.call(
      'create',
      auth,
      sc.text('Testnet validation ' + i),
      sc.time(opens),
      sc.time(closes),
      sc.time(closes + 45),
    ),
  )
  await send('seed' + i, qa.call('seed', sc.id(i), auth, money(200)))
}
await send('vault', qa.call('fund_vault', a, auth, money(100)))
await send('pledge', qa.call('pledge', a, auth, y, sc.address(pilot.reader), money(10)))
await until(opens)
for (const [side, label] of [
  [y, 'yes'],
  [n, 'no'],
] as const) {
  await send(label, qa.call('buy', a, auth, side, money(40), money(41)))
}
const preview = await read(id, 'preview', a, auth, money(5))
assert.equal(preview.eligible, true)
assert.equal(preview.cost, 0n)
assert.equal(await send('take', qa.call('take_back', a, auth, money(5), money(0))), stroops(5))
assert.ok(
  (await send('reuse', qa.call('reuse', a, auth, money(15), money(0), b, y, money(12), money(12)))) >
    stroops(12),
)
assert.ok(
  (await send('switch', qa.call('switch_side', a, auth, money(5), money(0), n, money(5)))) > stroops(5),
)
const bid = await read(id, 'cash_quote', a, auth)
assert.ok(bid > 0n)
assert.equal(await send('cashout', qa.call('cashout', a, auth, money(Number(bid) / 1e7))), bid)
await until(closes)
await send('resolve', qa.call('resolve', a, y))
assert.equal(await send('execute', qa.call('execute', a, auth)), stroops(10))
const redeemed = await send('collect', qa.call('collect', a, auth))
const paid = await send('claim', qa.call('claim', a, auth))
assert.ok(redeemed > 0n && paid > 0n)
const m = await read(id, 'market', a)
assert.ok(m.reserve - m.paid <= 2n)
await until(closes + 45)
assert.equal(await send('refund', qa.call('claim', b, auth)), stroops(212))
save()
console.log('All advanced flows confirmed on independent Testnet instance', id)
