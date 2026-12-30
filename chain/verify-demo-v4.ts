// Read-only. Check the Testnet demo wallets and receipts without signing or funding anything.
import assert from 'node:assert/strict'
import { Address, Networks, scValToNative } from '@stellar/stellar-sdk'
import { network, read, retry, sc, server, xlm } from '../src/ledger.ts'
import deployment from './v4.json'
import record from './demo-v4.json'

assert.equal(network, Networks.TESTNET)
assert.equal((await server.getNetwork()).passphrase, network)
assert.equal(record.network, 'Stellar Testnet')
assert.equal(record.contractId, deployment.contractId)
assert.equal(record.markets.length, 3)
const cid = record.contractId
const { accounts, transactions: txs, observations } = record
for (const item of record.markets) {
  const id = sc.id(item.id)
  const [m, r] = await Promise.all([read(cid, 'market', id), read(cid, 'review', id)])
  assert.equal(m.question, item.question)
  assert.equal(m.resolver, accounts.resolver)
  assert.equal(r.arbiter, accounts.arbiter)
  assert.equal(r.source, item.source)
  assert.equal(r.rules, item.rules)
  assert.equal(Number(m.closes), item.closes)
  assert.equal(m.floor_bps, item.floorBps)
  assert(xlm(m.seeded) >= item.seedXLM && xlm(m.vault_total) >= item.vaultXLM)
}

const id = sc.id(txs.order.market)
const [market, review, owner, order] = await Promise.all([
  read(cid, 'market', id),
  read(cid, 'review', id),
  read(cid, 'position', id, sc.address(accounts.blue)),
  read(cid, 'order', id, sc.id(txs.order.value)),
])
assert.equal(market.result, 1)
assert.equal(review.challenger, accounts.green)
assert(review.ruling && review.choice === 1)
assert.equal(order.status, 1)
assert.equal(order.user, accounts.blue)
assert.equal(order.amount, 200000000n)
assert.equal(order.min_face, 300000000n)
assert.equal(owner.deposited, 150000000n)
assert(owner.claimed)
assert.equal(owner.paid.toString(), txs.claim.value)
assert.equal(txs.fill.address, accounts.underwriter)
assert.equal(observations['btc-blue'].yesXLM, xlm(BigInt(txs['btc-blue'].value)))
assert(observations['btc-orange'].yesXLM > observations['btc-blue'].yesXLM)
assert.equal(observations['btc-orange'].yesXLM, observations['btc-green'].yesXLM)

type Entry = {
  hash: string
  ledger: number
  address: string
  method?: string
  market?: number
  value?: number | string | null
  entries?: number
  amountXLM?: number
  yes?: boolean
  owner?: string
}
let confirmed = 0
async function verify(tx: Entry) {
  const res = await retry(() => server.getTransaction(tx.hash))
  if (res.status === 'NOT_FOUND' && res.oldestLedger > tx.ledger) {
    console.log('Outside RPC history', tx.hash)
    return
  }
  assert.equal(res.status, 'SUCCESS')
  assert.equal(res.ledger, tx.ledger)
  const envelope = res.envelopeXdr.v1().tx()
  assert.equal(Address.account(envelope.sourceAccount().ed25519()).toString(), tx.address)
  const op = envelope.operations()[0].body()
  if (tx.entries) {
    assert.equal(op.switch().name, 'extendFootprintTtl')
  } else {
    assert(tx.method)
    const call = op.invokeHostFunctionOp().hostFunction().invokeContract()
    assert.equal(Address.fromScAddress(call.contractAddress()).toString(), cid)
    assert.equal(call.functionName().toString(), tx.method)
    if (tx.market) assert.equal(scValToNative(call.args()[0]), tx.market)
    if (tx.value != null) {
      assert(res.returnValue)
      assert.equal(String(scValToNative(res.returnValue)), String(tx.value))
    }
    if (tx.method === 'buy' || tx.method === 'fill_order') {
      const activity = res.events.contractEventsXdr
        .flat()
        .map((e) => e.body().v0())
        .find((e) => scValToNative(e.topics()[0]) === 'activity')
      assert(activity)
      assert.deepEqual(
        activity.topics().map((v) => scValToNative(v)),
        ['activity', tx.market, tx.owner ?? tx.address],
      )
      const body = scValToNative(activity.data())
      const order = tx.method === 'fill_order' ? txs.order : tx
      assert.equal(body.action, 'buy')
      assert.equal(body.yes, order.yes)
      assert.equal(xlm(body.amount), order.amountXLM)
      assert.equal(body.face.toString(), tx.value)
      const observation = Object.values(observations).find((row) => row.after === tx.hash)
      assert(observation)
      assert.equal(xlm(body.fee), observation.lastFeeXLM)
      assert.equal(xlm(body.credit), observation.lastCreditXLM)
      assert.equal(xlm(body.lp_fees), observation.lpFeesXLM)
    }
    if (['sell_part', 'claim', 'collect'].includes(tx.method)) {
      const moved = res.events.contractEventsXdr
        .flat()
        .map((e) => e.body().v0())
        .find((e) => scValToNative(e.topics()[0]) === 'transfer')
      assert(moved)
      assert.deepEqual(
        moved.topics().map((v) => scValToNative(v)),
        ['transfer', cid, tx.address, 'native'],
      )
      assert.equal(String(scValToNative(moved.data())), String(tx.value))
    }
  }
  confirmed++
}
const all: Entry[] = [...Object.values(txs), ...record.extensions]
assert.equal(new Set(all.map((tx) => tx.hash)).size, all.length)
for (let j = 0; j < all.length; j += 4) await Promise.all(all.slice(j, j + 4).map(verify))
console.log(
  'Verified Stellar Testnet v4 markets',
  record.markets.length,
  'and transactions',
  confirmed,
  'of',
  all.length,
)
