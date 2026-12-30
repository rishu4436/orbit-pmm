import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Plus, X } from 'lucide-react'
import type { Action, Limit, Market, Wallet } from './model'
import { riskTerms } from './pricing'
import { stroops, xlm } from './replay'
import { sizedOrder } from './depth.ts'
import { clock, fmt, phase, route, short, stamp, tradingEnd, validAmount } from './util'
import { traderLink } from './History'
import './orders.css'

type Props = {
  m: Market
  w: Wallet | null
  t: number
  review: (action: Action) => void
  login: () => void
  balance?: number
  deposited?: number
}

const precise = (n: number) => fmt(n, 7) + ' XLM'
const decimal = (n: number) => n.toFixed(7).replace(/\.?0+$/, '')
const durations = [
  [60, '1 minute'],
  [300, '5 minutes'],
  [900, '15 minutes'],
  [3600, '1 hour'],
  [86400, '1 day'],
] as const

function NewOrder({ m, w, t, review, login, balance, deposited }: Props) {
  const [yes, side] = useState(true)
  const [stake, setStake] = useState('10')
  const [minimum, setMinimum] = useState('')
  const [duration, setDuration] = useState(0)
  const amount = +stake,
    min = +minimum
  const expires = duration ? Math.min(tradingEnd(m), t + duration) : tradingEnd(m)
  const enough = balance == null || amount < balance
  const cap = m.version === 4 ? xlm(riskTerms(m, yes, t, stroops(deposited ?? 0)).limit) : undefined
  const valid =
    (cap == null || amount <= cap) &&
    validAmount(stake) &&
    validAmount(minimum) &&
    expires > t &&
    enough
  const quote = validAmount(stake) ? sizedOrder(m, yes, amount, undefined, t)?.payout : undefined

  return (
    <form
      className="newLimit"
      onSubmit={(e) => {
        e.preventDefault()
        if (!w) return login()
        if (valid && phase(m, t) === 'Open')
          review({ id: m.id, version: m.version, type: 'limit', yes, amount, min, expires })
      }}
    >
      <p>The contract holds your stake until someone fills the order or refunds it to you.</p>
      <div className="pair sides" role="group" aria-label="Limit order side">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            className={v ? 'yes' : 'no'}
            aria-pressed={yes === v}
            onClick={() => {
              if (yes !== v) {
                side(v)
                setMinimum('')
              }
            }}
          >
            {v ? 'Yes' : 'No'}
            <b>{fmt(v ? m.yesPct : 100 - m.yesPct, 1)}%</b>
          </button>
        ))}
      </div>
      {cap != null && <p>Current order limit · {precise(cap)}</p>}
      <label className="field">
        Order stake
        <span className="amount">
          <input
            aria-label="Order stake"
            autoComplete="off"
            inputMode="decimal"
            placeholder="0.00"
            value={stake}
            onChange={(e) => setStake(e.target.value.replace(',', '.'))}
          />
          XLM
        </span>
      </label>
      <label className="field">
        Minimum winning payout
        <span className="amount">
          <input
            aria-label="Minimum winning payout"
            autoComplete="off"
            inputMode="decimal"
            placeholder="0.00"
            value={minimum}
            onChange={(e) => setMinimum(e.target.value.replace(',', '.'))}
          />
          XLM
        </span>
      </label>
      <div className="line limitQuote">
        <span>
          Current payout <strong>{quote ? precise(quote) : '—'}</strong>
        </span>
        {quote && quote <= 10_000_000 && (
          <button type="button" onClick={() => setMinimum(decimal(quote))}>
            Use quote
          </button>
        )}
      </div>
      <label className="field">
        Expires
        <select
          aria-label="Order expiry"
          value={expires === tradingEnd(m) ? 0 : duration}
          onChange={(e) => setDuration(+e.target.value)}
        >
          <option value={0}>At trading cutoff</option>
          {durations.map(
            ([seconds, label]) =>
              t + seconds < tradingEnd(m) && (
                <option key={seconds} value={seconds}>
                  In {label}
                </option>
              ),
          )}
        </select>
      </label>
      {w && !enough && validAmount(stake) ? (
        <p role="alert">Insufficient test XLM</p>
      ) : (stake && !validAmount(stake)) || (minimum && !validAmount(minimum)) ? (
        <p role="alert">Enter positive XLM amounts up to 10 million with at most 7 decimals.</p>
      ) : valid && quote ? (
        <p className="orderReadiness">
          {quote >= min ? 'The current payout meets your minimum.' : 'Waiting for a higher payout.'}
        </p>
      ) : null}
      <button className="primary full" type="submit" disabled={!!w && !valid}>
        {w ? 'Review limit order' : 'Connect wallet'}
        <ArrowRight size={16} />
      </button>
    </form>
  )
}

function OrderLine({ m, w, t, review, login, order, deposited }: Props & { order: Limit }) {
  const owned = order.user === w?.address
  const expired = t >= order.expires
  const live = !expired && phase(m, t) === 'Open'
  const eligible =
    m.version !== 4 ||
    !owned ||
    stroops(order.amount) <= riskTerms(m, order.yes, t, stroops(deposited ?? 0)).limit
  const payout =
    live && eligible ? sizedOrder(m, order.yes, order.amount, undefined, t)?.payout : undefined
  const ready = payout != null && payout >= order.min
  function next(type: 'fill_order' | 'cancel_order') {
    if (!w) return login()
    review({ id: m.id, version: m.version, type, num: order.num })
  }
  return (
    <article className="limitItem" aria-label={'Order #' + order.num}>
      <div className="line">
        <strong>
          <span className={order.yes ? 'green' : 'red'}>{order.yes ? 'Yes' : 'No'}</span> ·{' '}
          {precise(order.amount)}
        </strong>
        <span className={ready ? 'green' : 'muted'}>
          {expired
            ? 'Expired'
            : ready
              ? m.version === 4 && !owned
                ? 'Price met'
                : 'Ready to fill'
              : 'Waiting'}
        </span>
      </div>
      <div className="line limitOwner">
        <a href={traderLink(order.user)}>
          #{order.num} · {owned ? 'You' : short(order.user)}
        </a>
        <time dateTime={new Date(order.expires * 1000).toISOString()} title={stamp(order.expires)}>
          {expired ? stamp(order.expires) : clock(order.expires - t) + ' left'}
        </time>
      </div>
      <div className="line">
        <span>Minimum payout</span>
        <strong>{precise(order.min)}</strong>
      </div>
      {payout != null && (
        <div className="line">
          <span>Current payout</span>
          <strong>{precise(payout)}</strong>
        </div>
      )}
      {(owned || ready || expired) && (
        <div className="orderActions">
          {(owned || expired) && (
            <button className="ghost" onClick={() => next('cancel_order')}>
              {!expired ? 'Cancel order' : owned ? 'Get refund' : 'Refund owner'}
            </button>
          )}
          {ready && (
            <button className="ghost" onClick={() => next('fill_order')}>
              Fill order
            </button>
          )}
        </div>
      )}
    </article>
  )
}

export function Orders(props: Props) {
  const { m, t, w } = props
  const [open, toggle] = useState(false)
  const [limit, more] = useState(4)
  const panel = useRef<HTMLElement>(null)
  const live = phase(m, t) === 'Open'
  const orders = (m.orders ?? [])
    .filter((o) => o.status === 0)
    .sort(
      (a, b) =>
        Number(b.user === w?.address) - Number(a.user === w?.address) ||
        a.expires - b.expires ||
        a.num - b.num,
    )
  const visible = m.version >= 3 && (live || orders.length > 0)
  useEffect(() => {
    if (!visible || location.hash !== route(m) + '/orders') return
    const frame = requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [visible, m.id, m.version])
  if (!visible) return null
  return (
    <section className="panel orderPanel" ref={panel}>
      <div className="line">
        <h3>Limit orders {orders.length > 0 && <small>{orders.length}</small>}</h3>
        {live && (
          <button type="button" className="ghost" aria-expanded={open} onClick={() => toggle(!open)}>
            {open ? <X size={14} /> : <Plus size={14} />}
            {open ? 'Close form' : 'New order'}
          </button>
        )}
      </div>
      {live && open && <NewOrder {...props} />}
      {!open && !orders.length && (
        <p>Set a minimum winning payout and an expiry for your prediction.</p>
      )}
      {orders.slice(0, limit).map((order) => (
        <OrderLine {...props} key={order.num} order={order} />
      ))}
      {orders.length > limit && (
        <button className="ghost more" onClick={() => more((v) => v + 6)}>
          Show more
        </button>
      )}
    </section>
  )
}
