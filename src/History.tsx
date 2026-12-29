import { useState } from 'react'
import type { Wallet, Snapshot, Market, Activity, Position } from './model'
import { ArrowRight, ArrowUpRight, Wallet as WalletIcon } from 'lucide-react'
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
export function ActivityList({ s, items, m }: { s: Snapshot; items: Activity[]; m?: Market }) {
  const [limit, more] = useState(12)
  return items.length ? (
    <>
      <div className="events">
        {items.slice(0, limit).map((a, i) => {
          const market = m || s.markets.find((b) => key(a) === key(b))
          if (!market) return null
          return (
            <div key={a.hash + i} className="event">
              <Token asset={market.asset} size={34} />
              <div className="eventTitle">
                {m ? (
                  <a href={explorer('account', a.address)} target="_blank" rel="noreferrer">
                    {short(a.address)}
                  </a>
                ) : (
                  <a href={route(market)}>{market.question}</a>
                )}
                <small>
                  {m &&
                  a.version === 2 &&
                  ['buy', 'take_back', 'reuse', 'switch', 'cashout'].includes(a.action) ? (
                    <a className="receiptLink" href={receiptLink(m, a.address)}>
                      Payout receipt
                    </a>
                  ) : (
                    stamp(a.time)
                  )}
                  {!m ? ' · ' + short(a.address) : ''}
                </small>
              </div>
              <div className="eventValue">
                {displayAct(a)}{' '}
                {a.yes !== undefined &&
                  ['buy', 'switch', 'reuse', 'resolve', 'settle', 'pledge'].includes(a.action) && (
                    <b className={a.yes ? 'green' : 'red'}>{a.yes ? 'Yes' : 'No'}</b>
                  )}
                <small>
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
  const list = s.activity.filter(
    (a) =>
      tab === 'All activity' ||
      (tab === 'My wallet'
        ? a.address === w?.address
        : tab === 'Trades'
          ? ['buy', 'switch', 'reuse', 'cashout', 'take_back'].includes(a.action)
          : ['settle', 'resolve', 'claim', 'execute', 'collect'].includes(a.action)),
  )
  return (
    <div className="wrap subpage">
      <h1>Activity</h1>
      <div className="tabs row">
        {['All activity', 'Trades', 'Settlements', ...(w ? ['My wallet'] : [])].map((a) => (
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
        <ActivityList items={list} s={s} />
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
      <Stat label={p.claimed || m.result ? 'Final stake' : 'Remaining stake'}>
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
        <Stat label="Timeout refund">{money(p.refundable ?? p.deposited + p.seeded)}</Stat>
      )}
      {p.claimed && <Stat label="Paid">{p.paid != null ? money(p.paid) : 'Claimed'}</Stat>}
      {m.version === 2 && !p.claimed && !!p.available && (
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
  const pairs = s.markets
    .map((m) => ({ m, p: s.positions.find((x) => key(x) === key(m)) }))
    .filter((x) => x.p || x.m.treasury)
    .map(({ m, p }) => ({ m, p, due: claimDue(m, p, t) }))
    .sort((a, b) => b.due - a.due || b.m.opens - a.m.opens)
  const openStake = pairs.reduce(
    (sum, { m, p }) =>
      sum + (p && !p.claimed && !m.result && t < m.deadline ? p.deposited + p.seeded : 0),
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
                      : ['Refund', 'Resolved'].includes(phase(m, t))
                        ? 'View settlement'
                        : 'Manage position'}
                    <ArrowRight size={16} />
                  </a>
                </section>
              ))}
            </div>
          ) : (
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
