import { performance } from './analytics'
import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronRight,
  CircleUserRound,
  Flame,
  Heart,
  MessagesSquare,
  MessageCircle,
  Orbit,
  PenLine,
  Plus,
  Repeat2,
  Search,
  Send,
  Share2,
  Trophy,
  Users,
  Zap,
} from 'lucide-react'
import { useSocial } from './SocialContext'
import { avatars, marketPnl, race, reputation, weekOf, type Profile, type Story } from './social'
import { categories, category, title } from './discovery'
import { explorer, fmt, key, money, phase, route, short, stamp } from './util'
import { Dialog, LinkOut } from './visual'
import { ShareCard } from './ShareCard'
import type { Market } from './model'
const person = (a: string) => '#traders/' + a
const post = (id: string) => '#feed/post/' + id
const palettes = [
  '#a487ff',
  '#4cdeb0',
  '#e593e4',
  '#748dff',
  '#f3b375',
  '#75cfe9',
  '#ff8293',
  '#97d85a',
]
function elapsed(time: number) {
  const gap = Math.max(0, Math.floor(Date.now() / 1000) - time)
  return gap < 60
    ? 'now'
    : gap < 3600
      ? Math.floor(gap / 60) + 'm'
      : gap < 86400
        ? Math.floor(gap / 3600) + 'h'
        : gap < 7 * 86400
          ? Math.floor(gap / 86400) + 'd'
          : stamp(time)
}
export function Face({ address, index }: { address: string; index?: number }) {
  const { n } = useSocial()
  const i = index ?? n.profiles.get(address)?.avatar ?? (address.charCodeAt(4) % 8 || 0)
  return (
    <span
      className="orbitFace"
      style={{ color: palettes[i], transform: 'rotate(' + (i * 38 - 18) + 'deg)' }}
    >
      <Orbit size={24} strokeWidth={1.6} />
    </span>
  )
}
function Person({ address, children }: { address: string; children?: ReactNode }) {
  const { name } = useSocial()
  return (
    <a className="socialPerson" href={person(address)} title={address}>
      <Face address={address} />
      <span>
        <b>{name(address)}</b>
        {children}
      </span>
    </a>
  )
}
function Follow({ address }: { address: string }) {
  const { w, following, toggle, busy, name } = useSocial()
  const active = following.includes(address)
  if (address === w?.address) return null
  return (
    <button
      className="watchBtn"
      aria-label={(active ? 'Unfollow ' : 'Follow ') + name(address)}
      disabled={busy}
      aria-pressed={active}
      onClick={() => toggle(address)}
      title={w ? 'Follow with this wallet' : 'Follow on this device'}
    >
      {active ? <Check size={14} /> : <Plus size={14} />}
      {active ? 'Following' : 'Follow'}
    </button>
  )
}
export function Pulse() {
  const { n, name } = useSocial()
  const used = new Set<string>()
  const items = n.feed
    .filter(({ story }) => {
      if (used.has(story.market)) return false
      used.add(story.market)
      return n.markets.has(story.market)
    })
    .slice(0, 3)
  if (!items.length) return null
  return (
    <div className="wrap pulse">
      <a href="#feed" className="pulseLabel">
        <Zap size={16} fill="currentColor" /> Trader feed <ArrowUpRight size={15} />
      </a>
      {items.map(({ story: a }) => (
        <a href={post(a.id)} key={a.id} title={title(n.markets.get(a.market)!)}>
          <Face address={a.author} />
          <span>{name(a.author)}</span>
          <b className={a.yes ? 'green' : 'red'}>
            {a.yes ? 'Yes' : 'No'} {a.trade && money(a.trade.amount)}
          </b>
          <small>{elapsed(a.time)}</small>
        </a>
      ))}
    </div>
  )
}
function ProfileEditor({ close }: { close: () => void }) {
  const { n, w, publish, busy, notice } = useSocial()
  const [data, set] = useState<Profile>(
    n.profiles.get(w!.address) ?? { name: '', avatar: 0, bio: '', link: '' },
  )
  return (
    <Dialog title="Edit profile" close={close} locked={busy}>
      <form
        className="socialForm"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await publish({ type: 'profile', profile: data })) close()
        }}
      >
        <div className="facePicker">
          {avatars.map((label, i) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              aria-pressed={data.avatar === i}
              onClick={() => set({ ...data, avatar: i })}
            >
              <Face address={w!.address} index={i} />
            </button>
          ))}
        </div>
        <label>
          Username
          <input
            value={data.name}
            placeholder="your_handle"
            required
            minLength={3}
            maxLength={22}
            pattern="[a-z0-9_]{3,22}"
            title="3–22 lowercase letters, digits or underscores"
            onChange={(e) => set({ ...data, name: e.target.value.toLowerCase() })}
          />
        </label>
        <label>
          Bio
          <textarea
            maxLength={180}
            value={data.bio}
            onChange={(e) => set({ ...data, bio: e.target.value })}
          />
        </label>
        <label>
          Website or social profile
          <input
            type="url"
            maxLength={180}
            value={data.link}
            placeholder="https://"
            onChange={(e) => set({ ...data, link: e.target.value })}
          />
        </label>
        <small>
          Your profile and follows are public. Previous handles stay reserved to this wallet.
        </small>
        {notice && <p role="alert">{notice}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Signing…' : 'Save profile'}
        </button>
      </form>
    </Dialog>
  )
}
export function ProfileSocial({ address, t }: { address: string; t: number }) {
  const { n, w } = useSocial()
  const [edit, show] = useState(false)
  const [list, view] = useState('')
  const p = n.profiles.get(address),
    r = reputation(n, address, t)
  const followers = n.members('follow', address)
  const following = n.edges.flatMap((e) =>
    e.author === address && e.action.type === 'follow' ? [e.action.target] : [],
  )
  const posts = n.feed.filter((f) => f.story.author === address && f.story.text && !f.by)
  return (
    <div className="profileSocial">
      {p && (
        <>
          <p>{p.bio}</p>
          {p.link && <LinkOut href={p.link}>{new URL(p.link).hostname}</LinkOut>}
        </>
      )}
      <div className="socialTools">
        <button onClick={() => view('Followers')}>{followers.length} followers</button>
        <button onClick={() => view('Following')}>{following.length} following</button>
        <a href={'#feed/user/' + address}>
          {posts.length} predictions <ChevronRight size={14} />
        </a>
        {address === w?.address && (
          <button className="ghost" onClick={() => show(true)}>
            <PenLine size={14} /> Edit profile
          </button>
        )}
      </div>
      <div className="socialTools badges">
        <span>
          <Flame size={15} /> {r.streak} win streak · best {r.best}
        </span>
        {r.badges.map((b) => (
          <span key={b}>
            <BadgeCheck size={15} />
            {b}
          </span>
        ))}
      </div>
      {r.byTopic.size > 0 && (
        <details>
          <summary>Category accuracy & consistency</summary>
          <p>
            {r.consistency}% of {r.weeks} scored weeks had more wins than losses. A specialist badge
            needs at least five scored calls and 70% accuracy in one category.
          </p>
          {[...r.byTopic].map(([topic, v]) => (
            <div className="line stat" key={topic}>
              <span>{topic}</span>
              <b>
                {v.wins} / {v.total} correct
              </b>
            </div>
          ))}
        </details>
      )}
      {edit && <ProfileEditor close={() => show(false)} />}
      {list && (
        <Dialog title={list} close={() => view('')}>
          {(list === 'Followers' ? followers : following).map((a) => (
            <div className="line socialRow" key={a}>
              <Person address={a} />
              <Follow address={a} />
            </div>
          ))}
          {!(list === 'Followers' ? followers : following).length && <p>No public connections yet.</p>}
        </Dialog>
      )}
    </div>
  )
}
export function MyProfile() {
  const { login } = useSocial()
  return (
    <div className="wrap subpage empty">
      <CircleUserRound size={38} />
      <h2>Your forecasting profile</h2>
      <p>Connect a wallet to post predictions and track your record.</p>
      <button onClick={login} className="primary">
        Connect wallet
      </button>
    </div>
  )
}
function Composer({ markets, initial }: { markets: Market[]; initial?: string }) {
  const { n, w, login, publish, busy } = useSocial()
  const [expanded, open] = useState(!!initial),
    [text, write] = useState(''),
    [selected, pick] = useState(initial || ''),
    [yes, side] = useState(true),
    [proof, attach] = useState('')
  const m = selected ? markets.find((m) => key(m) === selected) : markets[0]
  function compose() {
    if (!w) {
      login()
      return
    }
    if (!expanded || !m) {
      pick(m ? key(m) : '')
      attach('')
    }
    open(!expanded)
  }
  const fills =
    w && m
      ? [...n.stories.values()].filter(
          (a) =>
            a.author === w.address && a.id.startsWith('tx-') && a.market === key(m) && a.yes === yes,
        )
      : []
  const valid = fills.some((a) => a.id === proof)
  return (
    <section className="socialPanel composer">
      <div className="line">
        {w ? <Face address={w.address} /> : <CircleUserRound className="anon" size={32} />}
        <button className="writeInvite" onClick={compose}>
          What’s your prediction?
        </button>
        <button className="ghost" aria-label="Write prediction" onClick={compose}>
          <PenLine size={16} />
        </button>
      </div>
      {expanded &&
        w &&
        (m ? (
          <form
            className="socialForm"
            onSubmit={async (e) => {
              e.preventDefault()
              const id = await publish({
                type: 'post',
                market: key(m),
                text: text.trim(),
                yes,
                ...(valid ? { proof } : {}),
              })
              if (id) {
                write('')
                open(false)
                location.hash = post(id)
              }
            }}
          >
            <label>
              Market
              <select
                aria-label="Prediction market"
                value={key(m)}
                onChange={(e) => {
                  pick(e.target.value)
                  attach('')
                }}
              >
                {markets.map((x) => (
                  <option value={key(x)} key={key(x)}>
                    {title(x)}
                  </option>
                ))}
              </select>
            </label>
            <div className="labSides">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  aria-pressed={yes === v}
                  onClick={() => {
                    side(v)
                    attach('')
                  }}
                >
                  {v ? 'Yes' : 'No'} · {fmt(v ? m.yesPct : 100 - m.yesPct)}%
                </button>
              ))}
            </div>
            <textarea
              required
              aria-label="Reasoning"
              placeholder="What makes you think so?"
              maxLength={500}
              value={text}
              onChange={(e) => write(e.target.value)}
            />
            {fills.length > 0 && (
              <label>
                Attach a trade
                <select value={valid ? proof : ''} onChange={(e) => attach(e.target.value)}>
                  <option value="">Opinion only</option>
                  {fills.map((a) => (
                    <option key={a.id} value={a.id}>
                      {money(a.trade!.amount)} · {stamp(a.time)} · {a.trade!.hash.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="line">
              <small>Public · Wallet signed · {text.length}/500</small>
              <button className="primary" disabled={busy || !text.trim()}>
                <Send size={15} /> Publish
              </button>
            </div>
          </form>
        ) : (
          <p>{selected ? 'Trading has closed for this market.' : 'No markets open in this group.'}</p>
        ))}
    </section>
  )
}
function Replies({ id }: { id: string }) {
  const { n, w, publish, busy, login, name } = useSocial()
  const [target, reply] = useState(id),
    [text, set] = useState('')
  const entries = useMemo(() => {
    const rows: { event: (typeof n.events)[number]; depth: number; parent: string }[] = []
    const stack = (n.replies.get(id) ?? []).map((event) => ({ event, depth: 0, parent: '' })).reverse()
    while (stack.length) {
      const r = stack.pop()!
      rows.push(r)
      for (const e of [...(n.replies.get(r.event.id) ?? [])].reverse())
        stack.push({ event: e, depth: r.depth + 1, parent: r.event.author })
    }
    return rows
  }, [id, n])
  return (
    <div className="socialReplies">
      {entries.map(({ event: e, depth, parent }) => (
        <div className="replyLine" style={{ marginLeft: Math.min(3, depth) * 14 }} key={e.id}>
          <div className="line">
            <a href={person(e.author)}>{name(e.author)}</a>
            <small>{elapsed(e.time)}</small>
          </div>
          <p>
            {parent && <small>↳ {name(parent)} </small>}
            {e.action.type === 'reply' && e.action.text}
          </p>
          <button onClick={() => (w ? reply(e.id) : login())}>Reply</button>
        </div>
      ))}
      {target !== id && (
        <button onClick={() => reply(id)}>
          Replying to {name(entries.find((x) => x.event.id === target)!.event.author)} · Cancel
        </button>
      )}
      {w ? (
        <form
          className="replyBox"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await publish({ type: 'reply', target, text: text.trim() })) {
              set('')
              reply(id)
            }
          }}
        >
          <input
            maxLength={400}
            aria-label="Your reply"
            placeholder="Write a reply…"
            value={text}
            onChange={(e) => set(e.target.value)}
          />
          <button aria-label="Send reply" disabled={busy || !text.trim()}>
            <Send size={18} />
          </button>
        </form>
      ) : (
        <button className="ghost" onClick={login}>
          Connect to reply
        </button>
      )}
    </div>
  )
}
function Prediction({
  story: a,
  by,
  detail,
  t,
}: {
  story: Story
  by: string
  detail: boolean
  t: number
}) {
  const { n, w, publish, name, busy } = useSocial()
  const [thread, show] = useState(detail),
    [share, send] = useState(false)
  const m = n.markets.get(a.market)
  if (!m) return null
  const e = a.trade,
    side = a.yes ? 'Yes' : 'No',
    open = phase(m, t) === 'Open'
  const pnl = marketPnl(n, a.author, m)
  const liked = n.has('like', a.id, w?.address),
    boosted = n.has('repost', a.id, w?.address)
  const price = e?.face ? (100 * e.amount) / e.face : null
  const stats = performance(n.history, a.author, t)
  return (
    <article className="socialPanel prediction">
      {by && (
        <a href={person(by)} className="reposter">
          <Repeat2 size={15} /> {name(by)} reposted
        </a>
      )}
      <div className="line">
        <Person address={a.author}>
          <small>
            {stats.accuracy == null
              ? 'Testnet trader'
              : fmt(stats.accuracy, 0) + '% correct · ' + stats.scored + ' scored'}
          </small>
        </Person>
        <Follow address={a.author} />
      </div>
      <div className="postStamp">
        <a href={post(a.id)} title={stamp(a.time)}>
          {elapsed(a.time)}
        </a>{' '}
        · <a href={'#feed/group/' + category(m)}>{category(m)}</a> ·{' '}
        {a.text ? 'Signed prediction' : 'On-chain trade'}
      </div>
      {a.text && <p className="reason">{a.text}</p>}
      <div className="marketInset">
        <a className="callQuestion" href={route(m)}>
          {title(m)}
          <ArrowUpRight size={17} />
        </a>
        <div className="callMeta">
          <b className={a.yes ? 'green' : 'red'}>
            {side.toUpperCase()}
            {e ? ' · ' + money(e.amount) : ''}
          </b>
          {e && (
            <a
              href={explorer('tx', e.hash)}
              target="_blank"
              rel="noreferrer"
              title="View Stellar Testnet transaction"
            >
              <BadgeCheck size={15} /> Verified fill <ArrowUpRight size={13} />
            </a>
          )}
        </div>
        {e && (
          <div className="callNumbers">
            <span>
              Entry cost<b>{fmt(price!, 2)}%</b>
            </span>
            <span>
              Initial payout if correct<b>{money(e.face!)}</b>
            </span>
            <span>
              Outcome<b>{m.invalid ? 'Void' : (m.result?.toUpperCase() ?? phase(m, t))}</b>
            </span>
          </div>
        )}
        {!e && (
          <small>{m.result ? 'Result · ' + m.result.toUpperCase() : phase(m, t)} · Opinion only</small>
        )}
        {open && (
          <div className="predictLinks">
            <a href={route(m) + '/yes'}>
              Predict Yes <strong>{fmt(m.yesPct)}%</strong>
            </a>
            <a href={route(m) + '/no'}>
              Predict No <strong>{fmt(100 - m.yesPct)}%</strong>
            </a>
          </div>
        )}
      </div>
      {e && (
        <details className="proofDetails" open={detail || undefined}>
          <summary>Proof of prediction</summary>
          <p>
            Filled {stamp(e.time)} · {short(e.address)}. Entry cost is the stake divided by the initial
            winning payout. This fill may have since been sold or hedged.
          </p>
          {a.text && <p>Reasoning published separately at {stamp(a.time)}.</p>}
          <p>
            Realized P&amp;L across this market · {pnl == null ? 'No reconciled result' : money(pnl)}
          </p>
          <a href={route(m) + '/receipt/' + e.address}>View payout receipt ↗</a>
        </details>
      )}
      <div className="socialTools actions">
        <button
          disabled={busy}
          aria-label="Like"
          aria-pressed={liked}
          onClick={() => publish({ type: 'like', target: a.id, active: !liked })}
        >
          <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
          {n.members('like', a.id).length}
        </button>
        <button aria-label="Replies" aria-expanded={thread} onClick={() => show(!thread)}>
          <MessageCircle size={17} />
          {n.replies.get(a.id)?.length ?? 0}
        </button>
        <button
          aria-label="Repost"
          disabled={busy}
          aria-pressed={boosted}
          onClick={() => publish({ type: 'repost', target: a.id, active: !boosted })}
        >
          <Repeat2 size={18} />
          {n.members('repost', a.id).length}
        </button>
        <button aria-label="Share prediction" onClick={() => send(true)}>
          <Share2 size={16} /> Share
        </button>
      </div>
      {thread && <Replies id={a.id} />}
      {share && <ShareCard story={a} close={() => send(false)} />}
    </article>
  )
}
function Challenge({ t, full = false }: { t: number; full?: boolean }) {
  const { n, w, publish, busy } = useSocial()
  const week = weekOf(t),
    rows = race(n, week),
    joined = n.has('challenge', String(week), w?.address)
  const [previous, set] = useState(false)
  const leaderboard = previous ? race(n, week - 604800) : rows
  const eligible = [...n.markets.values()].filter(
    (m) => m.version >= 2 && phase(m, t) === 'Open' && m.closes <= week + 604800,
  )
  return (
    <section className="socialPanel challenge">
      <div className="line">
        <h3>
          <Trophy size={18} /> Weekly challenge
        </h3>
        <small>{rows.length} joined</small>
      </div>
      <p>
        Pick the winners before Sunday ends. Earn one point per correct call and lose one for a miss.
      </p>
      <div className="line">
        <button
          className="primary"
          disabled={joined || busy}
          onClick={() => publish({ type: 'challenge', target: String(week), active: true })}
        >
          {joined ? 'Joined ✓' : 'Join challenge'}
        </button>
        {!full && (
          <a href="#feed/challenge">
            Standings <ChevronRight size={14} />
          </a>
        )}
      </div>
      {full && (
        <>
          <p>
            Monday to Sunday UTC. Your first signed post per eligible market after joining counts.
            Results can update after the week ends. Voids score zero. No prizes or entry fee.
          </p>
          <div className="socialTools">
            <button aria-pressed={!previous} onClick={() => set(false)}>
              This week
            </button>
            <button aria-pressed={previous} onClick={() => set(true)}>
              Last week
            </button>
          </div>
          {leaderboard.map((p, i) => (
            <div className="line socialRow" key={p.address}>
              <span>#{i + 1}</span>
              <Person address={p.address}>
                <small>
                  {p.hits} correct · {p.misses} missed · {p.pending} pending
                </small>
              </Person>
              <b>{p.points} pts</b>
            </div>
          ))}
          {!leaderboard.length && <p>No entries this week.</p>}
          {!previous && (
            <>
              <h3>Eligible markets</h3>
              {eligible.map((m) => (
                <a key={key(m)} className="challengeMarket" href={'#feed/write/' + key(m)}>
                  {title(m)} <PenLine size={15} />
                </a>
              ))}
              {!eligible.length && <p>No open markets close this week.</p>}
            </>
          )}
        </>
      )}
    </section>
  )
}
export function SocialInbox({ close }: { close?: () => void }) {
  const { notes, unread, isUnread, markRead, name, w } = useSocial()
  const [limit, show] = useState(6)
  if (!w) return null
  return (
    <section className="socialInbox">
      <div className="line">
        <h3>Notifications</h3>
        {!!unread && <button onClick={markRead}>Mark all read</button>}
      </div>
      {!notes.length && <p>New follows, replies, trades and results will appear here.</p>}
      {notes.slice(0, limit).map((e) => (
        <a key={e.id} onClick={close} className={isUnread(e) ? 'fresh' : ''} href={e.href}>
          <span>
            {e.actor && <b>{name(e.actor)} </b>}
            {e.label}
          </span>
          <small>{elapsed(e.time)}</small>
        </a>
      ))}
      {notes.length > limit && <button onClick={() => show(limit + 10)}>Show more</button>}
    </section>
  )
}
export function MarketSocial({ m }: { m: Market }) {
  const { n } = useSocial()
  const count = n.feed.filter((x) => x.story.market === key(m) && !x.by).length
  return m.version >= 2 ? (
    <a className="marketSocial" href={'#feed/write/' + key(m)}>
      <MessagesSquare size={17} /> Predictions & trades · {count} <ArrowRight size={16} />
    </a>
  ) : null
}
export function Feed({ path, t }: { path: string; t: number }) {
  const { n, w, login, name, offline, refresh, following, publish, busy } = useSocial()
  const [, view, slug = '', marketId] = path.split('/')
  const [tab, select] = useState('Latest'),
    [search, find] = useState(''),
    [limit, more] = useState(8)
  const group = view === 'group' && categories.includes(slug) ? slug : ''
  const market = view === 'write' ? slug + '/' + marketId : ''
  const detail = view === 'post'
  const all = [...n.markets.values()]
  const available = all.filter(
    (m) =>
      m.version >= 2 &&
      phase(m, t) === 'Open' &&
      (!group || category(m) === group) &&
      (!market || key(m) === market),
  )
  const writers = [...new Set([...n.profiles.keys(), ...n.feed.map((f) => f.story.author)])]
  const people = writers
    .filter(
      (a) =>
        a !== w?.address &&
        (!search ||
          name(a).toLowerCase().includes(search.toLowerCase()) ||
          a.toLowerCase().includes(search.toLowerCase())),
    )
    .slice(0, 5)
  const feed = n.feed.filter(({ story: a, by }) => {
    const m = n.markets.get(a.market)
    if (!m) return false
    if (detail) return !by && a.id === slug
    if (group && category(m) !== group) return false
    if (view === 'user' && (a.author !== slug || by || !a.text)) return false
    if (market && a.market !== market) return false
    if (tab === 'Following' && !following.includes(by || a.author)) return false
    if (tab === 'Joined' && !n.has('join', category(m), w?.address)) return false
    if (tab === 'Posts' && !a.text) return false
    return [a.text, title(m), name(a.author), a.author]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase().trim())
  })
  const joined = n.has('join', group, w?.address)
  return (
    <div className="wrap feedPage">
      <div className="line socialTitle">
        <div>
          {view && (
            <a className="backFeed" href="#feed">
              <ArrowLeft size={15} /> Trader feed
            </a>
          )}
          <h1>
            {group ||
              (detail
                ? 'Prediction'
                : view === 'challenge'
                  ? 'Challenges'
                  : view === 'user' && slug
                    ? name(slug)
                    : market
                      ? 'Market feed'
                      : 'Trader feed')}
          </h1>
        </div>
        {group ? (
          <button
            className="ghost"
            disabled={busy}
            onClick={() => publish({ type: 'join', target: group, active: !joined })}
          >
            {joined ? 'Leave group' : 'Join group'}
          </button>
        ) : (
          <a className="ghost" href="#activity">
            <Zap size={15} /> Activity
          </a>
        )}
      </div>
      {offline && (
        <button className="retrySocial" onClick={() => refresh()}>
          Social updates unavailable · Retry
        </button>
      )}
      <div className="feedLayout">
        <div className="socialStack feedMain">
          {view === 'challenge' ? (
            <Challenge t={t} full />
          ) : (
            <>
              {!detail && view !== 'user' && (!market || available.length > 0) && (
                <Composer markets={available} initial={market} />
              )}
              {!detail && (
                <>
                  <div className="feedFilter">
                    <div className="socialTools">
                      {['Latest', 'Posts', 'Following', 'Joined'].map((v) => (
                        <button
                          key={v}
                          aria-pressed={v === tab}
                          onClick={() => {
                            select(v)
                            more(8)
                          }}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    <label className="socialSearch">
                      <Search size={15} />
                      <input
                        type="search"
                        value={search}
                        placeholder="Search feed"
                        aria-label="Search feed"
                        onChange={(e) => {
                          find(e.target.value)
                          more(8)
                        }}
                      />
                    </label>
                  </div>
                  <div className="mobileGroups">
                    <a href="#feed/challenge">
                      <Trophy size={14} /> Challenge
                    </a>
                    {categories.map((c) => (
                      <a key={c} href={'#feed/group/' + c}>
                        {c}
                      </a>
                    ))}
                  </div>
                </>
              )}
              {feed.slice(0, limit).map(({ story, by }) => (
                <Prediction key={story.id + by} {...{ story, by, detail, t }} />
              ))}
              {!feed.length && (
                <section className="socialPanel feedBlank">
                  <MessagesSquare size={30} />
                  <h3>
                    {detail
                      ? 'Prediction unavailable'
                      : tab === 'Following'
                        ? 'Follow traders to build your feed'
                        : tab === 'Joined'
                          ? 'Join a community to see its calls'
                          : 'No predictions here yet'}
                  </h3>
                  {tab === 'Joined' && !w ? (
                    <button className="ghost" onClick={login}>
                      Connect wallet
                    </button>
                  ) : (
                    <a className="ghost" href={view ? '#feed' : '#traders'}>
                      {view ? 'All predictions' : 'Find traders'}
                    </a>
                  )}
                </section>
              )}
              {feed.length > limit && (
                <button className="ghost" onClick={() => more(limit + 10)}>
                  Show more
                </button>
              )}
            </>
          )}
        </div>
        <aside className="socialStack socialSide">
          {view !== 'challenge' && <Challenge t={t} />}
          <section className="socialPanel">
            <h3>
              <Users size={17} /> Communities
            </h3>
            {categories.map((c, i) => (
              <a className="groupLink" href={'#feed/group/' + c} key={c}>
                <i style={{ background: palettes[i] }} />
                {c}
                <small>
                  {n.has('join', c, w?.address) ? 'Joined' : n.members('join', c).length + ' members'}
                </small>
                <ChevronRight size={15} />
              </a>
            ))}
          </section>
          <section className="socialPanel">
            <h3>Discover traders</h3>
            {people.map((a) => (
              <div className="line socialRow" key={a}>
                <Person address={a} />
                <Follow address={a} />
              </div>
            ))}
            <a className="backFeed" href="#traders">
              Leaderboard <ArrowUpRight size={15} />
            </a>
          </section>
          <p className="socialFoot">
            Stellar Testnet · Includes demo trades.{' '}
            {w ? 'Follows are public.' : 'Guest follows stay on this device.'}
          </p>
        </aside>
      </div>
    </div>
  )
}
