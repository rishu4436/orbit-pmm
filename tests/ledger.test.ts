import assert from 'node:assert/strict'
import test from 'node:test'
import archive from '../chain/snapshot.json'
import { poolOdds, assetFromText } from '../src/feed'
import { sc, stroops, xlm } from '../src/ledger'
import { scValToNative } from '@stellar/stellar-sdk'
import type { Snapshot } from '../src/model'

const snapshot = archive as Snapshot

test('XLM conversions preserve integer stroops at the protocol boundaries', () => {
  for (const n of [1n, 7n, 100001234n, 100000000000000n])
    assert.equal(scValToNative(sc.money(xlm(n))), n)
  for (const x of [-1, Infinity, NaN, 1e17]) assert.throws(() => stroops(x))
})
test('pricing excludes the half of v2 seed reserved for LPs', () => {
  const m = { reserve: 1000n, yes_face: 550n, no_face: 450n }
  assert.equal(poolOdds(m), 55)
  assert.equal(poolOdds(m, 500n), 60)
  assert.equal(poolOdds({ reserve: 0n, yes_face: 0n, no_face: 0n }), 50)
})
test('market labeling falls back to a community market without a coin match', () => {
  assert.equal(assetFromText('What will Bitcoin do?'), 'BTC')
  assert.equal(assetFromText('Will ETH/USD rise?'), 'ETH')
  assert.equal(assetFromText('XLM above 15c?'), 'XLM')
  assert.equal(assetFromText('Will the solution ship?'), 'OTHER')
})
test('receipt links match the right deployment even with overlapping market IDs', () => {
  const indices = new Set(snapshot.markets.map((m) => [m.version, m.id].join('/')))
  assert.equal(indices.size, snapshot.markets.length)
  assert.ok(indices.has('1/1') && indices.has('2/1'))
  for (const event of snapshot.activity) {
    assert.ok(indices.has([event.version, event.id].join('/')))
    assert.match(event.hash, /^[0-9a-f]{64}$/)
    if (event.yesPct != null) assert.ok(event.yesPct >= 0 && event.yesPct <= 100)
  }
})
test('v2 payout floors and chart odds replay from actual pilot receipt amounts', () => {
  let checked = 0
  for (const m of snapshot.markets.filter((m) => m.version === 2 && m.id <= 5)) {
    const seeded = stroops(m.seeded)
    let reserve = seeded
    const pools = [
      { face: 0n, units: 0n },
      { face: 0n, units: 0n },
    ]
    const events = snapshot.activity.filter((e) => e.id === m.id && e.version === m.version).reverse()
    for (const event of events) {
      // The pilot's initial order stream ends at the first position retirement.
      if (event.action === 'take_back') break
      if (!['buy', 'reuse', 'switch'].includes(event.action)) continue
      const side = pools[Number(event.yes)],
        opp = pools[Number(!event.yes)]
      const amount = stroops(event.amount),
        fee = amount / 20n
      const net = amount - fee,
        risk = reserve - seeded / 2n
      const face = amount + ((risk - side.face) * net) / (risk - opp.face + net)
      const minted = side.face === 0n ? face * 10000000n : (face * side.units) / side.face
      side.face += face
      side.units += minted
      opp.face += (fee * opp.face) / (opp.face + seeded / 2n)
      reserve += amount
      assert.equal(stroops(event.face!), (minted * side.face) / side.units, event.hash)
      assert.equal(
        event.yesPct,
        poolOdds({ reserve, yes_face: pools[1].face, no_face: pools[0].face }, seeded),
      )
      checked++
    }
  }
  assert.ok(checked >= 5)
})
