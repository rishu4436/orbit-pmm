import { Keypair, StrKey, hash, scValToNative } from '@stellar/stellar-sdk'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Store } from './store.ts'
import { socialStore } from './store.ts'
import { avatars, fillId, isFill, message, weekOf, type RequestData } from '../src/social.ts'
import { categories } from '../src/discovery.ts'
import { contractId, toMarket } from '../src/feed.ts'
import { key, phase } from '../src/util.ts'
import type { Activity, Market, Snapshot, Version } from '../src/model.ts'
import snapshot from '../chain/snapshot.json'
import { server, read, sc, xlm } from '../src/ledger.ts'
const archive = snapshot as Snapshot
class Invalid extends Error {}
function check(ok: unknown, reason = 'Invalid social request.'): asserts ok {
  if (!ok) throw new Invalid(reason)
}
const validWallet = (s: string) => typeof s === 'string' && StrKey.isValidEd25519PublicKey(s)
const clean = (s: unknown, max: number, required = false) =>
  typeof s === 'string' &&
  s.length <= max &&
  (!required || s.trim().length > 0) &&
  !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
export async function loadMarket(k: string) {
  const [version, id] = k.split('/').map(Number) as [Version, number]
  const saved = archive.markets.find((m) => key(m) === k)
  if (saved) return saved
  try {
    return toMarket(await read(contractId(version), 'market', sc.id(id)), id, version)
  } catch {
    throw new Invalid('Unable to verify this market on Stellar.')
  }
}
export async function loadTrade(id: string) {
  const saved = archive.activity.find((e) => isFill(e) && fillId(e) === id)
  if (saved) return saved
  const match = /^tx-([0-9a-f]{64})-([234])-([1-9]\d{0,8})(?:-(\d{19}-\d{10}))?$/.exec(id)
  if (!match || (match[2] === '4') !== !!match[4]) return
  const version = Number(match[2]) as Version
  const tx = await server.getTransaction(match[1])
  if (tx.status !== 'SUCCESS') return
  // Use the same contract event IDs as the client, including multi-fill transactions.
  const { events } = await server.getEvents({
    startLedger: tx.ledger,
    endLedger: tx.ledger + 1,
    filters: [{ type: 'contract', contractIds: [contractId(version)] }],
    limit: 500,
  })
  const fills: Activity[] = []
  for (const e of events) {
    if (e.inSuccessfulContractCall === false || e.txHash !== match[1]) continue
    const [tag, market, address] = e.topic.map((t) => scValToNative(t))
    if (tag !== 'activity' || market !== Number(match[3])) continue
    const v = scValToNative(e.value)
    const a: Activity = {
      hash: e.txHash,
      id: market,
      version,
      time: tx.createdAt,
      address: address || v.user,
      action: v.action,
      amount: xlm(v.amount),
      face: xlm(v.face),
      yes: v.yes,
      eventId: version === 4 ? e.id : undefined,
    }
    if (isFill(a) && fillId(a) === id) fills.push(a)
  }
  return fills.length === 1 ? fills[0] : undefined
}
export async function publish(
  db: Store,
  body: RequestData & { signature: string },
  origin: string,
  now: number,
  market: (k: string) => Promise<Market> = loadMarket,
  trade = loadTrade,
) {
  const { author, time, nonce, action: a, signature } = body
  check(
    validWallet(author) &&
      Number.isSafeInteger(time) &&
      Math.abs(now - time) <= 180 &&
      typeof nonce === 'string' &&
      /^[a-f0-9]{32}$/.test(nonce) &&
      typeof a === 'object' &&
      a &&
      typeof signature === 'string',
  )
  const digest = hash(Buffer.from('Stellar Signed Message:\n' + message(origin, body)))
  const sig = Buffer.from(signature, 'base64')
  check(
    sig.length === 64 && Keypair.fromPublicKey(author).verify(digest, sig),
    'Wallet signature did not match.',
  )
  check((await db.recent(author, now)) < 30, 'Please wait a minute before posting again.')
  const only = (...names: string[]) =>
    check(Object.keys(a).every((k) => k === 'type' || names.includes(k)))
  if (a.type === 'profile') {
    only('profile')
    const p = a.profile
    check(
      p &&
        Object.keys(p).length === 4 &&
        typeof p.name === 'string' &&
        /^[a-z0-9_]{3,22}$/.test(p.name) &&
        clean(p.bio, 180) &&
        clean(p.link, 180) &&
        Number.isInteger(p.avatar) &&
        !!avatars[p.avatar],
      'Check your username, avatar and bio.',
    )
    if (p.link) {
      const url = URL.parse(p.link)
      check(url?.protocol === 'https:' && !url.username && !url.password, 'Use an HTTPS profile link.')
    }
    const owner = await db.owner(p.name)
    check(!owner || owner === author, 'That handle is already reserved.')
  } else if (a.type === 'post') {
    only('market', 'yes', 'text', 'proof')
    check(
      typeof a.market === 'string' &&
        /^[234]\/[1-9]\d{0,8}$/.test(a.market) &&
        typeof a.yes === 'boolean' &&
        clean(a.text, 500, true),
      'Choose a market and add your reasoning.',
    )
    const m = await market(a.market)
    check(phase(m, now) === 'Open', 'Predictions close when trading ends.')
    if (a.proof !== undefined) {
      check(clean(a.proof, 180, true))
      const e = await trade(a.proof)
      check(
        e &&
          isFill(e) &&
          e.yes === a.yes &&
          key(e) === a.market &&
          e.address === author &&
          e.time <= now,
        'This fill does not match your wallet and prediction.',
      )
    }
  } else {
    check(clean(a.target, 180, true))
    if (a.type === 'reply') {
      only('target', 'text')
      check(clean(a.text, 400, true))
    } else {
      only('target', 'active')
      check(typeof a.active === 'boolean')
    }
    switch (a.type) {
      case 'challenge':
        check(a.active && a.target === String(weekOf(now)), 'This challenge has ended.')
        break
      case 'join':
        check(categories.includes(a.target))
        break
      case 'follow':
        check(validWallet(a.target) && author !== a.target)
        break
      case 'reply':
      case 'repost':
      case 'like': {
        const target = await db.get(a.target)
        if (!target) check(await trade(a.target), 'Prediction unavailable.')
        else
          check(target.action.type === 'post' || (a.type === 'reply' && target.action.type === 'reply'))
        break
      }
      default:
        throw new Invalid('Unknown action.')
    }
  }
  check(
    await db.append({ author, time: now, action: a, id: nonce }),
    'Already posted or handle unavailable.',
  )
  return { id: nonce }
}
export function serve(getDB: () => Promise<Store>, local = false) {
  return async (req: IncomingMessage & { body?: unknown }, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      if (req.method === 'GET') {
        const cursor = Number(url.searchParams.get('after') ?? 0)
        check(Number.isSafeInteger(cursor) && cursor >= 0)
        res.end(JSON.stringify({ ...(await (await getDB()).list(cursor)), local }))
        return
      }
      check(req.method === 'POST' && req.headers['content-type']?.split(';')[0] === 'application/json')
      const origin = req.headers.origin
      check(
        origin && origin === (local ? 'http://' : 'https://') + req.headers.host,
        'Open Orbit directly to publish.',
      )
      let body = req.body
      if (body === undefined) {
        const parts: Buffer[] = []
        let size = 0
        for await (const b of req) {
          size += b.length
          check(size <= 8192)
          parts.push(b)
        }
        body = Buffer.concat(parts).toString()
      }
      if (typeof body === 'string') body = JSON.parse(body)
      check(body && typeof body === 'object' && JSON.stringify(body).length <= 8192)
      res.end(
        JSON.stringify(
          await publish(
            await getDB(),
            body as Parameters<typeof publish>[1],
            origin,
            Math.floor(Date.now() / 1000),
          ),
        ),
      )
    } catch (e) {
      const invalid = e instanceof Invalid || e instanceof SyntaxError
      res.statusCode = invalid ? 400 : 503
      res.end(
        JSON.stringify({
          error:
            e instanceof Invalid
              ? e.message
              : invalid
                ? 'Malformed request.'
                : 'Social service unavailable. Retry shortly.',
        }),
      )
    }
  }
}
export async function database() {
  const url = process.env.DATABASE_URL
  if (!url) throw Error('Set DATABASE_URL.')
  const postgres = (await import('postgres')).default
  const sql = postgres(url, {
    max: 1,
    prepare: false,
    idle_timeout: 10,
    connect_timeout: 8,
    ssl: 'require',
  })
  return socialStore(async (q, p) => [...(await sql.unsafe(q, p))], false)
}
