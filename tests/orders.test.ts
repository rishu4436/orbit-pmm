import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import {
  Account,
  Address,
  nativeToScVal,
  scValToNative,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk'
import v3 from '../chain/v3.json'
import { network, server } from '../src/ledger.ts'
import { orderCycle, orderStatus } from '../rounds/orders.ts'

function operation(tx: Transaction) {
  const op = tx.operations[0]
  assert.equal(tx.operations.length, 1)
  if (op.type !== 'invokeHostFunction') throw Error('Unexpected operation')
  const call = op.func.invokeContract()
  assert.equal(Address.fromScAddress(call.contractAddress()).toString(), v3.contractId)
  return [call.functionName().toString(), ...call.args().map((a) => scValToNative(a))].join('/')
}

// Exercise the actual SDK transaction and ledger keys without contacting Testnet.
function fixture(t: TestContext, count = 6) {
  const clock = Math.floor(Date.now() / 1000)
  const state = {
    time: clock,
    passphrase: network as string,
    loseResponse: false,
    confirmed: true,
    blocked: 10,
    count,
  }
  const sent: string[] = [],
    simulations: string[] = []
  const closed = new Set([4, 5])
  t.mock.method(server, 'getNetwork', async () => ({ passphrase: state.passphrase }))
  t.mock.method(server, 'getLatestLedger', async () => ({
    sequence: 10,
    closeTime: String(state.time),
  }))
  t.mock.method(server, 'getLedgerEntries', async (...keys: xdr.LedgerKey[]) => ({
    entries: keys.map((key) => {
      if (key.switch().name === 'account')
        return { val: { account: () => ({ balance: () => 100000000n }) } }
      const data = key.contractData()
      assert.equal(Address.fromScAddress(data.contract()).toString(), v3.contractId)
      const [tag, id, num] = scValToNative(data.key())
      assert.equal(id, 1)
      const item =
        tag === 'Orders'
          ? nativeToScVal(state.count, { type: 'u32' })
          : nativeToScVal({
              status: xdr.ScVal.scvU32(closed.has(num) ? (num === 4 ? 1 : 2) : 0),
              expires: BigInt(clock + (num === 3 ? 0 : 300)),
              amount: 10n,
              min_face: 20n,
            })
      return { val: { contractData: () => ({ key: () => data.key(), val: () => item }) } }
    }),
  }))
  t.mock.method(server, 'simulateTransaction', async (tx: Transaction) => {
    const name = operation(tx)
    simulations.push(name)
    if (name === 'fill_order/1/1')
      return { error: 'HostError: Error(Contract, #' + state.blocked + ')' }
    if (name === 'fill_order/1/6') return { error: 'HostError: Error(Contract, #26)' }
    const value = name === 'count' ? 1 : name === 'cancel_order/1/3' ? 10n : 20n
    return {
      transactionData: {},
      result: { retval: typeof value === 'number' ? xdr.ScVal.scvU32(value) : nativeToScVal(value) },
    }
  })
  t.mock.method(server, 'getAccount', async (id: string) => new Account(id, '100'))
  t.mock.method(server, 'prepareTransaction', async (tx: Transaction) => tx)
  t.mock.method(server, 'sendTransaction', async (tx: Transaction) => {
    assert.equal(tx.signatures.length, 1)
    const name = operation(tx)
    sent.push(name)
    closed.add(Number(name.split('/')[2]))
    if (state.loseResponse) throw Error('connection lost')
    return { hash: tx.hash().toString('hex'), status: 'PENDING' }
  })
  t.mock.method(server, 'getTransaction', async () =>
    state.confirmed
      ? { status: 'SUCCESS', ledger: 12 }
      : { status: 'NOT_FOUND', latestLedgerCloseTime: clock },
  )
  return { state, sent, simulations }
}

test('dry run distinguishes low quotes, expired escrow and races without signing', async (t) => {
  const { sent, simulations } = fixture(t)
  await orderCycle(true)
  assert.deepEqual(sent, [])
  assert.deepEqual(simulations, [
    'count',
    'fill_order/1/1',
    'fill_order/1/2',
    'cancel_order/1/3',
    'fill_order/1/6',
  ])
  const result = orderStatus()
  assert.deepEqual(
    [result.checked, result.waiting, result.eligible, result.expired, result.failed],
    [4, 2, 1, 1, 0],
  )
})

test('one sponsored fill at the exact floor and one refund at expiry, no duplicate next cycle', async (t) => {
  const { sent } = fixture(t)
  await orderCycle()
  await orderCycle()
  assert.deepEqual(sent, ['fill_order/1/2', 'cancel_order/1/3'])
  assert.equal(orderStatus().filled, 1)
  assert.equal(orderStatus().refunded, 1)
})

test('lost submission response stalls reuse until confirmed, then resumes with live state', async (t) => {
  const { state, sent } = fixture(t, 2)
  state.loseResponse = true
  state.confirmed = false
  await assert.rejects(orderCycle(), /connection lost/)
  assert.match(orderStatus().pendingHash!, /^[a-f0-9]{64}$/)
  await assert.rejects(orderCycle(), /Waiting/)
  state.confirmed = true
  await orderCycle()
  assert.equal(orderStatus().pendingHash, null)
  assert.deepEqual(sent, ['fill_order/1/2'])
})

test('wrong network and stale ledger stop before reading or funding orders', async (t) => {
  const { state, simulations, sent } = fixture(t)
  state.passphrase = 'other'
  await assert.rejects(orderCycle(), /network/)
  state.passphrase = network
  state.time -= 300
  await assert.rejects(orderCycle(), /Stale/)
  assert.deepEqual([...simulations, ...sent], [])
})

test('bounded pages revisit every open order despite a long history', async (t) => {
  const { simulations } = fixture(t, 150)
  for (let i = 0; i < 14; i++) {
    await orderCycle(true)
    assert.ok(orderStatus().checked <= 12)
  }
  assert.equal(new Set(simulations.filter((s) => s !== 'count')).size, 148)
})

test('v4 limit, cutoff and pricing rejections stay open without spending fees', async (t) => {
  const { state, sent } = fixture(t, 1)
  for (const code of [28, 30, 31]) {
    state.blocked = code
    await orderCycle()
    assert.equal(orderStatus().waiting, 1)
    assert.equal(orderStatus().failed, 0)
  }
  assert.deepEqual(sent, [])
})
