// Read-only test doubles. No local listener, RPC connection or submitted transaction.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'
import { network, server } from '../src/ledger.ts'
import { target, workerTarget } from './target.ts'
import { escrowCycle, escrowStatus } from './escrow.ts'
import { ensureAccount } from './keeper.ts'

test('replay is paged, clamps expired history, and resumes at the same position after an RPC failure', async (t) => {
  const { manifest } = target
  const first = manifest.deployedLedger + 180
  const firstTip = first + 5004
  let calls = 0
  const history: { cursor?: string; startLedger?: number; endLedger?: number }[] = []
  t.mock.method(server, 'getNetwork', async () => ({ passphrase: network }))
  t.mock.method(server, 'getHealth', async () => ({ latestLedger: firstTip, oldestLedger: first }))
  t.mock.method(server, 'simulateTransaction', async () => {
    throw Error('Unexpected RPC read')
  })
  const event = (action: string) => ({
    inSuccessfulContractCall: true,
    value: nativeToScVal({ action }),
    ledger: first,
    topic: [xdr.ScVal.scvSymbol('activity'), xdr.ScVal.scvU32(7), xdr.ScVal.scvString(manifest.reader)],
  })
  t.mock.method(
    server,
    'getEvents',
    async (request: {
      cursor?: string
      startLedger?: number
      endLedger?: number
      filters: { contractIds: string[] }[]
    }) => {
      assert.deepEqual(request.filters[0].contractIds, [manifest.contractId])
      const { cursor, startLedger, endLedger } = request
      history.push({ cursor, startLedger, endLedger })
      calls++
      if (calls === 1) return { events: Array(500).fill(event('pledge')), cursor: 'next' }
      if (calls === 2) return { events: [event('execute')] }
      if (calls === 3) throw Error('Transient HTTP error')
      return { events: [] }
    },
  )
  await assert.rejects(escrowCycle(), /Retrying/)
  assert.equal(escrowStatus().scannedThrough, first + 4999)
  assert.equal(escrowStatus().pending, 0)
  assert.equal(escrowStatus().skippedLedgers, 180)
  assert.equal(escrowStatus().remainingLedgers, 5)
  await escrowCycle()
  assert.equal(history[0].startLedger, first)
  assert.equal(history[1].cursor, 'next')
  assert.equal(history[1].startLedger, undefined)
  assert.equal(history[2].startLedger, first + 5000)
  assert.deepEqual(history[2], history[3])
  assert.equal(escrowStatus().scannedThrough, firstTip)
  assert.equal(escrowStatus().remainingLedgers, 0)
  await escrowCycle()
  assert.equal(calls, 4)
})
test('funding retry uses the same account and accepts an on-chain balance after a missed response', async (t) => {
  const wallet = Keypair.random()
  let funded = false
  let requests = 0
  t.mock.method(server, 'getLedgerEntries', async () => ({
    entries: funded ? [{ val: { account: () => ({ balance: () => 12345n }) } }] : [],
  }))
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    funded = true
    throw Error('Friendbot response unavailable')
  })
  await assert.rejects(ensureAccount(wallet), /Friendbot response unavailable/)
  assert.equal(await ensureAccount(wallet), 12345n)
  assert.equal(requests, 1)
})

test('only the chosen Testnet contract is addressed and duration is encoded as u64 for v3', () => {
  const legacy = workerTarget()
  const opens = 1800057600
  assert.equal(legacy.version, 2)
  assert.equal(legacy.period, 900)
  assert.equal(legacy.create, 'create_round')
  assert.equal(legacy.lookup, 'round_id')
  assert.deepEqual(
    legacy.args('BTC', opens).map((v) => scValToNative(v)),
    ['BTC', BigInt(opens)],
  )
  for (const seconds of [300, 900, 3600, 86400]) {
    const v3 = workerTarget('3', String(seconds))
    assert.equal(v3.version, 3)
    assert.notEqual(v3.manifest.contractId, legacy.manifest.contractId)
    assert.equal(v3.create, 'create_interval')
    assert.equal(v3.lookup, 'interval_id')
    const args = v3.args('XLM', opens)
    assert.deepEqual(
      args.map((v) => scValToNative(v)),
      ['XLM', BigInt(opens), BigInt(seconds)],
    )
    assert.equal(args[2].switch().name, 'scvU64')
  }
  assert.throws(() => workerTarget('2', '300'), /ROUND_SECONDS/)
  assert.throws(() => workerTarget('1'), /WORKER_VERSION/)
  for (const invalid of ['120', '600', '900s', 'NaN', '', '0'])
    assert.throws(() => workerTarget('3', invalid), /ROUND_SECONDS/)
})
