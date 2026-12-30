import { useSocial } from './SocialContext'
import { ProfileSocial, Face } from './Social'
import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Plus, Search, Users } from 'lucide-react'
import type { Snapshot, Wallet } from './model'
import { ActivityList, Accuracy, Method, Pnl, traderLink, useFollowing, walletAddress } from './History'
import {
  analyze,
  creatorRecord,
  leaders,
  performance,
  type Metric,
  type Performance,
  type Period,
} from './analytics'
import { xlm } from './replay'
import { CopyButton, LinkOut } from './visual'
import { displayAct, explorer, fmt, key, money, phase, route, short, stamp } from './util'
import './people.css'

type Props = { s: Snapshot; t: number; w: Wallet | null; address?: string }
type Follow = ReturnType<typeof useFollowing>
type Identity = { address: string; w: Wallet | null; follow: Follow }
const intervals = ['Week', 'Month', 'All time'] as const
const metrics = ['Volume', 'Realized P&L', 'Accuracy'] as const

// Pixel marks are derived directly from the address, with no remote avatar service.
function WalletMark({ address }: { address: string }) {
  const { n } = useSocial()
  if (n.profiles.has(address)) return <Face address={address} />
  const colors = ['#75e0bc', '#e6b89b', '#b1b8eb', '#9fd8df', '#bdd698']
  const tone = colors[address.charCodeAt(8) % colors.length]
  return (
    <svg
      className="walletMark"
      viewBox="-1 -1 7 7"
      aria-hidden="true"
      style={{ color: tone, background: tone + '16' }}
    >
      {Array.from({ length: 25 }, (_, i) => {
        const x = i % 5,
          y = Math.floor(i / 5)
        if (address.charCodeAt(3 + y * 3 + Math.min(x, 4 - x)) % 2 === 0) return null
        return <rect key={i} x={x} y={y} width=".92" height=".92" rx=".16" fill="currentColor" />
      })}
    </svg>
  )
}

function FollowButton({ address, follow, w }: Identity) {
  const active = follow.following.includes(address)
  if (w?.address === address && !active)
    return (
      <a className="followOwn" href="#portfolio">
        You <ArrowUpRight size={14} />
      </a>
    )
  return (
    <button
      className="followBtn"
      aria-label={(active ? 'Unfollow ' : 'Follow ') + short(address)}
      aria-pressed={active}
      title={active ? 'Unfollow ' + short(address) : 'Follow ' + short(address)}
      onClick={() => follow.toggle(address)}
    >
      {active ? <Check size={14} /> : <Plus size={14} />}
      {active ? 'Following' : 'Follow'}
    </button>
  )
}

function IdentityLink({ address }: { address: string }) {
  const { name } = useSocial()
  return (
    <a className="identityLink" href={traderLink(address)}>
      <WalletMark address={address} />
      <span>{name(address)}</span>
    </a>
  )
}

export function CreatorReputation({ s, t, address }: { s: Snapshot; t: number; address: string }) {
  const record = creatorRecord(s, address, t)
  if (!record.markets.length) return null
  return (
    <a className="creatorRecord" href={traderLink(address)}>
      <span>
        Creator record <ArrowUpRight size={14} />
      </span>
      <span>
        {record.resolved} resolved · {record.invalid} invalid · {record.expired} timed out ·{' '}
        {record.pending} pending
        {record.challenged > 0 && ' · ' + record.challenged + ' challenged'}
      </span>
    </a>
  )
}

function PeriodPicker({ period, change }: { period: Period; change: (value: Period) => void }) {
  return (
    <div className="periodPicker" role="group" aria-label="Performance period">
      {intervals.map((i) => (
        <button key={i} aria-pressed={period === i} onClick={() => change(i)}>
          {i}
        </button>
      ))}
    </div>
  )
}

function Realizations({ s, row }: { s: Snapshot; row: Performance }) {
  const [limit, setLimit] = useState(8)
  const byId = useMemo(() => new Map(s.markets.map((m) => [key(m), m])), [s.markets])
  if (!row.realized.length) return <div className="noevents">No realized outcomes for this period.</div>
  return (
    <div className="peopleResults">
      {row.realized.slice(0, limit).map(({ event, pnl }, i) => {
        const m = byId.get(key(event))!
        return (
          <div className="peopleResult" key={event.hash + i}>
            <div>
              <a href={route(m)}>{m.question}</a>
              <small>
                {stamp(event.time)} · {displayAct(event)}
              </small>
            </div>
            <Pnl value={xlm(pnl!)} />
            <LinkOut href={explorer('tx', event.hash)}>Receipt</LinkOut>
          </div>
        )
      })}
      {row.realized.length > limit && (
        <button className="ghost more" onClick={() => setLimit((v) => v + 8)}>
          Show more
        </button>
      )}
    </div>
  )
}
function Profile({ s, t, address, w, follow }: Props & Identity) {
  const [period, change] = useState<Period>('All time')
  const [tab, select] = useState('Activity')
  const [limit, show] = useState(8)
  const history = useMemo(() => analyze(s), [s])
  const record = creatorRecord(s, address, t)
  const stats = performance(history, address, t, period)
  const events = s.activity.filter((a) => a.address === address)
  const { name } = useSocial()
  const own = w?.address === address
  return (
    <div className="wrap subpage people">
      <div className="line peopleTop">
        <a className="plain" href="#traders">
          <ArrowLeft size={16} />
          Traders
        </a>
        <CopyButton
          text={location.origin + location.pathname + traderLink(address)}
          label="Share profile"
        />
      </div>
      <div className="line peopleHeading">
        <div className="profileId">
          <WalletMark address={address} />
          <div>
            <h1>{name(address)}</h1>
            <LinkOut href={explorer('account', address)}>View wallet</LinkOut>
          </div>
        </div>
        <FollowButton {...{ address, w, follow }} />
      </div>
      <ProfileSocial address={address} t={t} />
      <section className="panel peopleSummary">
        <div className="line">
          <h3>{own ? 'Your performance' : 'Trading performance'}</h3>
          <PeriodPicker {...{ period, change }} />
        </div>
        <div className="dataGrid">
          <div>
            <small>Realized P&amp;L</small>
            <strong>
              <Pnl value={stats.pnl} />
            </strong>
          </div>
          <div>
            <small>Accuracy</small>
            <strong>
              <Accuracy stats={stats} />
            </strong>
          </div>
          <div>
            <small>Trading volume</small>
            <strong>{stats.trades ? money(stats.volume) : '—'}</strong>
          </div>
          <div>
            <small>Trades</small>
            <strong>{fmt(stats.trades)}</strong>
          </div>
        </div>
        <Method missing={history.missing} />
        {stats.realized.length > 0 && (
          <details className="profitDetail">
            <summary>Realized outcomes ({stats.realized.length})</summary>
            <Realizations s={s} row={stats} key={period} />
          </details>
        )}
      </section>
      {record.markets.length > 0 && (
        <section className="panel peopleSummary">
          <div className="line">
            <h3>Creator record</h3>
            <small>
              {record.challenged} of {record.markets.length} challenged
            </small>
          </div>
          <div className="dataGrid">
            <div>
              <small>Resolved</small>
              <strong>{record.resolved}</strong>
            </div>
            <div>
              <small>Invalid</small>
              <strong>{record.invalid}</strong>
            </div>
            <div>
              <small>Timed out</small>
              <strong>{record.expired}</strong>
            </div>
            <div>
              <small>Pending</small>
              <strong>{record.pending}</strong>
            </div>
          </div>
        </section>
      )}
      <section className="panel peopleStream">
        <div className="line">
          {record.markets.length ? (
            <div className="peopleTabs">
              {['Activity', 'Markets created'].map((v) => (
                <button aria-pressed={tab === v} key={v} onClick={() => select(v)}>
                  {v}
                </button>
              ))}
            </div>
          ) : (
            <h3>Wallet activity</h3>
          )}
          <small>All time</small>
        </div>
        {tab === 'Activity' ? (
          <ActivityList s={s} items={events} />
        ) : (
          <>
            {[...record.markets]
              .sort((a, b) => b.opens - a.opens)
              .slice(0, limit)
              .map((m) => (
                <a className="createdMarket" href={route(m)} key={key(m)}>
                  <span>{m.question}</span>
                  <small>
                    {m.invalid ? 'Invalid' : m.result ? m.result.toUpperCase() : phase(m, t)}
                  </small>
                  <ArrowRight size={16} />
                </a>
              ))}
            {record.markets.length > limit && (
              <button className="ghost more" onClick={() => show(limit + 8)}>
                Show more
              </button>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function Board({ s, t, w, follow }: Props & { follow: Follow }) {
  const [period, change] = useState<Period>('All time')
  const [metric, sort] = useState<Metric>('Realized P&L')
  const [tab, select] = useState('Leaderboard')
  const [search, setSearch] = useState('')
  const [limit, show] = useState(15)
  const history = useMemo(() => analyze(s), [s])
  const rows = leaders(history, t, period, metric)
  const { name, n } = useSocial()
  const query = search.trim().toUpperCase()
  const list = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.address.includes(query) || name(row.address).toUpperCase().includes(query))
  const unranked = query
    ? [...n.profiles.keys()].filter(
        (address) =>
          (name(address).toUpperCase().includes(query) || address.includes(query)) &&
          !list.some(({ row }) => row.address === address),
      )
    : []
  const watched = new Set(follow.following)
  const events = s.activity.filter((a) => watched.has(a.address))
  return (
    <div className="wrap subpage people">
      <div className="line peopleHeading">
        <h1>Traders</h1>
        {w && (
          <a href={traderLink(w.address)} className="ghost">
            My profile <ArrowUpRight size={15} />
          </a>
        )}
      </div>
      <div className="line peopleToolbar">
        <div className="peopleTabs">
          {['Leaderboard', 'Following'].map((v) => (
            <button key={v} aria-pressed={tab === v} onClick={() => select(v)}>
              {v}
              {v === 'Following' && follow.following.length > 0 && (
                <span>{follow.following.length}</span>
              )}
            </button>
          ))}
        </div>
        {tab === 'Leaderboard' && (
          <form
            className="walletSearch"
            onSubmit={(e) => {
              e.preventDefault()
              if (walletAddress(query)) location.hash = traderLink(query)
              else if (list.length + unranked.length === 1)
                location.hash = traderLink(list[0]?.row.address ?? unranked[0])
            }}
          >
            <Search size={16} />
            <input
              type="search"
              value={search}
              aria-label="Find wallet or handle"
              placeholder="Find wallet or handle"
              onChange={(e) => setSearch(e.target.value)}
            />
            {walletAddress(query) && (
              <button aria-label="View profile">
                <ArrowRight size={16} />
              </button>
            )}
          </form>
        )}
      </div>
      {tab === 'Leaderboard' ? (
        <section className="panel leaderBoard">
          <div className="line boardOptions">
            <div className="row">
              <label htmlFor="metric">Rank by</label>
              <select id="metric" value={metric} onChange={(e) => sort(e.target.value as Metric)}>
                {metrics.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </div>
            <PeriodPicker {...{ period, change }} />
          </div>
          <div className="rankLine rankHeader">
            <span>#</span>
            <span>Wallet</span>
            <span>Volume</span>
            <span>Trades</span>
            <span>Realized P&amp;L</span>
            <span>Accuracy</span>
            <span />
          </div>
          {list.slice(0, limit).map(({ row, index }) => {
            const { address } = row
            const ranked =
              metric === 'Volume'
                ? row.trades > 0
                : metric === 'Accuracy'
                  ? row.accuracy !== null
                  : row.pnl !== null
            return (
              <div className="rankLine" key={address}>
                <span className="rankNumber">{ranked ? index + 1 : '—'}</span>
                <IdentityLink address={address} />
                <span className="rankVolume">
                  <small>Volume</small>
                  {row.trades ? money(row.volume) : '—'}
                </span>
                <span className="rankTrades">{fmt(row.trades)}</span>
                <span className="rankPnl">
                  <small>Realized P&amp;L</small>
                  <Pnl value={row.pnl} />
                </span>
                <span className="rankAccuracy">
                  <small>Accuracy</small>
                  <Accuracy stats={row} />
                </span>
                <FollowButton {...{ address, w, follow }} />
              </div>
            )
          })}
          {unranked.slice(0, limit).map((address) => (
            <div className="line socialRow" key={address}>
              <IdentityLink address={address} />
              <small>Unranked</small>
              <FollowButton {...{ address, w, follow }} />
            </div>
          ))}
          {!list.length && !unranked.length && (
            <div className="noevents">
              {walletAddress(query) ? (
                <a href={traderLink(query)} className="green">
                  Open wallet profile <ArrowUpRight size={15} />
                </a>
              ) : query ? (
                'No matching traders'
              ) : (
                'No verified trades in this period.'
              )}
            </div>
          )}
          {list.length > limit && (
            <button className="ghost more" onClick={() => show((v) => v + 15)}>
              Show more
            </button>
          )}
          <Method missing={history.missing} />
        </section>
      ) : follow.following.length ? (
        <>
          <section className="panel followingList">
            <div className="line">
              <h3>Following</h3>
              <small>{w ? 'Public wallet follows' : 'Saved on this device'}</small>
            </div>
            {follow.following.map((address) => (
              <div className="line" key={address}>
                <IdentityLink address={address} />
                <FollowButton {...{ address, w, follow }} />
              </div>
            ))}
          </section>
          <section className="panel">
            <h3>Recent activity</h3>
            <ActivityList s={s} items={events} />
          </section>
        </>
      ) : (
        <section className="panel peopleBlank">
          <Users size={28} />
          <h3>Follow a trader</h3>
          <p>See calls and activity from people you follow.</p>
          <button className="ghost" onClick={() => select('Leaderboard')}>
            Find traders <ArrowRight size={16} />
          </button>
        </section>
      )}
    </div>
  )
}

export function People(props: Props) {
  const follow = useFollowing()
  const address = props.address
  if (address && !walletAddress(address))
    return (
      <div className="wrap subpage people">
        <section className="panel peopleBlank">
          <h3>Wallet address unavailable</h3>
          <a className="ghost" href="#traders">
            View traders
          </a>
        </section>
      </div>
    )
  return address ? (
    <Profile key={address} {...props} address={address} follow={follow} />
  ) : (
    <Board {...props} follow={follow} />
  )
}
