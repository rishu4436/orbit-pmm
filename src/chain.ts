import v4 from '../chain/v4.json'
import { v4Enabled } from './version'
import { tradingEnd } from './util'
import deployment from '../chain/v3.json'
import { Contract, rpc, scValToNative, xdr, type Transaction } from '@stellar/stellar-sdk'
import type { Version } from './model'
import archive from '../chain/snapshot.json'
import type { Action, Activity, Market, Position, Quote, Receipt, Snapshot, Wallet } from './model'
import {
  contractId,
  archived,
  attachBook,
  fetchEntries,
  history,
  mergeActivity,
  toMarket,
} from './feed'
import { build, read, sc, server, retry, submit, xlm } from './ledger'
import { sign } from './wallet'
export { connect, restore, disconnect } from './wallet'

export { contractId }
const versions: Version[] = v4Enabled ? [4, 3, 2, 1] : [3, 2, 1]
const contract = contractId(versions[0])
const initial: Snapshot = archive as Snapshot
const messages = [
  'Contract error.',
  'Unknown market.',
  'Allow more time for seeding before trading opens.',
  'Enter a question of up to 180 bytes.',
  'Unsupported asset.',
  'Seeding has closed.',
  'This market is not open for trading.',
  'This pool needs liquidity.',
  'Enter a valid test XLM amount.',
  'Pool limit reached.',
  'Quote changed. Review a fresh quote.',
  'This market cannot be resolved yet.',
  'Settlement is pending.',
  'This position was already claimed.',
  'No payout is due.',
  'Insufficient backing.',
  'Amount is too small.',
  'Try a smaller release amount.',
  'The vault cannot cover this sale.',
  'Vault deposits are closed.',
  'A treasury pledge already exists.',
  'The oracle observation is unavailable.',
  'This market already exists.',
  'Enter a valid Stellar address distinct from the other role.',
  'Select a listed outcome or mark this market invalid.',
  'Enter valid text within the byte limit.',
  'The order is no longer open. Refresh the market.',
  'This review window is closed or a decision already exists.',
  'This stake exceeds the current order or wallet limit.',
  'The deposit must match the locked vault floor.',
  'Trading has ended. The market is awaiting its result.',
  'The current payout would not exceed the stake.',
]
function humanize(error: unknown) {
  const text = error instanceof Error ? error.message : String(error)
  const code = text.match(/Contract,\s*#(\d+)/)
  if (code) return new Error(messages[Number(code[1])] || 'Transaction rejected.')
  if (text.length > 240 || text.toLowerCase().includes('network error'))
    return new Error('Testnet is unavailable. Try again shortly.')
  return new Error(text)
}

// Resolved markets and timed-out markets no longer change their odds, payouts
// or oracle prices. Never cache wallet-specific escrow data on a public market.
const completed = new Map<string, Market>()
for (const m of initial.markets) {
  if (m.result && archived(m.version)) completed.set(m.version + '/' + m.id, m)
}
let lastWallet: WalletIndex | undefined
type Holding = {
  y: bigint
  n: bigint
  initial_yes: bigint
  initial_no: bigint
  seeded: bigint
  deposited: bigint
  paid: bigint
  vault: bigint
  claimed: boolean
}
type WalletIndex = { address: string; empty: Set<string> }
async function loadMarkets(version: Version, now: number, index?: WalletIndex) {
  const chain = new Contract(contractId(version))
  const n = await read(chain.contractId(), 'count').catch((err) => {
    if (version === 1) return 0
    throw err
  })
  const tasks = []
  const markets = new Map<number, Market>()
  const owned = new Map<number, Holding>()
  const escrows = new Map<number, Market['treasury']>()
  for (let id = 1; id <= n; id++) {
    const key = version + '/' + id
    const frozen = completed.get(key)
    if (frozen) markets.set(id, { ...frozen })
    else tasks.push({ name: 'Market', id })
    if (index && !index.empty.has(key)) {
      tasks.push({ name: version >= 2 ? 'Account' : 'Holding', id, account: index.address })
      if (version >= 2) tasks.push({ name: 'Action', id, account: index.address })
    }
  }
  await fetchEntries(chain, tasks, (tag, id, item) => {
    if (tag === 'Market') markets.set(id, toMarket(item, id, version))
    if (tag === 'Account' || tag === 'Holding') owned.set(id, item)
    if (tag === 'Action')
      escrows.set(id, {
        recipient: item.recipient,
        yes: item.yes,
        amount: xlm(item.amount),
        executed: item.executed,
      })
  })
  if (n > 0 && !markets.size) throw Error('Market data unavailable.')
  const list: Market[] = []
  for (let id = 1; id <= n; id++) {
    const m = markets.get(id)
    if (!m) continue
    const key = version + '/' + id
    if (m.result || m.invalid || now >= m.deadline) completed.set(key, m)
    // New positions and pledges cannot appear after trading closes. Check
    // positive entries again for claims, vault collection and escrow release.
    if (index && now >= m.closes && !owned.has(id) && !escrows.has(id)) index.empty.add(key)
    list.push(m)
  }
  if (version >= 3)
    await attachBook(
      chain,
      list.filter(
        (m) => !completed.has(m.version + '/' + m.id) || !m.orders || m.orders.some((o) => !o.status),
      ),
    )
  const positions: Position[] = []
  if (index) {
    const held = list.filter((m) => owned.has(m.id))
    for (let i = 0; i < held.length; i += 5) {
      const found = await Promise.all(
        held.slice(i, i + 5).map((m) => loadPosition(m, index.address, owned.get(m.id)!, now)),
      )
      for (const p of found) if (p) positions.push(p)
    }
  }
  return {
    markets: list.map((m) => (escrows.has(m.id) ? { ...m, treasury: escrows.get(m.id) } : m)),
    positions,
  }
}

// Same two integer floors as position() in the v2 Soroban contract. Reuse
// account ledger entries instead of simulating a call for every historical lot.
export function positionFromHolding(m: Market, h: Holding): Position {
  const amount = (x: number) => BigInt(Math.round(x * 1e7))
  const ratio = (owned: bigint, pool: bigint, total: bigint) =>
    total === 0n ? 0n : (owned * pool) / total
  const payout = (shares: bigint, face: number, units?: string) =>
    xlm(
      ratio(shares, amount(face), BigInt(units ?? '0')) +
        ratio(h.seeded, amount(m.reserve) - amount(face), amount(m.seeded)),
    )
  return {
    id: m.id,
    version: m.version,
    yesUnits: h.y.toString(),
    noUnits: h.n.toString(),
    yes: payout(h.y, m.yesFace, m.yesUnits),
    no: payout(h.n, m.noFace, m.noUnits),
    seeded: xlm(h.seeded),
    claimed: h.claimed,
    deposited: xlm(h.deposited),
    initialYes: xlm(h.initial_yes),
    initialNo: xlm(h.initial_no),
    paid: xlm(h.paid),
    vault: xlm(h.vault),
    available: 0,
    refundable: xlm(h.deposited + h.seeded),
  }
}
async function loadPosition(
  m: Market,
  address: string,
  h: Holding,
  now: number,
): Promise<Position | undefined> {
  const { version, id } = m
  if (version >= 2) {
    if (!h.deposited && !h.seeded && !h.vault && !h.y && !h.n && !h.claimed) return
    const p = positionFromHolding(m, h)
    if (h.deposited > 0n && !h.claimed && now >= m.opens && now < tradingEnd(m)) {
      const q = await read(
        contractId(version),
        'preview',
        sc.id(id),
        sc.address(address),
        sc.money(0),
      ).catch(() => null)
      if (q?.eligible) p.available = xlm(q.amount)
    }
    return p
  }
  const p = await read(contractId(version), 'position', sc.id(id), sc.address(address))
  if (!p || (!p.deposited && !p.seeded && !p.if_yes && !p.if_no && !p.claimed)) return
  return {
    id,
    version,
    yes: xlm(p.if_yes),
    no: xlm(p.if_no),
    seeded: xlm(p.seeded),
    claimed: p.claimed,
    deposited: xlm(p.deposited - p.seeded),
    paid: xlm(p.paid),
    vault: 0,
    available: 0,
    refundable: xlm(p.deposited),
  }
}
async function balance(address: string) {
  const ledgerKey = xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({ accountId: sc.address(address).address().accountId() }),
  )
  const { entries } = await server.getLedgerEntries(ledgerKey)
  return entries.length ? xlm(BigInt(entries[0].val.account().balance().toString())) : 0
}

const cachedActivity = new Map<Version, Activity[]>()
const cursors = new Map<Version, number>()
for (const v of versions) {
  if (archived(v)) {
    const saved = initial.activity.filter((a) => a.version === v)
    if (saved.length) {
      cachedActivity.set(v, saved)
      cursors.set(v, initial.ledger)
    }
  }
}
type Health = Awaited<ReturnType<typeof server.getHealth>>
async function activityAt(head: Health, markets: Market[]) {
  await Promise.all(
    versions.map(async (v) => {
      const list = markets.filter((m) => m.version === v)
      if (!list.length) return
      const last = cursors.get(v)
      try {
        const events = await history(v, last ? last - 2 : undefined, list, head)
        if (events.length) cachedActivity.set(v, mergeActivity(events, cachedActivity.get(v) ?? []))
        cursors.set(v, Math.max(cursors.get(v) ?? 0, head.latestLedger))
      } catch {
        // Keep this deployment's cursor for retry without blocking the other.
      }
    }),
  )
  return versions.flatMap((v) => cachedActivity.get(v) ?? []).sort((a, b) => b.time - a.time)
}
export async function snapshot(address?: string): Promise<Snapshot> {
  try {
    if (address !== lastWallet?.address)
      lastWallet = address ? { address, empty: new Set() } : undefined
    const index = lastWallet
    const current = await retry(() => server.getHealth())
    // Only the ledger timestamp can establish irreversible end-of-market dates.
    const now = Number(
      (current as Health & { latestLedgerCloseTime?: string }).latestLedgerCloseTime ?? 0,
    )
    const [data, funds] = await Promise.all([
      Promise.all(versions.map((v) => loadMarkets(v, now, index))),
      address ? balance(address) : undefined,
    ])
    const markets = data.flatMap((d) => d.markets)
    return {
      markets,
      activity: await activityAt(current, markets),
      positions: data.flatMap((d) => d.positions),
      balance: funds,
      ledger: current.latestLedger,
      contract,
      contracts: Object.fromEntries(versions.map((v) => [v, contractId(v)])),
      source: 'live',
    }
  } catch {
    return { ...initial, positions: [], source: 'snapshot' }
  }
}
type ReleaseAction =
  | Extract<Action, { type: 'switch' | 'reuse' }>
  | Extract<Action, { type: 'seed' | 'vault' | 'take' | 'cashout' }>
async function release(a: ReleaseAction, wallet: Wallet) {
  const p = await read(
    contractId(a.version),
    'preview',
    sc.id(a.id),
    sc.address(wallet.address),
    sc.money(a.amount),
  )
  if (!p?.eligible) throw Error(messages[17])
  return p
}
async function operation(a: Action, wallet: Wallet, lock?: number) {
  const contract = contractId(a.version)
  const chain = new Contract(contract)
  const id = sc.id(a.id),
    user = sc.address(wallet.address)
  if (a.version === 1 && !['create', 'resolve', 'seed', 'buy', 'claim'].includes(a.type))
    throw Error('This feature requires an Orbit v2 market.')
  switch (a.type) {
    case 'interval':
      return chain.call(
        'create_interval',
        xdr.ScVal.scvSymbol(a.asset),
        sc.time(a.opens),
        sc.time(a.seconds),
      )
    case 'comment':
    case 'dispute':
      return chain.call(a.type, id, user, sc.text(a.text))
    case 'propose':
    case 'adjudicate':
      return chain.call(a.type, id, sc.id(a.choice), sc.text(a.text))
    case 'finalize':
      return chain.call('finalize', id)
    case 'limit':
      return chain.call(
        'place_order',
        id,
        user,
        sc.side(a.yes),
        sc.money(a.amount),
        sc.money(a.min),
        sc.time(a.expires),
      )
    case 'fill_order':
    case 'cancel_order':
      return chain.call(a.type, id, sc.id(a.num))
    case 'create': {
      if (a.version >= 3) {
        if (!a.rules || !a.source || !a.arbiter || !a.window)
          throw Error('Complete the market resolution rules.')
        await server.getAccount(a.arbiter).catch(() => {
          throw Error('The adjudicator must be an active Stellar Testnet account.')
        })
        return chain.call(
          'create_reviewed',
          user,
          xdr.ScVal.scvVec((a.options ?? [a.question]).map(sc.text)),
          sc.text(a.source),
          sc.text(a.rules),
          sc.address(a.arbiter),
          sc.time(a.window),
          sc.time(a.opens),
          sc.time(a.closes),
          sc.time(a.deadline),
        )
      }
      const args = [user, sc.text(a.question), sc.time(a.opens), sc.time(a.closes), sc.time(a.deadline)]
      if (a.version === 1)
        return chain.call(
          'create_public',
          sc.address('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC'),
          ...args,
        )
      return chain.call('create', ...args)
    }
    case 'seed':
      return chain.call('seed', id, user, sc.money(a.amount))
    case 'vault':
      if (a.version === 4)
        return chain.call('fund_protected', id, user, sc.money(a.amount), sc.id(a.floorBps ?? 7500))
      return chain.call('fund_vault', id, user, sc.money(a.amount))
    case 'buy':
      return chain.call('buy', id, user, sc.side(a.yes), sc.money(a.amount), sc.money(a.min))
    case 'claim':
    case 'collect':
    case 'execute':
      return chain.call(a.type, id, user)
    case 'resolve':
      return chain.call('resolve', id, sc.side(a.yes))
    case 'start':
      return chain.call('start_round', id)
    case 'settle':
      return chain.call('settle', id)
    case 'treasury':
      await server.getAccount(a.recipient).catch(() => {
        throw new Error('Could not verify the recipient on Stellar Testnet.')
      })
      return chain.call('pledge', id, user, sc.side(a.yes), sc.address(a.recipient), sc.money(a.amount))
    case 'cashout': {
      if (a.version >= 3 && a.bps != null && a.bps !== 10000) {
        if (!a.min) throw Error(messages[18])
        return chain.call('sell_part', id, user, sc.id(a.bps), sc.money(a.min))
      }
      const minimum = a.min ?? xlm(await read(contract, 'cash_quote', id, user))
      if (!minimum) throw Error(messages[18])
      return chain.call('cashout', id, user, sc.money(minimum))
    }
    case 'take':
    case 'reuse':
    case 'switch': {
      const cost = lock ?? a.maxCost ?? xlm((await release(a, wallet)).cost)
      const args = [id, user, sc.money(a.amount), sc.money(cost)]
      if (a.type === 'reuse')
        return chain.call(
          'reuse',
          ...args,
          sc.id(a.destination),
          sc.side(a.yes),
          sc.money(a.stake ?? a.amount),
          sc.money(a.min),
        )
      if (a.type === 'switch')
        return chain.call('switch_side', ...args, sc.side(a.yes), sc.money(a.min))
      return chain.call('take_back', ...args)
    }
  }
}
export async function quote(a: Action, wallet?: Wallet): Promise<Quote> {
  try {
    const id = sc.id(a.id)
    const cid = contractId(a.version)
    if (a.type === 'buy' && a.version === 4) {
      const q = await read(
        cid,
        'quote_for',
        id,
        sc.address(wallet?.address ?? v4.reader),
        sc.side(a.yes),
        sc.money(a.amount),
      )
      return {
        payout: xlm(q.payout),
        fee: xlm(q.fee),
        credit: xlm(q.credit),
        feeBps: q.terms.fee_bps,
        limit: xlm(q.terms.max_order),
      }
    }
    if (a.type === 'buy')
      return { payout: xlm(await read(cid, 'quote', id, sc.side(a.yes), sc.money(a.amount))) }
    if (!wallet) throw Error('Connect a wallet to preview this action.')
    if (a.type === 'cashout' && a.version === 4) {
      const q = await read(cid, 'exit_offer', id, sc.address(wallet.address), sc.id(a.bps ?? 10000))
      const cash = xlm(q.price)
      return {
        cash,
        payout: cash,
        eligible: cash > 0,
        discountBps: q.discount_bps,
        required: xlm(q.required),
        covered: xlm(q.covered),
      }
    }
    if (a.type === 'cashout') {
      const cash = xlm(
        a.version >= 3 && a.bps != null && a.bps !== 10000
          ? await read(cid, 'partial_quote', id, sc.address(wallet.address), sc.id(a.bps))
          : await read(cid, 'cash_quote', id, sc.address(wallet.address)),
      )
      return { payout: cash, cash, eligible: cash > 0 }
    }
    if (a.type === 'take' || a.type === 'reuse' || a.type === 'switch') {
      const preview = await release(a, wallet)
      const cash = xlm(preview.amount),
        cost = xlm(preview.cost)
      let payout = cash
      if (a.type !== 'take') {
        const op = await operation(a, wallet, cost)
        const tx = build(await server.getAccount(wallet.address), op)
        const sim = await retry(() => server.simulateTransaction(tx))
        if (!rpc.Api.isSimulationSuccess(sim) || !sim.result)
          throw Error('error' in sim ? String(sim.error) : 'Quote unavailable.')
        payout = xlm(scValToNative(sim.result.retval))
      }
      return {
        payout,
        cash,
        cost,
        remainingYes: xlm(preview.yes_face),
        remainingNo: xlm(preview.no_face),
        refund: xlm(preview.refund),
        eligible: true,
      }
    }
    return { payout: 0 }
  } catch (e) {
    throw humanize(e)
  }
}
export async function send(a: Action, wallet: Wallet): Promise<Receipt> {
  try {
    const op = await operation(a, wallet)
    const tx = build(await server.getAccount(wallet.address), op)
    const prepared: Transaction = await retry(() => server.prepareTransaction(tx))
    const result = await submit(await sign(prepared, wallet))
    return {
      hash: result.hash,
      marketId: a.type === 'create' || a.type === 'interval' ? Number(result.value) : a.id,
    }
  } catch (e) {
    throw humanize(e)
  }
}

// The graph is indicative. Resolution still reads the exact boundaries in the contract.
export async function observations(asset: 'XLM' | 'BTC') {
  const pair = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol(asset)])
  const data = (await read(deployment.oracle, 'prices', pair, sc.id(12))) as
    Array<{ timestamp: bigint; price: bigint }> | undefined
  return (data ?? [])
    .filter((d) => d.price > 0n)
    .map((d) => ({ time: Number(d.timestamp), price: Number(d.price) / 1e14 }))
    .sort((a, b) => a.time - b.time)
}
