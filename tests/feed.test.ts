import { currentVersion } from '../src/version'
import assert from 'node:assert/strict'
import test from 'node:test'
import { nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'
import { history, mergeActivity } from '../src/feed'
import { positionFromHolding, snapshot } from '../src/chain'
import { server, lookup, sc, stroops } from '../src/ledger'
import saved from '../chain/snapshot.json'
import type { Market } from '../src/model'

test('history respects RPC retention and crosses empty 10,000-ledger windows', async (t) => {
  const requests: Array<{ startLedger?: number; cursor?: string }> = []
  const cursor = (ledger: number) => String((BigInt(ledger) << 32n) + 4294967295n) + '-4294967295'
  const event = {
    topic: [xdr.ScVal.scvSymbol('activity'), sc.id(3), sc.address(lookup)],
    value: nativeToScVal({ action: 'buy', amount: 10000000n, face: 18000000n, yes: true }),
    ledgerClosedAt: '2026-12-29T15:00:00Z',
    txHash: 'historical',
  }
  t.mock.method(server, 'getEvents', async (request: { startLedger?: number; cursor?: string }) => {
    requests.push(request)
    return {
      latestLedger: 135000,
      cursor: cursor(requests.length * 10000 + 15000),
      events: requests.length === 12 ? [event] : [],
    }
  })
  const results = await history(2, 1, [], { oldestLedger: 15001, latestLedger: 135000 })
  assert.equal(requests[0].startLedger, 15001)
  assert.equal(requests[1].cursor, cursor(25000))
  assert.equal(requests.length, 12)
  assert.equal(results[0].hash, 'historical')
  assert.equal(results[0].amount, 1)
})

test('receipt merge preserves seeded history, deduplicates overlap and keeps both events of a route', () => {
  const base = {
    version: 2 as const,
    id: 1,
    address: lookup,
    action: 'buy',
    amount: 2,
    time: 1,
    hash: 'past',
  }
  const older = Array.from({ length: 1800 }, (_, i) => ({ ...base, hash: 'tx' + i }))
  const release = { ...base, hash: 'dual', time: 2, action: 'take_back' }
  const invest = { ...release, action: 'reuse', id: 2 }
  const all = mergeActivity([invest, release, older[0]], older)
  assert.equal(all.length, 1802)
  assert.deepEqual(all.slice(0, 2), [invest, release])
  assert.equal(all.at(-1)?.hash, 'tx1799')
})

test('v2 position uses separate whole-stroop floors for LP and trade shares', () => {
  const market: Market = {
    ...(saved.markets[0] as Market),
    seeded: 3,
    reserve: 8,
    yesFace: 3,
    noFace: 0,
    yesUnits: '10',
    noUnits: '0',
  }
  const h = {
    y: 3n,
    n: 0n,
    seeded: stroops(1),
    initial_yes: stroops(0.88),
    initial_no: 0n,
    paid: 0n,
    claimed: false,
    vault: 0n,
    deposited: stroops(2),
  }
  const p = positionFromHolding(market, h)
  assert.equal(p.yes, 2.5666666)
  assert.equal(p.no, 2.6666666)
  assert.equal(p.refundable, 3)
  assert.equal(p.initialYes, 0.88)
})

test('a week of closed rounds stays browsable without repeatedly scanning all wallet keys', async (t) => {
  const n = 192 * 7
  const market = nativeToScVal({
    question: 'Round?',
    asset: 'BTC',
    reserve: 100000000n,
    lp_fees: 0n,
    shock: 0n,
    updated: 0n,
    floor_bps: sc.id(7500),
    seeded: 100000000n,
    yes_face: 0n,
    no_face: 0n,
    yes_units: 0n,
    no_units: 0n,
    resolver: lookup,
    opens: 1n,
    closes: 2n,
    deadline: 3n,
    result: sc.id(1),
  })
  const escrow = nativeToScVal({ recipient: lookup, yes: true, amount: 10000000n, executed: false })
  t.mock.method(server, 'getHealth', async () => ({
    oldestLedger: 1,
    latestLedger: 7000001,
    latestLedgerCloseTime: '4294967000',
  }))
  t.mock.method(server, 'simulateTransaction', async () => ({
    transactionData: {},
    result: { retval: sc.id(n) },
  }))
  t.mock.method(server, 'getEvents', async () => ({ events: [] }))
  let keysRead = 0
  t.mock.method(server, 'getLedgerEntries', async (...keys: xdr.LedgerKey[]) => {
    assert.ok(keys.length <= 90)
    keysRead += keys.length
    const entries = []
    for (const key of keys) {
      if (key.switch().name !== 'contractData') continue
      const k = key.contractData().key()
      const [name, id, wallet] = scValToNative(k)
      if (name !== 'Market' && !(name === 'Action' && id === 2 && wallet === lookup)) continue
      entries.push({
        val: {
          contractData: () => ({ key: () => k, val: () => (name === 'Market' ? market : escrow) }),
        },
      })
    }
    return { entries }
  })
  const first = await snapshot(lookup)
  assert.equal(first.source, 'live')
  assert.equal(first.markets.length, n * currentVersion)
  assert.equal(first.markets[1].treasury?.amount, 1)
  assert.equal(
    keysRead,
    n * (currentVersion === 4 ? 14 : 9) +
      1 -
      saved.markets
        .filter((m) => m.result && m.id <= n)
        .reduce((count, m) => count + (m.version >= 3 ? m.version - 1 : 1), 0),
  )
  keysRead = 0
  const second = await snapshot(lookup)
  assert.equal(second.markets.length, n * currentVersion)
  assert.equal(second.markets[1].treasury?.amount, 1)
  assert.equal(keysRead, currentVersion === 4 ? 7 : 5)
  const anonymous = await snapshot()
  assert.equal(anonymous.markets.length, n * currentVersion)
  assert.equal(anonymous.markets[1].treasury, undefined)
})
