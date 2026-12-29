// Read-only verification of the two pilot rounds. No wallet required.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Address, scValToNative, xdr } from '@stellar/stellar-sdk'
import { sc, read, server, retry, stroops, xlm } from '../src/ledger.ts'
import browser from './browser-round.json'
import { FEED, PERIOD, TICKERS } from './schedule.ts'

type Receipt = {
  ledger: number
  hash: string
  value: number | string | null
  method: string
  args: (number | string)[]
}
const pilot: { contract: string; oracle: string; receipts: Receipt[] } = JSON.parse(
  await readFile(new URL('./pilot.json', import.meta.url), 'utf8'),
)
assert.equal(pilot.oracle, FEED)
const current = (await server.getLatestLedger()) as { closeTime?: string }
const now = Number(current.closeTime)
assert.ok(Number.isSafeInteger(now))
async function verifyCall(hash: string, method: string) {
  const tx = await retry(() => server.getTransaction(hash))
  assert.equal(tx.status, 'SUCCESS', hash)
  const op = tx.envelopeXdr
    .v1()
    .tx()
    .operations()[0]
    .body()
    .invokeHostFunctionOp()
    .hostFunction()
    .invokeContract()
  assert.equal(Address.fromScAddress(op.contractAddress()).toString(), pilot.contract)
  assert.equal(op.functionName().toString(), method)
  const args = op.args().map((x) => scValToNative(x))
  return { tx, args }
}
for (const r of pilot.receipts) {
  const { tx, args } = await verifyCall(r.hash, r.method)
  assert.equal(tx.ledger, r.ledger)
  assert.deepEqual(
    args.map((x) => (typeof x === 'bigint' ? String(x) : x)),
    r.args,
  )
  const result = tx.returnValue ? scValToNative(tx.returnValue) : null
  assert.equal(typeof result === 'bigint' ? String(result) : result, r.value)
}

console.log('Verified round transactions', pilot.receipts.length)
for (const asset of TICKERS) {
  const created = pilot.receipts.find((r) => r.method === 'create_round' && r.args[0] === asset)
  assert.ok(created && typeof created.value === 'number')
  const id = created.value
  const opens = Number(created.args[1])
  const seed = pilot.receipts.find((r) => r.method === 'seed' && r.args[0] === id)
  assert.ok(seed)
  const ticker = xdr.ScVal.scvSymbol(asset)
  const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), ticker])
  const market = await read(pilot.contract, 'market', sc.id(id))
  assert.equal(await read(pilot.contract, 'round_id', ticker, sc.time(opens)), id)
  assert.equal(market.opens, BigInt(opens))
  assert.equal(market.closes, BigInt(opens + PERIOD))
  assert.equal(market.deadline, BigInt(opens + PERIOD + 1800))
  assert.equal(market.asset, asset)
  assert.equal(market.resolver, FEED)
  assert.ok(market.seeded >= BigInt(seed.args[2]))
  for (const [time, record] of [
    [opens, market.open_price],
    [opens + PERIOD, market.close_price],
  ]) {
    if (!record) continue
    const historical = await read(FEED, 'price', key, sc.time(time))
    assert.equal(historical?.timestamp, BigInt(time))
    assert.equal(historical?.price, record)
  }
  if (market.result) {
    assert.ok(market.open_price > 0n && market.close_price > 0n)
    assert.equal(market.result, market.close_price >= market.open_price ? 1 : 2)
  }
  const state = market.result
    ? market.result === 1
      ? 'YES'
      : 'NO'
    : now >= Number(market.deadline)
      ? 'refundable'
      : now < opens
        ? 'funded'
        : now >= Number(market.closes)
          ? 'awaiting settlement'
          : market.open_price
            ? 'open'
            : 'awaiting opening price'
  console.log(asset, '#' + id, state, {
    open: market.open_price || null,
    close: market.close_price || null,
  })
}

// Reconcile the browser's XLM trades with native-token transfers from the contract.
const methods = ['buy', 'buy', 'pledge', 'claim', 'execute']
const trades = await Promise.all(
  browser.map(async (record, i) => verifyCall(record.url.split('/').at(-1)!, methods[i])),
)
const [id, owner] = trades[0].args
assert.equal(id, 6)
assert.deepEqual(trades[0].args.slice(2, 4), [true, stroops(4)])
assert.deepEqual(trades[1].args.slice(2, 4), [false, stroops(2)])
assert.equal(trades[2].args[2], false)
assert.equal(trades[2].args[4], stroops(1))
for (const { args } of trades) assert.deepEqual(args.slice(0, 2), [id, owner])
const [market, position, pledge] = await Promise.all([
  read(pilot.contract, 'market', sc.id(id)),
  read(pilot.contract, 'position', sc.id(id), sc.address(owner)),
  read(pilot.contract, 'action', sc.id(id), sc.address(owner)),
])
assert.equal(pledge.recipient, trades[2].args[3])
assert.equal(pledge.amount, stroops(1))
assert.equal(pledge.yes, false)
if (trades.length === methods.length) {
  assert.ok(market.result)
  assert.ok(pledge.executed && position.claimed)
  const due = market.result === 1 ? position.if_yes : position.if_no
  const beneficiary = market.result === 2 ? pledge.recipient : owner
  assert.equal(position.paid, due)
  function checkTransfer(i: number, to: string, amount: bigint) {
    const tx = trades[i].tx
    const events = tx.events.contractEventsXdr.flat().map((v) => v.body().v0())
    const transfer = events.find((v) => scValToNative(v.topics()[0]) === 'transfer')
    assert.ok(transfer)
    assert.deepEqual(
      transfer.topics().map((x) => scValToNative(x)),
      ['transfer', pilot.contract, to, 'native'],
    )
    assert.equal(scValToNative(transfer.data()), amount)
    assert.equal(scValToNative(tx.returnValue!), amount)
  }
  checkTransfer(3, owner, due)
  checkTransfer(4, beneficiary, pledge.amount)
  console.log('XLM round claim', xlm(due), 'XLM. Pledge', xlm(pledge.amount), 'XLM to', beneficiary)
}
