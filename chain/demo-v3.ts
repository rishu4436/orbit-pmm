// Stellar Testnet fixtures. Default mode is read-only. No mainnet mode.
import assert from 'node:assert/strict'
import {
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk'
import { existsSync, mkdirSync, readFileSync, renameSync, lstatSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, network, read, retry, sc, server, submit, wait } from '../src/ledger.ts'
import deployed from './v3.json'
import deploymentRecord from './v3-receipts.json'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
// Independent fixtures can point at a fresh --deploy output directory.
const alternate = process.env.ORBIT_V3_FIXTURE
const folder = alternate ? resolve(alternate) : join(root, 'chain')
const dir = alternate ? join(folder, '.local') : resolve(root, '../scratch/orbit-demo-v3/.local')
assert.ok(!alternate || (folder !== root && !folder.startsWith(root + sep)))
const config: typeof deployed = alternate
  ? JSON.parse(readFileSync(join(folder, 'v3.json'), 'utf8'))
  : deployed
const deployment: typeof deploymentRecord = alternate
  ? JSON.parse(readFileSync(join(folder, 'v3-receipts.json'), 'utf8'))
  : deploymentRecord
assert.equal(config.contractId, deployment.receipts.deploy.value)
assert.equal(config.wasmHash, deployed.wasmHash)
assert.equal(config.oracle, deployed.oracle)
assert.equal(deployment.network, 'Stellar Testnet')
const output = join(folder, 'demo-v3.json')
const checkpoint = join(dir, 'progress.json')
const contract = new Contract(config.contractId)
const explorer = 'https://stellar.expert/explorer/testnet/tx/'
const date = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 1000
const now = () => Math.floor(Date.now() / 1000)
const until = async (t: number) => {
  while (now() < t) await wait(Math.min(4000, (t - now()) * 1000))
  // Testnet closes can lag the local clock by several seconds. Simulations
  // use the latest closed ledger, including at a phase boundary.
  for (let i = 0; i < 60; i++) {
    const latest = (await server.getLatestLedger()) as { closeTime?: string }
    if (Number(latest.closeTime) >= t) return
    await wait(1500)
  }
  throw Error('Testnet ledger has not reached the requested time.')
}
const iso = (t: number) => new Date(t * 1000).toISOString()
const deposit = sc.money
const str = sc.text
type Role = 'resolver' | 'arbiter'
type Fixture = {
  questions: string[]
  source: string
  rules: string
  notes: string[]
  closes: number
  deadline: number
}
type Receipt = {
  hash: string
  ledger: number
  address: string
  method: string
  link: string
  value?: string | number
}
type Market = {
  id: number
  first: number
  question: string
  source: string
  rules: string
  opens: number
  closes: number
  deadline: number
  receipt: string
}
type Demo = {
  network: string
  contractId: string
  accounts: Record<string, string>
  markets: Market[]
  transactions: Record<string, Receipt>
  extensions?: Array<{ hash: string; ledger: number; entries: number; through: number; link: string }>
}
const stringify = (o: unknown) =>
  JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n'
const walletFile = (role: Role) => join(dir, role + '.secret')
const auth = (k: Keypair) => sc.address(k.publicKey())
const get = (name: string, ...args: xdr.ScVal[]) => read(config.contractId, name, ...args)
const show = (id: number, account: string) =>
  'https://orbitpmm.vercel.app/#market/3/' + id + '/receipt/' + account

// The years and deadlines below belong to this historical fixture. Change the
// prompts, sources, deadlines and notes together for any new event window.
function fixtures(opens: number): Fixture[] {
  return [
    {
      questions: ['[Technology] Will Node.js publish a stable release in the first week of 2027?'],
      source: 'https://api.github.com/repos/nodejs/node/releases?per_page=100',
      rules:
        'YES if the official nodejs/node GitHub releases list has a release with draft=false, prerelease=false and published_at from Jan 1 00:00 through Jan 7 23:59:59 UTC, 2027. Check all pages covering the dates. Otherwise NO. If unverifiable, void.',
      notes: ['Use published_at in UTC. Drafts and prereleases do not count.'],
      closes: date('2027-01-01'),
      deadline: date('2027-01-15'),
    },
    {
      questions: [
        '[Sports] Will any Premier League match have at least five goals on Jan 16–31, 2027?',
      ],
      source: 'https://www.premierleague.com/en/matches',
      rules:
        'Use final scores from the official English Premier League results list, season 2026/27. YES if any completed league game kicking off Jan 16–31, 2027 in London has at least five total goals. Otherwise NO. Ignore unplayed fixtures. Void if the results cannot be checked.',
      notes: ['Combine both teams’ goals. A 3–2 score qualifies. Cup matches do not count.'],
      closes: date('2027-01-16'),
      deadline: date('2027-02-08'),
    },
    {
      questions: [
        '[Politics] Will the US Federal Register publish three or more executive orders on Jan 11–17, 2027?',
      ],
      source: 'https://www.federalregister.gov/presidential-documents/executive-orders',
      rules:
        'Count distinct US executive order numbers first published in the Federal Register from Jan 11 through Jan 17, 2027 inclusive by publication date. YES for at least three. Otherwise NO. Exclude corrections, notices, proclamations and memoranda. Void if records are unavailable.',
      notes: ['Use publication dates in the Federal Register. Signing dates can differ.'],
      closes: date('2027-01-11'),
      deadline: date('2027-01-25'),
    },
    {
      questions: [
        '[Entertainment] 2027 Oscars · Will the Best Picture winner’s title start with A–H?',
        '[Entertainment] 2027 Oscars · Will the Best Picture winner’s title start with I–P?',
        '[Entertainment] 2027 Oscars · Best Picture winner’s title starts with Other (Q–Z, digit or symbol)?',
      ],
      source: 'https://www.oscars.org/oscars/ceremonies/2027',
      rules:
        'Use the Academy’s 2027 ceremony page for the 99th Oscars. Use the first non-space character of the single Best Picture winning title as printed, including articles. Ignore case. Outcome 1 is A–H, 2 is I–P, 3 is every other initial. Void if the Academy does not list a single winner by Mar 22, 2027 at 00:00 UTC.',
      notes: [
        'Use the official title including articles. An initial “A” belongs to this outcome.',
        'A title starting with M belongs to this outcome. Only one of these three markets can win YES.',
        'Other includes Q–Z, digits and punctuation. A title starting with “The” starts with T.',
      ],
      closes: date('2027-03-01'),
      deadline: date('2027-03-26'),
    },
    {
      questions: ['[Crypto] Will BTC close at or above $50,000 on Coinbase on Jan 10, 2027?'],
      source:
        'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=2027-01-10T00:00:00Z&end=2027-01-11T00:00:00Z',
      rules:
        'Use the Coinbase Exchange BTC-USD daily candle starting Jan 10, 2027 at 00:00 UTC. YES if its close (array index 4) is at least 50000 USD. Otherwise NO. Void if this exact candle cannot be retrieved. Manual resolution.',
      notes: ['Read the close from the Jan 10 UTC daily candle. $50,000 exactly counts as YES.'],
      closes: date('2027-01-10'),
      deadline: date('2027-01-18'),
    },
    {
      questions: [
        '[Demo] Did Orbit v3 deploy on Stellar Testnet ledger ' + config.deployedLedger + '?',
      ],
      source: explorer + deployment.receipts.deploy.hash,
      rules:
        'Historical review exercise with a known answer. YES if this successful contract creation returned ' +
        config.contractId +
        ' in ledger ' +
        config.deployedLedger +
        '. NO for a different ledger or address. Void if the receipt is unavailable.',
      notes: ['Historical exercise. Check contract creation rather than the earlier code upload.'],
      closes: opens + 110,
      deadline: opens + 1800,
    },
  ]
}

async function fund(k: Keypair) {
  const account = k.publicKey()
  for (let i = 0; i < 4; i++) {
    try {
      const response = await fetch('https://friendbot.stellar.org/?addr=' + account, {
        signal: AbortSignal.timeout(45000),
      })
      if (response.ok) return
    } catch {
      /* Friendbot can finish funding after a timeout. */
    }
    if (await server.getAccount(account).catch(() => null)) return
    await wait(3000 * (i + 1))
  }
  throw Error('Friendbot unavailable for ' + account)
}

async function transact(signer: Keypair, method: string, ...args: xdr.ScVal[]): Promise<Receipt> {
  const address = signer.publicKey()
  const op = contract.call(method, ...args)
  const tx = build(await server.getAccount(address), op)
  const prepared = await retry(() => server.prepareTransaction(tx))
  prepared.sign(signer)
  const { hash, ledger, value } = await submit(prepared)
  return {
    hash,
    ledger,
    address,
    method,
    link: explorer + hash,
    value: typeof value === 'bigint' ? value.toString() : value,
  }
}

async function seed() {
  assert.ok(!dir.startsWith(root + sep))
  assert.ok(
    !existsSync(output) && !existsSync(dir),
    'Use a fresh fixture directory and preserve any prior receipts.',
  )
  assert.ok(
    now() + 600 < date('2027-01-01') && date('2027-03-26') <= now() + 90 * 86400,
    'Update the fixture dates first.',
  )
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const ignore = join(dirname(dir), '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, '.local/\n', { mode: 0o600, flag: 'wx' })
  const keys = {
    resolver: Keypair.random(),
    arbiter: Keypair.random(),
    provider: Keypair.random(),
    underwriter: Keypair.random(),
    lp: Keypair.random(),
    blue: Keypair.random(),
    orange: Keypair.random(),
    green: Keypair.random(),
    challenger: Keypair.random(),
  }
  for (const role of ['resolver', 'arbiter'] as const) {
    writeFileSync(walletFile(role), keys[role].secret(), { mode: 0o600, flag: 'wx' })
  }
  const accounts = Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.publicKey()]))
  const data: Demo = {
    network: 'Stellar Testnet',
    contractId: config.contractId,
    accounts,
    markets: [],
    transactions: {},
  }
  const save = () => {
    writeFileSync(checkpoint + '.tmp', stringify(data), { mode: 0o600 })
    renameSync(checkpoint + '.tmp', checkpoint)
  }
  save()
  const { resolver, arbiter, provider, underwriter, lp, blue, orange, green } = keys
  console.log('Resolver', accounts.resolver, 'Arbiter', accounts.arbiter)
  for (const pair of [
    [resolver, arbiter],
    [provider, underwriter],
    [lp, blue],
    [orange, green],
    [keys.challenger],
  ])
    await Promise.all(pair.map(fund))
  const opens = now() + 140
  const samples = fixtures(opens)
  const send = async (label: string, k: Keypair, method: string, ...args: xdr.ScVal[]) => {
    assert.ok(!data.transactions[label])
    const result = await transact(k, method, ...args)
    data.transactions[label] = result
    save()
    console.log(label, result.hash, result.value ?? '')
    return result.value
  }
  const act = (id: number, k: Keypair, method: string, ...args: xdr.ScVal[]) =>
    send(method + '-' + id, k, method, sc.id(id), auth(k), ...args)
  console.log('Open at', iso(opens), 'demo closes', iso(samples.at(-1)!.closes))
  for (const [i, sample] of samples.entries()) {
    const { questions, source, closes, deadline } = sample
    const rules = 'Stellar Testnet fixture. ' + sample.rules
    assert.ok(Buffer.byteLength(rules) <= 512)
    const first = Number(
      await send(
        'create-' + i,
        resolver,
        'create_reviewed',
        auth(resolver),
        xdr.ScVal.scvVec(questions.map(str)),
        str(source),
        str(rules),
        auth(arbiter),
        sc.time(questions[0].startsWith('[Demo]') ? 60 : 86400),
        sc.time(opens),
        sc.time(closes),
        sc.time(deadline),
      ),
    )
    for (const [j, question] of questions.entries()) {
      const id = first + j
      data.markets.push({
        id,
        first,
        question,
        source,
        rules,
        opens,
        closes,
        deadline,
        receipt: show(id, question.startsWith('[Demo]') ? accounts.blue : accounts.orange),
      })
    }
    save()
  }
  const notes = samples.flatMap((group) => group.notes)
  for (const [i, { id }] of data.markets.entries()) {
    await Promise.all([
      act(id, provider, 'seed', deposit([290, 240, 225, 245, 240, 260, 350, 200][i])),
      act(id, underwriter, 'fund_vault', deposit(80)),
      act(id, resolver, 'comment', str('Testnet fixture · ' + notes[i])),
    ])
  }
  await until(opens)
  const list = data.markets.slice(0, -1)
  const demo = data.markets.at(-1)!
  const aid = sc.id(demo.id)
  const buy = (id: number, k: Keypair, n: number, step: string) =>
    send(
      'buy-' + id + '-' + step,
      k,
      'buy',
      sc.id(id),
      auth(k),
      sc.side(n > 0),
      deposit(Math.abs(n)),
      deposit(Math.abs(n)),
    )
  const trades = async (k: Keypair, values: number[], offset: number, step: string) => {
    for (let i = 0; i < list.length; i++) {
      const j = (i + offset) % list.length
      await buy(list[j].id, k, values[j], step)
    }
  }
  const scenario = async () => {
    const first = Number(
      await send(
        'order-blue',
        blue,
        'place_order',
        aid,
        auth(blue),
        sc.side(true),
        deposit(20),
        deposit(30),
        sc.time(demo.closes),
      ),
    )
    await send('fill-blue', blue, 'fill_order', aid, sc.id(first))
    const next = Number(
      await send(
        'order-cancel',
        blue,
        'place_order',
        aid,
        auth(blue),
        sc.side(false),
        deposit(4),
        deposit(60),
        sc.time(demo.closes),
      ),
    )
    await send('cancel-blue', blue, 'cancel_order', aid, sc.id(next))
    await act(demo.id, blue, 'pledge', sc.side(true), auth(orange), deposit(3))
    const min = await get('partial_quote', aid, auth(blue), sc.id(2500))
    assert.ok(min > 0n)
    await act(demo.id, blue, 'sell_part', sc.id(2500), nativeToScVal(min, { type: 'i128' }))
  }
  await Promise.all([
    trades(orange, [43, 21, -36, -27, 16, -39, 50], 0, 'orange'),
    trades(green, [-16, 34, 14, 9, -44, 21, -30], 2, 'green'),
    trades(lp, [31, -22, -27, -42, -26, -31, 18], 4, 'lp'),
    scenario(),
  ])
  await Promise.all([
    trades(orange, [-11, 17, -13, 14, -11, 12, 35], 1, 'again'),
    trades(green, [21, -7, 18, -18, 15, -19, -24], 5, 'again-green'),
    ...[lp, blue].map((owner, i) =>
      act(
        list[i].id,
        owner,
        'place_order',
        sc.side(i === 0),
        deposit(5),
        deposit(18),
        sc.time(list[i].closes),
      ),
    ),
  ])
  await until(demo.closes)
  await send(
    'proposal',
    resolver,
    'propose',
    aid,
    sc.id(1),
    str('The contract creation succeeded at ledger ' + config.deployedLedger + '. ' + demo.source),
  )
  await send(
    'challenge',
    keys.challenger,
    'dispute',
    aid,
    auth(keys.challenger),
    str(
      'Test dispute. Check the deployment ID and creation ledger separately from the earlier Wasm upload.',
    ),
  )
  await send(
    'ruling',
    arbiter,
    'adjudicate',
    aid,
    sc.id(1),
    str(
      'Confirmed contract ' +
        config.contractId +
        ' created in ledger ' +
        config.deployedLedger +
        '. The Wasm upload at ledger ' +
        deployment.receipts.wasm.ledger +
        ' is a separate transaction.',
    ),
  )
  await send('payout', keys.challenger, 'claim', aid, auth(blue))
  await send('treasury', keys.challenger, 'execute', aid, auth(blue))
  await send('liquidity', keys.challenger, 'claim', aid, auth(provider))
  await send('vault', keys.challenger, 'collect', aid, auth(underwriter))
  writeFileSync(output, stringify(data), { flag: 'wx' })
  return data
}

async function verify(data: Demo) {
  assert.equal(data.contractId, config.contractId)
  assert.equal(data.network, 'Stellar Testnet')
  assert.equal(data.markets.length, 8)
  for (const item of data.markets) {
    const id = sc.id(item.id)
    const [m, r] = await Promise.all([get('market', id), get('review', id)])
    assert.equal(m.question, item.question)
    assert.equal(m.resolver, data.accounts.resolver)
    assert.ok(m.seeded > 0n && m.vault_total > 0n)
    assert.equal(r.arbiter, data.accounts.arbiter)
    assert.equal(r.first, item.first)
    assert.equal(r.source, item.source)
    assert.equal(r.rules, item.rules)
  }
  const id = sc.id(data.markets.at(-1)!.id)
  const user = sc.address(data.accounts.blue)
  const [m, r, a, b, order, cancelled] = await Promise.all([
    get('market', id),
    get('review', id),
    get('action', id, user),
    get('position', id, user),
    get('order', id, sc.id(Number(data.transactions['order-blue'].value))),
    get('order', id, sc.id(Number(data.transactions['order-cancel'].value))),
  ])
  assert.equal(m.result, 1)
  assert.equal(r.challenger, data.accounts.challenger)
  assert.ok(r.ruling && a.executed && b.claimed)
  assert.equal(a.recipient, data.accounts.orange)
  assert.equal(a.amount, 30000000n)
  assert.equal(b.deposited, 150000000n)
  assert.equal(b.paid.toString(), data.transactions.payout.value)
  assert.equal(order.status, 1)
  assert.equal(cancelled.status, 2)
  const openOrders = await Promise.all(
    data.markets.slice(0, 2).map(async (item) => {
      const num = Number(data.transactions['place_order-' + item.id].value)
      const entry = await get('order', sc.id(item.id), sc.id(num))
      assert.equal(entry.amount, 50000000n)
      assert.equal(entry.min_face, 180000000n)
      assert.equal(Number(entry.expires), item.closes)
      return { id: item.id, num, status: entry.status }
    }),
  )
  console.log('Limit orders', openOrders)
  const groups = Object.values(data.transactions)
  let confirmed = 0
  for (let i = 0; i < groups.length; i += 4)
    await Promise.all(
      groups.slice(i, i + 4).map(async (tx) => {
        const chain = await retry(() => server.getTransaction(tx.hash))
        if (chain.status === 'NOT_FOUND' && chain.oldestLedger > tx.ledger) return
        assert.equal(chain.status, 'SUCCESS')
        assert.equal(chain.ledger, tx.ledger)
        const call = chain.envelopeXdr
          .v1()
          .tx()
          .operations()[0]
          .body()
          .invokeHostFunctionOp()
          .hostFunction()
          .invokeContract()
        assert.equal(Address.fromScAddress(call.contractAddress()).toString(), config.contractId)
        assert.equal(call.functionName().toString(), tx.method)
        if (tx.value != null) {
          assert.ok(chain.returnValue)
          assert.equal(scValToNative(chain.returnValue).toString(), String(tx.value))
        }
        if (['execute', 'claim', 'cancel_order', 'collect', 'sell_part'].includes(tx.method)) {
          const event = chain.events.contractEventsXdr
            .flat()
            .map((e) => e.body().v0())
            .find((e) => scValToNative(e.topics()[0]) === 'transfer')
          assert.ok(event)
          const recipient =
            tx.method === 'execute'
              ? data.accounts.orange
              : tx.method === 'collect'
                ? data.accounts.underwriter
                : tx.hash === data.transactions.liquidity.hash
                  ? data.accounts.provider
                  : tx.method === 'claim'
                    ? data.accounts.blue
                    : tx.address
          assert.deepEqual(
            event.topics().map((t) => scValToNative(t)),
            ['transfer', config.contractId, recipient, 'native'],
          )
          assert.equal(scValToNative(event.data()).toString(), tx.value)
        }
        confirmed++
      }),
    )
  console.log(
    'Verified markets',
    data.markets.length,
    'and Testnet transactions',
    confirmed,
    'of',
    groups.length,
  )
}

// Extend only this fixture's own entries and v3 deployment. No edits to values.
async function extend(data: Demo) {
  assert.equal(data.contractId, config.contractId)
  assert.equal(data.network, 'Stellar Testnet')
  const keys: xdr.LedgerKey[] = [
    contract.getFootprint(),
    xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: Buffer.from(config.wasmHash, 'hex') }),
    ),
  ]
  const add = (name: string, id: number, ...more: xdr.ScVal[]) => {
    keys.push(
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: contract.address().toScAddress(),
          durability: xdr.ContractDataDurability.persistent(),
          key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), sc.id(id), ...more]),
        }),
      ),
    )
  }
  for (const { id, first } of data.markets) {
    add('Market', id)
    add('Group', id)
    if (id === first) add('Review', id)
    const demo = id === data.markets.at(-1)!.id
    for (const role of ['provider', 'underwriter', ...(demo ? ['blue'] : ['lp', 'green', 'orange'])])
      add('Account', id, sc.address(data.accounts[role]))
    if (demo) {
      add('Vault', id)
      add('Action', id, sc.address(data.accounts.blue))
      add('Orders', id)
      for (const tag of ['order-blue', 'order-cancel'])
        add('Order', id, sc.id(Number(data.transactions[tag].value)))
    } else if (data.transactions['place_order-' + id]) {
      add('Orders', id)
      add('Order', id, sc.id(Number(data.transactions['place_order-' + id].value)))
    }
  }
  const target = 2_764_800
  const payer = Keypair.random()
  let funded = false
  for (let i = 0; i < keys.length; i += 24) {
    const batch = keys.slice(i, i + 24)
    const state = await server.getLedgerEntries(...batch)
    assert.equal(state.entries.length, batch.length)
    const due = state.entries.filter(
      (e) => (e.liveUntilLedgerSeq ?? 0) < state.latestLedger + target - 17_280,
    )
    if (!due.length) continue
    if (!funded) {
      await fund(payer)
      funded = true
    }
    const account = await server.getAccount(payer.publicKey())
    const tx = new TransactionBuilder(account, { fee: '5000', networkPassphrase: network })
      .addOperation(Operation.extendFootprintTtl({ extendTo: target }))
      .setSorobanData(new SorobanDataBuilder().setReadOnly(due.map((e) => e.key)).build())
      .setTimeout(120)
      .build()
    const prepared = await retry(() => server.prepareTransaction(tx))
    assert.ok(BigInt(prepared.fee) < 300n * 10_000_000n)
    prepared.sign(payer)
    const { hash, ledger } = await submit(prepared)
    const after = await server.getLedgerEntries(...due.map((e) => e.key))
    for (const e of due) {
      const same = after.entries.find((v) => v.key.toXDR('base64') === e.key.toXDR('base64'))
      assert.ok(same && (same.liveUntilLedgerSeq ?? 0) >= state.latestLedger + target - 17_280)
      assert.ok(same.val.toXDR().equals(e.val.toXDR()))
    }
    const through = Math.min(...after.entries.map((e) => e.liveUntilLedgerSeq ?? 0))
    data.extensions ??= []
    data.extensions.push({ hash, ledger, entries: due.length, through, link: explorer + hash })
    writeFileSync(output + '.tmp', stringify(data), { flag: 'wx' })
    renameSync(output + '.tmp', output)
    console.log('Extended', due.length, 'entries through ledger', through, hash)
  }
}

async function decide(data: Demo, mode: string) {
  const id = Number(process.argv[3])
  const item = data.markets.find((m) => m.id === id)
  assert.ok(item && data.contractId === config.contractId)
  const role = mode === '--adjudicate' ? 'arbiter' : 'resolver'
  const path = walletFile(role)
  const info = lstatSync(path)
  assert.ok(info.isFile() && (info.mode & 0o077) === 0)
  const key = Keypair.fromSecret(readFileSync(path, 'utf8').trim())
  assert.equal(key.publicKey(), data.accounts[role])
  const args = [sc.id(id)]
  if (mode !== '--finalize') {
    const choice = Number(process.argv[4])
    const reason = process.argv.slice(5).join(' ').trim()
    assert.ok(Number.isInteger(choice) && choice >= 0 && reason && Buffer.byteLength(reason) <= 512)
    args.push(sc.id(choice), str(reason))
  }
  console.log(await transact(key, mode.slice(2), ...args))
}

assert.equal(network, Networks.TESTNET)
assert.equal((await server.getNetwork()).passphrase, network)
const mode = process.argv[2] ?? '--verify'
if (mode === '--seed') await verify(await seed())
else {
  const data: Demo = JSON.parse(readFileSync(output, 'utf8'))
  if (mode === '--verify') await verify(data)
  else if (mode === '--extend') await extend(data)
  else if (['--propose', '--adjudicate', '--finalize'].includes(mode)) await decide(data, mode)
  else
    throw Error(
      'Use --verify, --seed or --extend. Resolution calls are documented in contract/README.md.',
    )
}
