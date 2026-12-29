import { useEffect, useMemo, useState } from 'react'
import type { Wallet, Snapshot, Market, Activity, Position } from './model'
import { ArrowRight, ArrowUpRight, Wallet as WalletIcon, Users } from 'lucide-react'
import {
  fmt,
  stamp,
  key,
  route,
  displayAct,
  short,
  explorer,
  phase,
  money,
  claimDue,
  roundWindow,
} from './util'
import { receiptLink } from './Receipt'
import { Empty } from './Markets'
import { Stat, Token } from './visual'
import { analyze, performance, type Performance } from './analytics'
import './people.css'

export const walletAddress = (address: string) =>
  typeof address === 'string' && /^G[A-Z2-7]{55}$/.test(address)
export const traderLink = (address: string) => '#traders/' + address
const storageKey = 'orbit:following'
let sessionFallback: string[] | undefined
function readFollowing(): string[] {
  if (sessionFallback) return sessionFallback
  try {
    const values = JSON.parse(localStorage.getItem(storageKey) || '[]')
    return Array.isArray(values) ? [...new Set<string>(values.filter(walletAddress))] : []
  } catch {
    return []
  }
}
export function useFollowing() {
  const [following, set] = useState(readFollowing)
  useEffect(() => {
    const onChange = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) set(readFollowing())
    }
    window.addEventListener('storage', onChange)
    return () => window.removeEventListener('storage', onChange)
  }, [])
  function toggle(address: string) {
    if (!walletAddress(address)) return
    const next = following.includes(address)
      ? following.filter((a) => a !== address)
      : [...following, address]
    set(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      sessionFallback = undefined
    } catch {
      sessionFallback = next
    }
  }
  return { following, toggle }
}
function Actor({ address }: { address: string }) {
  return walletAddress(address) ? (
    <a className="activityActor" href={traderLink(address)}>
      {short(address)}
    </a>
  ) : (
    <a className="activityActor" href={explorer('contract', address)} target="_blank" rel="noreferrer">
      {short(address)}
    </a>
  )
}

export function Pnl({ value }: { value: number | null }) {
  if (value === null) return <>—</>
  return (
    <span className={value > 0 ? 'green' : value < 0 ? 'red' : ''}>
      {value > 0 ? '+' : value < 0 ? '−' : ''}
      {money(Math.abs(value))}
    </span>
  )
}
export function Accuracy({ stats }: { stats: Performance }) {
  return stats.accuracy === null ? (
    <>—</>
  ) : (
    <>
      {fmt(stats.accuracy, 1)}%{' '}
      <small>
        ({stats.wins}/{stats.scored})
      </small>
    </>
  )
}
export function Method({ missing }: { missing: number }) {
  return (
    <details className="scoreMethod">
      <summary>
        How performance is measured
        {missing > 0
          ? ' · ' + missing + (missing === 1 ? ' market excluded' : ' markets excluded')
          : ''}
      </summary>
      <p>
        Realized P&amp;L includes vault sales, claimed prediction payouts and losses at settlement, less
        the corresponding stake. Take Back reduces stake. Reinvestments and switches count toward new
        trading volume.
      </p>
      <p>
        Accuracy counts correct predictions among single-sided positions at settlement. We exclude
        hedged positions, timeouts and invalid results from accuracy.
      </p>
      <p>
        Only reconciled V2 and later trading histories count. Liquidity, vault funding, pledges and
        network fees are excluded. Week and month cover the last 7 and 30 days by fill, sale, claim or
        settlement time.
      </p>
    </details>
  )
}
function PortfolioStats({ s, address, t }: { s: Snapshot; address: string; t: number }) {
  const history = useMemo(() => analyze(s), [s])
  const stats = performance(history, address, t)
  return (
    <section className="panel peopleSummary portfolioPerformance">
      <div className="line">
        <h3>Trading performance</h3>
        <a href={traderLink(address)}>
          Public profile <ArrowUpRight size={15} />
        </a>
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
      </div>
      <Method missing={history.missing} />
    </section>
  )
}
export function ActivityList({ s, items, m }: { s: Snapshot; items: Activity[]; m?: Market }) {
  const [limit, more] = useState(12)
  const byId = useMemo(() => new Map(s.markets.map((market) => [key(market), market])), [s.markets])
  return items.length ? (
    <>
      <div className="events">
        {items.slice(0, limit).map((a, i) => {
          const market = m || byId.get(key(a))
          if (!market) return null
          return (
            <div key={a.hash + i} className="event">
              <Token asset={market.asset} size={34} />
              <div className="eventTitle">
                {m ? <Actor address={a.address} /> : <a href={route(market)}>{market.question}</a>}
                {!m && a.action === 'comment' && a.text && (
                  <span className="activityText" dir="auto">
                    {a.text}
                  </span>
                )}
                <small>
                  {m &&
                  a.version !== 1 &&
                  ['buy', 'take_back', 'reuse', 'switch', 'cashout', 'partial'].includes(a.action) ? (
                    <a className="receiptLink" href={receiptLink(m, a.address)}>
                      Payout receipt
                    </a>
                  ) : (
                    stamp(a.time)
                  )}
                  {!m && (
                    <>
                      {' '}
                      · <Actor address={a.address} />
                    </>
                  )}
                </small>
              </div>
              <div className="eventValue">
                {displayAct(a)}{' '}
                {a.yes !== undefined &&
                  ['buy', 'switch', 'reuse', 'resolve', 'settle', 'pledge'].includes(a.action) && (
                    <b className={a.yes ? 'green' : 'red'}>{a.yes ? 'Yes' : 'No'}</b>
                  )}
                <small>
                  {a.num != null && '#' + a.num + ' · '}
                  {a.action === 'partial' && a.bps != null && fmt(a.bps / 100, 2) + '% · '}
                  {a.amount > 0 ? money(a.amount) : 'Testnet'}
                  {a.face && a.face > 0 && a.action === 'buy' ? ' → ' + fmt(a.face, 3) : ''}
                </small>
              </div>
              <a
                className="icon"
                href={explorer('tx', a.hash)}
                title="See transaction on Stellar Expert"
                aria-label="Open transaction"
                target="_blank"
                rel="noreferrer"
              >
                <ArrowUpRight size={18} />
              </a>
            </div>
          )
        })}
      </div>
      {items.length > limit && (
        <button className="ghost more" onClick={() => more(limit + 12)}>
          Show more
        </button>
      )}
    </>
  ) : (
    <div className="noevents">No transactions to display</div>
  )
}
export function ActivityPage({ s, w }: { s: Snapshot; w: Wallet | null }) {
  const [tab, setTab] = useState('All activity')
  const { following } = useFollowing()
  const followed = new Set(following)
  const list = s.activity.filter(
    (a) =>
      tab === 'All activity' ||
      (tab === 'My wallet'
        ? a.address === w?.address
        : tab === 'Orders'
          ? ['order', 'filled', 'cancelled'].includes(a.action)
          : tab === 'Following'
            ? followed.has(a.address)
            : tab === 'Trades'
              ? ['buy', 'switch', 'reuse', 'cashout', 'partial', 'take_back'].includes(a.action)
              : ['settle', 'resolve', 'invalid', 'claim', 'execute', 'collect'].includes(a.action)),
  )
  return (
    <div className="wrap subpage">
      <div className="line peopleHeading">
        <h1>Activity</h1>
        <a href="#traders" className="ghost">
          <Users size={16} />
          Traders
        </a>
      </div>
      <div className="tabs row">
        {[
          'All activity',
          'Trades',
          'Orders',
          'Settlements',
          'Following',
          ...(w ? ['My wallet'] : []),
        ].map((a) => (
          <button aria-pressed={tab === a} key={a} onClick={() => setTab(a)}>
            {a}
          </button>
        ))}
      </div>
      <section className="panel">
        <div className="line">
          <h3>Recent transactions</h3>
          <small>Stellar Testnet</small>
        </div>
        {tab === 'Following' && !following.length ? (
          <div className="noevents">
            Follow wallets to see their activity here.{' '}
            <a className="green" href="#traders">
              Find traders
            </a>
          </div>
        ) : (
          <ActivityList key={tab} items={list} s={s} />
        )}
      </section>
    </div>
  )
}
export function Proof({ p, m }: { p: Position; m: Market }) {
  const lp = p.seeded > 0
  const hasInitial = p.initialYes != null && p.initialNo != null && !lp
  const gained = Math.max(0, p.yes - (p.initialYes || 0)) + Math.max(0, p.no - (p.initialNo || 0))
  return (
    <div className="stats">
      <Stat label={p.claimed || m.result || m.invalid ? 'Final stake' : 'Remaining stake'}>
        {money(p.deposited)}
      </Stat>
      {lp && <Stat label="Liquidity deposited">{money(p.seeded)}</Stat>}
      {!!p.vault && <Stat label="Vault contribution">{money(p.vault)}</Stat>}
      {hasInitial && (
        <>
          <Stat label="Base payout · Yes / No">
            {fmt(p.initialYes!, 4)} / {money(p.initialNo!)}
          </Stat>
          <Stat label="Opposing trade credits">
            <span className="green">+{money(gained)}</span>
          </Stat>
        </>
      )}
      <Stat label={lp ? 'Yes incl. liquidity' : 'If Yes wins'}>
        <span className="green">{money(p.yes)}</span>
      </Stat>
      <Stat label={lp ? 'No incl. liquidity' : 'If No wins'}>
        <span className="red">{money(p.no)}</span>
      </Stat>
      {!m.result && !p.claimed && (
        <Stat label={m.invalid ? 'Invalid market refund' : 'Timeout refund'}>
          {money(p.refundable ?? p.deposited + p.seeded)}
        </Stat>
      )}
      {p.claimed && <Stat label="Paid">{p.paid != null ? money(p.paid) : 'Claimed'}</Stat>}
      {m.version !== 1 && !p.claimed && !!p.available && (
        <Stat label="Available to take back">{money(p.available)}</Stat>
      )}
    </div>
  )
}
export function Portfolio({
  s,
  w,
  t,
  login,
}: {
  s: Snapshot
  w: Wallet | null
  t: number
  login: () => void
}) {
  const positions = new Map(s.positions.map((p) => [key(p), p]))
  const orders = s.markets
    .flatMap((m) =>
      (m.orders ?? [])
        .filter((o) => o.status === 0 && o.user === w?.address)
        .map((order) => ({ m, order })),
    )
    .sort((a, b) => a.order.expires - b.order.expires)
  const pairs = s.markets
    .map((m) => ({ m, p: positions.get(key(m)) }))
    .filter((x) => x.p || x.m.treasury)
    .map(({ m, p }) => ({ m, p, due: claimDue(m, p, t) }))
    .sort((a, b) => b.due - a.due || b.m.opens - a.m.opens)
  const openStake = pairs.reduce(
    (sum, { m, p }) =>
      sum + (p && !p.claimed && !m.result && !m.invalid && t < m.deadline ? p.deposited + p.seeded : 0),
    0,
  )
  const claimable = pairs.reduce((sum, { due }) => sum + due, 0)
  return (
    <div className="wrap subpage">
      <h1>Portfolio</h1>
      {!w ? (
        <Empty
          title="Your positions in one place"
          note="Connect a Stellar Testnet wallet to see your payouts and claims."
        >
          <button className="primary" onClick={login}>
            <WalletIcon size={17} />
            Connect wallet
          </button>
        </Empty>
      ) : (
        <>
          <div className="panel portfolioTotals">
            {[
              ['Wallet balance', s.balance == null ? '—' : money(s.balance)],
              ['Open stake', money(openStake)],
              ['Ready to claim', money(claimable)],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <h2>{v}</h2>
              </div>
            ))}
          </div>
          {orders.length > 0 && (
            <section className="panel peopleSummary">
              <div className="line">
                <h3>Limit orders</h3>
                <small>
                  {money(orders.reduce((sum, { order }) => sum + order.amount, 0))} in escrow
                </small>
              </div>
              {orders.map(({ m, order }) => (
                <a key={key(m) + '/' + order.num} className="createdMarket" href={route(m) + '/orders'}>
                  <span>
                    {m.question}
                    <small className="orderDetails">
                      {order.yes ? 'Yes' : 'No'} · {money(order.amount)} · Minimum {money(order.min)} ·{' '}
                      {stamp(order.expires)}
                    </small>
                  </span>
                  <small>{t >= order.expires ? 'Expired' : 'Open'}</small>
                  <ArrowRight size={16} />
                </a>
              ))}
            </section>
          )}
          <PortfolioStats s={s} address={w.address} t={t} />
          {pairs.length ? (
            <div className="portgrid">
              {pairs.map(({ m, p, due }) => (
                <section className="panel" key={key(m)}>
                  <div className="row">
                    <Token asset={m.asset} />
                    <h3>
                      <a href={route(m)}>{m.question}</a>
                      {m.oracle && <small className="roundWindow">{roundWindow(m)}</small>}
                    </h3>
                  </div>
                  {p && <Proof p={p} m={m} />}
                  {m.treasury && (
                    <Stat label={m.treasury.executed ? 'Pledge released' : 'Pledged'}>
                      {money(m.treasury.amount)}
                    </Stat>
                  )}
                  <a className={(due > 0 ? 'primary' : 'ghost') + ' full'} href={route(m)}>
                    {due > 0
                      ? (m.result ? 'Claim ' : 'Refund ') + money(due)
                      : m.invalid || ['Refund', 'Resolved'].includes(phase(m, t))
                        ? 'View settlement'
                        : 'Manage position'}
                    <ArrowRight size={16} />
                  </a>
                </section>
              ))}
            </div>
          ) : orders.length ? null : (
            <Empty title="No positions yet" note="Your first prediction will appear here.">
              <a href="#markets" className="ghost">
                Explore markets <ArrowRight size={16} />
              </a>
            </Empty>
          )}
        </>
      )}
    </div>
  )
}
