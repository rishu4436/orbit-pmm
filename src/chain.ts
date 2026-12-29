import { Contract, rpc, scValToNative, xdr, type Transaction } from '@stellar/stellar-sdk'
import deployment from '../chain/deployment.json'
import archive from '../chain/snapshot.json'
import type { Action, Activity, Market, Position, Quote, Receipt, Snapshot, Wallet } from './model'
import { history, toMarket } from './feed'
import { build, read, sc, server, retry, submit, v1, xlm } from './ledger'
import { sign } from './wallet'
export { connect, restore, disconnect } from './wallet'

export const contractId = (version: 1 | 2) => (version === 2 ? deployment.contractId : v1)
const versions: Array<1 | 2> = deployment.contractId ? [2, 1] : [1]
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
  'Enter a valid Stellar address.',
]
function humanize(error: unknown) {
  const text = error instanceof Error ? error.message : String(error)
  const code = text.match(/Contract,\s*#(\d+)/)
  if (code) return new Error(messages[Number(code[1])] || 'Transaction rejected.')
  if (text.length > 240 || text.toLowerCase().includes('network error'))
    return new Error('Testnet is unavailable. Try again shortly.')
  return new Error(text)
}
function contractKey(chain: Contract, name: string, id: number, account?: string) {
  const key = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol(name),
    sc.id(id),
    ...(account ? [sc.address(account)] : []),
  ])
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: chain.address().toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent(),
    }),
  )
}
async function loadMarkets(version: 1 | 2, address?: string) {
  const chain = new Contract(contractId(version))
  const n = await read(chain.contractId(), 'count').catch((err) => {
    if (version === 1 && deployment.contractId) return 0
    throw err
  })
  const markets: Market[] = []
  const owned: number[] = []
  const tasks = []
  for (let i = 1; i <= n; i++) {
    tasks.push(contractKey(chain, 'Market', i))
    if (address) {
      tasks.push(contractKey(chain, version === 2 ? 'Account' : 'Holding', i, address))
      if (version === 2) tasks.push(contractKey(chain, 'Action', i, address))
    }
  }
  const escrows = new Map<number, Market['treasury']>()
  for (let i = 0; i < tasks.length; i += 90) {
    const { entries } = await server.getLedgerEntries(...tasks.slice(i, i + 90))
    for (const entry of entries) {
      const data = entry.val.contractData()
      const [tag, id] = scValToNative(data.key())
      const item = scValToNative(data.val())
      if (tag === 'Market') markets.push(toMarket(item, id, version))
      if (tag === 'Account' || tag === 'Holding') owned.push(id)
      if (tag === 'Action')
        escrows.set(id, {
          recipient: item.recipient,
          yes: item.yes,
          amount: xlm(item.amount),
          executed: item.executed,
        })
    }
  }
  if (n > 0 && !markets.length) throw Error('Market data unavailable.')
  for (const m of markets) m.treasury = escrows.get(m.id)
  return { markets: markets.sort((a, b) => a.id - b.id), owned }
}
async function loadPosition(
  version: 1 | 2,
  id: number,
  address: string,
): Promise<Position | undefined> {
  const contract = contractId(version)
  const p = await read(contract, 'position', sc.id(id), sc.address(address))
  if (!p || (!p.deposited && !p.seeded && !p.vault && !p.if_yes && !p.if_no && !p.claimed)) return
  let available = 0
  if (version === 2 && p.deposited > 0n && !p.claimed) {
    const preview = await read(contract, 'preview', sc.id(id), sc.address(address), sc.money(0)).catch(
      () => null,
    )
    if (preview?.eligible) available = xlm(preview.amount)
  }
  return {
    id,
    version,
    yes: xlm(p.if_yes),
    no: xlm(p.if_no),
    seeded: xlm(p.seeded),
    claimed: p.claimed,
    deposited: xlm(version === 1 ? p.deposited - p.seeded : p.deposited),
    initialYes: version === 2 ? xlm(p.initial_yes) : undefined,
    initialNo: version === 2 ? xlm(p.initial_no) : undefined,
    paid: xlm(p.paid),
    vault: xlm(p.vault),
    available,
    refundable: xlm(version === 1 ? p.deposited : p.deposited + p.seeded),
  }
}
async function balance(address: string) {
  const ledgerKey = xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({ accountId: sc.address(address).address().accountId() }),
  )
  const { entries } = await server.getLedgerEntries(ledgerKey)
  return entries.length ? xlm(BigInt(entries[0].val.account().balance().toString())) : 0
}
let cachedActivity: Activity[] = initial.contract === contract ? initial.activity : []
let lastLedger = initial.contract === contract ? initial.ledger : 6455570
async function activityAt(ledger: number, markets: Market[]) {
  const start = Math.max(ledger - 90000, lastLedger - 2)
  const queries = versions.filter((v) => markets.some((m) => m.version === v))
  const events = (
    await Promise.all(
      queries.map((v) =>
        history(
          v,
          start,
          markets.filter((m) => m.version === v),
        ),
      ),
    )
  ).flat()
  const activity = new Map<string, Activity>()
  for (const e of [...events, ...cachedActivity]) activity.set([e.hash, e.id, e.action].join('-'), e)
  cachedActivity = Array.from(activity.values())
    .sort((a, b) => b.time - a.time)
    .slice(0, 1500)
  lastLedger = Math.max(lastLedger, ledger)
  return cachedActivity
}
export async function snapshot(address?: string): Promise<Snapshot> {
  try {
    const [data, current, funds] = await Promise.all([
      Promise.all(versions.map(async (v) => ({ version: v, ...(await loadMarkets(v, address)) }))),
      server.getLatestLedger(),
      address ? balance(address) : undefined,
    ])
    const markets = data.flatMap((d) => d.markets)
    const activity = await activityAt(current.sequence, markets).catch(() => cachedActivity)
    const positions: Position[] = []
    if (address)
      for (const { version, owned } of data)
        for (let i = 0; i < owned.length; i += 5) {
          const found = await Promise.all(
            owned.slice(i, i + 5).map((id) => loadPosition(version, id, address)),
          )
          for (const p of found) if (p) positions.push(p)
        }
    return {
      markets,
      activity,
      positions,
      balance: funds,
      ledger: current.sequence,
      contract,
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
    deployment.contractId,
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
    case 'create': {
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
    if (a.type === 'buy')
      return { payout: xlm(await read(cid, 'quote', id, sc.side(a.yes), sc.money(a.amount))) }
    if (!wallet) throw Error('Connect a wallet to preview this action.')
    if (a.type === 'cashout') {
      const cash = xlm(await read(cid, 'cash_quote', id, sc.address(wallet.address)))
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
    return { hash: result.hash, marketId: a.type === 'create' ? Number(result.value) : a.id }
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
