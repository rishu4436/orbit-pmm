import { growthPreview } from './replay'
import { useState, useEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  Layers,
  Share2,
  ShieldCheck,
  Wallet as WalletIcon,
} from 'lucide-react'
import type { Action, Market, Position, Quote, Snapshot, Wallet } from './model'
import {
  actionTitle,
  claimDue,
  errorText,
  explorer,
  fmt,
  key,
  money,
  now,
  phase,
  price,
  route,
  series,
  short,
  stamp,
  timeLeft,
  v1,
  validAmount,
} from './util'
import { Chart, CopyButton, Dialog, LinkOut, Spinner, Stat, Token } from './visual'
import { ActivityList, Proof } from './History'
import { PayoutReceipt, receiptLink } from './Receipt'
import { Book } from './Markets'
import deployment from '../chain/deployment.json'

type Props = {
  m: Market
  t: number
  w: Wallet | null
  s: Snapshot
  review: (a: Action) => void
  login: () => void
}
type FormProps = Props & { p?: Position; side?: string }
type Mode = 'buy' | 'take' | 'switch' | 'reuse' | 'cashout' | 'seed' | 'vault' | 'treasury'
const labels: Record<Mode, string> = {
  buy: 'Predict',
  take: 'Take Back',
  switch: 'Switch sides',
  reuse: 'Reinvest',
  cashout: 'Cash out',
  seed: 'Provide liquidity',
  vault: 'Fund exit vault',
  treasury: 'Treasury pledge',
}
const localDate = (t: number) => {
  const d = new Date(t * 1000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function CreateForm({
  review,
  draft,
}: {
  review: Props['review']
  draft: Extract<Action, { type: 'create' }> | null
}) {
  const [question, set] = useState(draft?.question || ''),
    [open, opens] = useState(localDate(draft?.opens || now() + 600)),
    [end, closes] = useState(localDate(draft?.closes || now() + 86400)),
    [hours, setH] = useState(draft ? (draft.deadline - draft.closes) / 3600 : 24)
  const start = new Date(open).getTime() / 1000,
    stop = new Date(end).getTime() / 1000
  const valid = new TextEncoder().encode(question.trim()).length <= 180
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        review({
          id: 0,
          version: 2,
          type: 'create',
          question: question.trim(),
          opens: start,
          closes: stop,
          deadline: stop + hours * 3600,
        })
      }}
    >
      <label className="field">
        Yes or No question
        <textarea
          rows={3}
          required
          maxLength={180}
          value={question}
          onChange={(e) => set(e.target.value)}
          placeholder="Will XLM close above $0.20 on January 31?"
        />
      </label>
      {!valid && <p role="alert">Shorten the question to 180 bytes or less.</p>}
      <label className="field">
        Trading opens · local time
        <input
          type="datetime-local"
          required
          value={open}
          min={localDate(now() + 60)}
          onChange={(e) => opens(e.target.value)}
        />
      </label>
      <label className="field">
        Trading closes
        <input
          type="datetime-local"
          required
          min={Number.isFinite(start) ? localDate(start + 60) : undefined}
          value={end}
          onChange={(e) => closes(e.target.value)}
        />
      </label>
      <label className="field">
        Time to resolve
        <select value={hours} onChange={(e) => setH(+e.target.value)}>
          {[1, 6, 24, 72].map((h) => (
            <option key={h} value={h}>
              {h} {h === 1 ? 'hour' : 'hours'}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        Seed the pool before it opens. Your wallet resolves the result after closing.
      </p>
      <button
        className="primary full"
        disabled={!valid || !question.trim() || !(stop > start && start > now())}
      >
        Review market <ArrowRight size={17} />
      </button>
    </form>
  )
}
function Sides({ yes, set, m }: { yes: boolean; set: (v: boolean) => void; m?: Market }) {
  return (
    <div className="pair sides">
      {[true, false].map((v) => (
        <button
          key={String(v)}
          className={v ? 'yes' : 'no'}
          aria-pressed={yes === v}
          onClick={() => set(v)}
        >
          {v ? 'Yes' : 'No'}
          {m && <b>{fmt(v ? m.yesPct : 100 - m.yesPct, 1)}%</b>}
        </button>
      ))}
    </div>
  )
}
function Amount({
  value,
  set,
  label = 'Amount',
  max,
}: {
  value: string
  set: (s: string) => void
  label?: string
  max?: number
}) {
  return (
    <div className="field">
      <label>
        {label}
        <span className="amount">
          <input
            aria-label={label}
            value={value}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            onChange={(e) => {
              const s = e.target.value.replace(',', '.')
              if (/^\d{0,8}(\.\d{0,7})?$/.test(s)) set(s)
            }}
          />
          XLM
        </span>
      </label>
      <div className="quick">
        {(max != null ? [0.25, 0.5, 0.75, 1] : [5, 10, 25, 50]).map((v) => (
          <button
            key={v}
            onClick={() =>
              set(
                max != null
                  ? (Math.floor(max * v * 1e7 + 1e-6) / 1e7).toFixed(7).replace(/\.?0+$/, '')
                  : String(v),
              )
            }
          >
            {max != null ? v * 100 + '%' : v + ' XLM'}
          </button>
        ))}
      </div>
    </div>
  )
}
const guard = (n: number) => Math.max(1, Math.floor(n * 1e7 * 0.995)) / 1e7
function Ticket({ w, m, p, s, t, side, review, login }: FormProps) {
  const status = phase(m, t),
    before = status === 'Seeding',
    live = status === 'Open',
    final = ['Resolved', 'Refund'].includes(status)
  const [mode, choose] = useState<Mode>(before ? 'seed' : 'buy')
  const [yes, set] = useState(side !== 'no'),
    [amount, input] = useState('10'),
    [stake, invest] = useState(''),
    [to, dest] = useState(0),
    [recipient, address] = useState('')
  const [data, receive] = useState<{ id: string; q?: Quote; error?: string }>()
  const advanced = m.version === 2
  const holding = !!p && !p.claimed && (p.deposited > 0 || (!p.seeded && p.yes + p.no > 0))
  const destinations = s.markets.filter(
    (other) => other.version === 2 && phase(other, t) === 'Open' && other.id !== m.id,
  )
  const destination = destinations.find((x) => x.id === to) || destinations[0]
  const modes: Mode[] = []
  if (live) modes.push('buy')
  if (before) modes.push('seed')
  if (live && advanced && holding) {
    if (p.deposited > 0) {
      modes.push('take', 'switch')
      if (destination) modes.push('reuse')
    }
    modes.push('cashout')
  }
  if (advanced && (live || before)) {
    if (!m.treasury) modes.push('treasury')
    if (m.vaultOpen !== false) modes.push('vault')
  }
  const kind = modes.includes(mode) ? mode : modes[0]
  const releasing = ['take', 'switch', 'reuse'].includes(kind)
  const value = +amount,
    place = stake ? +stake : value
  function select(k: Mode) {
    choose(k)
    input(
      ['take', 'reuse', 'switch'].includes(k) && p
        ? (p.available || Math.floor(p.deposited * 2500000) / 10000000).toFixed(7).replace(/\.?0+$/, '')
        : '10',
    )
    invest('')
    if (k === 'switch' && p) set(p.no > p.yes)
  }
  const base = { id: m.id, version: m.version }
  function action(): Action | null {
    if (!kind) return null
    if (kind === 'cashout') return { ...base, type: 'cashout', amount: 0 }
    if (!validAmount(amount) || (releasing && value > (p?.deposited || 0))) return null
    if (kind === 'buy' || kind === 'switch') return { ...base, type: kind, amount: value, yes, min: 0 }
    if (kind === 'reuse')
      return destination && (!stake || validAmount(stake)) && place <= value
        ? {
            ...base,
            type: 'reuse',
            amount: value,
            stake: place,
            destination: destination.id,
            yes,
            min: 0,
          }
        : null
    if (kind === 'treasury')
      return /^G[A-Z2-7]{55}$/.test(recipient)
        ? { ...base, type: kind, recipient, amount: value, yes }
        : null
    return { ...base, type: kind, amount: value }
  }
  const a = action()
  const needsQuote = kind === 'buy' || kind === 'cashout' || releasing
  const lookup =
    needsQuote && a
      ? JSON.stringify([a, w?.address, m.reserve, m.vault, destination?.reserve, p?.deposited])
      : ''
  useEffect(() => {
    if (!lookup || !a) return
    let active = true
    const load = async () => {
      try {
        const q = await (await import('./chain')).quote(a, w || undefined)
        if (active) receive({ q, id: lookup })
      } catch (e) {
        if (active) receive({ id: lookup, error: errorText(e) })
      }
    }
    const timer = setTimeout(load, 225),
      poll = setInterval(load, 21000)
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(poll)
    }
  }, [lookup])
  const q = data?.id === lookup ? data.q : undefined
  const error = lookup && data?.id === lookup ? data.error : ''
  function proceed() {
    if (!w) return login()
    if (!a) return
    if (a.type === 'buy' || a.type === 'switch' || a.type === 'reuse') a.min = guard(q!.payout)
    if (a.type === 'cashout') a.min = q!.cash
    if (a.type === 'take' || a.type === 'reuse' || a.type === 'switch') a.maxCost = q!.cost
    review(a)
  }
  const due = claimDue(m, p, t)
  const simple = (a: Action) => (
    <button className="primary full" onClick={() => review(a)}>
      {actionTitle(a)}
    </button>
  )
  const insufficient =
    ['buy', 'seed', 'vault', 'treasury'].includes(kind) && w && s.balance != null && value >= s.balance
  return (
    <section className="panel ticket">
      <div className="line ticketTop">
        <h3>
          {kind && modes.length > 1
            ? holding
              ? 'Manage position'
              : 'Trade'
            : kind
              ? labels[kind]
              : status}
        </h3>
        {modes.length > 1 && (
          <select
            aria-label="Market action"
            value={kind}
            onChange={(e) => select(e.target.value as Mode)}
          >
            {modes.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
        )}
      </div>
      {kind ? (
        <>
          {holding && live && advanced && (
            <div className="manage">
              {modes
                .filter((k) => ['buy', 'take', 'reuse', 'switch', 'cashout'].includes(k))
                .map((k) => (
                  <button aria-pressed={k === kind} key={k} onClick={() => select(k)}>
                    {labels[k]}
                  </button>
                ))}
            </div>
          )}
          {kind === 'seed' && (
            <p>
              Back both sides before trading starts. Your return depends on the final pool and outcome.
            </p>
          )}
          {kind === 'vault' && (
            <p>
              The vault buys traders’ holdings at a discount. Collect your share after settlement.
              Deposits close at the first sale.
            </p>
          )}
          {kind === 'treasury' && (
            <>
              <p>
                Pay a recipient if the chosen outcome wins. Otherwise, the funds return to your wallet
                on release.
              </p>
              <label className="field">
                Recipient
                <input
                  placeholder="G…"
                  value={recipient}
                  onChange={(e) => address(e.target.value.trim())}
                />
              </label>
            </>
          )}
          {kind === 'cashout' && (
            <p>
              Sell all your prediction holdings to the exit vault at its current bid. Liquidity shares
              stay in your wallet.
            </p>
          )}
          {releasing && (
            <p>
              {kind === 'switch'
                ? 'Move recovered XLM to the selected side. Some existing holdings may remain.'
                : kind === 'reuse'
                  ? 'Recover eligible XLM and enter another market in one transaction.'
                  : 'Recover XLM now in exchange for some potential winnings.'}
            </p>
          )}
          {kind === 'reuse' && (
            <label className="field">
              Reinvest in
              <select value={destination?.id} onChange={(e) => dest(+e.target.value)}>
                {destinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.question}
                  </option>
                ))}
              </select>
            </label>
          )}
          {['buy', 'switch', 'reuse', 'treasury'].includes(kind) && (
            <Sides
              yes={yes}
              set={set}
              m={kind === 'treasury' ? undefined : kind === 'reuse' ? destination : m}
            />
          )}
          {kind !== 'cashout' && (
            <Amount
              value={amount}
              set={input}
              label={releasing ? 'Release amount' : 'Amount'}
              max={releasing ? p?.deposited : undefined}
            />
          )}
          {kind === 'reuse' && (
            <label className="field">
              Amount to reinvest
              <input
                type="text"
                inputMode="decimal"
                value={stake}
                onChange={(e) => invest(e.target.value)}
                placeholder={amount + ' XLM'}
              />
            </label>
          )}
          {w && s.balance != null && <Stat label="Wallet balance">{money(s.balance)}</Stat>}
          {releasing && value > (p?.deposited || 0) && (
            <p role="alert">Enter up to {money(p?.deposited || 0)}.</p>
          )}
          {kind === 'reuse' && place > value && (
            <p role="alert">The new stake exceeds the release amount.</p>
          )}
          {insufficient && <p role="alert">Insufficient test XLM</p>}
          {needsQuote && (
            <div className="stats preview">
              {error ? (
                <p role="alert">{error}</p>
              ) : !q ? (
                <Stat label="Contract quote">{lookup ? <Spinner /> : '—'}</Stat>
              ) : kind === 'cashout' ? (
                <Stat label="Receive now">{q.cash ? money(q.cash) : 'No bid'}</Stat>
              ) : (
                <>
                  {releasing && (
                    <>
                      <Stat label="Hedge cost">{money(q.cost || 0)}</Stat>
                      <Stat label="Residual Yes / No">
                        {fmt(q.remainingYes!, 4)} / {money(q.remainingNo!)}
                      </Stat>
                      <Stat label="Residual refund">{money(q.refund || 0)}</Stat>
                      <Stat label="To wallet">
                        {money(kind === 'reuse' ? value - place : kind === 'take' ? value : 0)}
                      </Stat>
                    </>
                  )}
                  {kind !== 'take' && (
                    <>
                      <Stat label={kind === 'buy' ? 'Winning payout' : 'New winning payout'}>
                        <span className="green">{money(q.payout)}</span>
                      </Stat>
                      <Stat label="Minimum · 0.5% tolerance">{money(guard(q.payout))}</Stat>
                      {kind === 'buy' && <Growth m={m} yes={yes} value={value} payout={q.payout} />}
                    </>
                  )}
                </>
              )}
            </div>
          )}
          <button
            className="primary full"
            onClick={proceed}
            disabled={!!w && (!a || !!insufficient || (needsQuote && (!q || q.eligible === false)))}
          >
            {!w ? (
              <>
                <WalletIcon size={17} /> Connect wallet
              </>
            ) : (
              <>
                {kind === 'buy' ? 'Review prediction' : 'Review ' + labels[kind].toLowerCase()}
                <ArrowRight size={17} />
              </>
            )}
          </button>
        </>
      ) : (
        <>
          {status === 'Awaiting price' && (
            <>
              {t <= m.opens + 300 ? (
                simple({ ...base, type: 'start' })
              ) : (
                <p>The opening price was missed. Refunds unlock {stamp(m.deadline)}.</p>
              )}
            </>
          )}
          {status === 'Closed' &&
            (m.oracle && m.target && t <= m.closes + 300 ? (
              simple({ ...base, type: 'settle' })
            ) : !m.oracle && w?.address === m.resolver ? (
              <>
                <Sides {...{ yes, set }} />
                {simple({ ...base, type: 'resolve', yes })}
              </>
            ) : (
              <p>Refunds unlock {stamp(m.deadline)} if there’s no result.</p>
            ))}
          {status === 'Unfunded' && <p>The seeding period ended without liquidity.</p>}
          {final && (
            <>
              <Stat label="Outcome">{m.result?.toUpperCase() || 'Timeout'}</Stat>
              {p && !p.claimed && due > 0 ? (
                <>
                  <Stat label="Available">{money(due)}</Stat>
                  {simple({ ...base, type: 'claim' })}
                </>
              ) : (
                <p>{p?.claimed ? 'Payout claimed.' : 'No claim available.'}</p>
              )}
              {!!p?.vault && simple({ ...base, type: 'collect' })}
            </>
          )}
          {!w && (
            <button className="ghost full" onClick={login}>
              Connect wallet
            </button>
          )}
        </>
      )}
      {m.treasury && (
        <div className="stats">
          <Stat label={'Pledge · ' + (m.treasury.yes ? 'Yes' : 'No')}>{money(m.treasury.amount)}</Stat>
          <Stat label="Recipient">{short(m.treasury.recipient)}</Stat>
          {final && !m.treasury.executed
            ? simple({ ...base, type: 'execute' })
            : m.treasury.executed && (
                <Stat label="Escrow">
                  {m.result && (m.result === 'yes') === m.treasury.yes
                    ? 'Sent to recipient'
                    : 'Returned to wallet'}
                </Stat>
              )}
        </div>
      )}
    </section>
  )
}
export function Trade(props: Props & { side?: string; toggle: (m: Market) => void; saved: string[] }) {
  const { m, t, s, saved, toggle, w } = props
  const p = s.positions.find((p) => key(p) === key(m))
  const [share, show] = useState(false),
    [mine, only] = useState(false)
  const activity = s.activity.filter((e) => key(e) === key(m))
  const owner = location.hash.split('/')[4]
  const chart = series(m, activity)
  const resolution = activity.find((e) => e.action === 'settle' || e.action === 'resolve')
  const contract = m.version === 1 ? v1 : s.contract
  return (
    <div className="wrap subpage trade">
      <div className="line backbar">
        <a href="#markets" className="plain">
          <ArrowLeft size={16} />
          Markets
        </a>
        <div className="row">
          <Book active={saved.includes(key(m))} onClick={() => toggle(m)} />
          <button className="ghost" onClick={() => show(true)}>
            <Share2 size={16} />
            Share
          </button>
        </div>
      </div>
      <div className="tradeHead row">
        <Token asset={m.asset} size={56} />
        <div>
          <h1>{m.question}</h1>
          <div className="summary row">
            <span>
              <Clock3 />
              {timeLeft(m, t)}
            </span>
            <span>
              <Layers />
              {money(m.reserve)} pool
            </span>
            <span>
              {m.oracle ? '15 min · Reflector' : 'Manual'} · V{m.version}
            </span>
          </div>
        </div>
      </div>
      <div className="tradeGrid">
        <MarketGraph
          {...{ m, chart, t }}
          count={activity.filter((a) => ['buy', 'switch', 'reuse'].includes(a.action)).length}
        />
        <div className="rail">
          <Ticket {...props} p={p} />
          {p && (
            <section className="panel">
              <h3 className="row">
                <ShieldCheck size={19} />
                Your payout
              </h3>
              <Proof p={p} m={m} />
              {w &&
                m.version === 2 &&
                activity.some(
                  (e) => e.address === w.address && ['buy', 'reuse', 'switch'].includes(e.action),
                ) && (
                  <a className="ghost full" href={receiptLink(m, w.address)}>
                    Payout receipt
                  </a>
                )}
            </section>
          )}
        </div>
        <div className="info">
          <section className="panel">
            <h3>Market details</h3>
            <div className="stats">
              {m.oracle && (
                <>
                  <Stat label="Price to beat">{m.target ? price(m.target) : 'Pending'}</Stat>
                  <Stat label="Closing price">{m.price ? price(m.price) : 'Pending'}</Stat>
                </>
              )}
              <Stat label="Opens">{stamp(m.opens)}</Stat>
              <Stat label="Closes">{stamp(m.closes)}</Stat>
              <Stat label="Refund deadline">{stamp(m.deadline)}</Stat>
              <Stat label="Resolution">
                {m.oracle ? (
                  <LinkOut href={explorer('contract', deployment.oracle)}>Reflector</LinkOut>
                ) : (
                  <LinkOut href={explorer('account', m.resolver)}>{short(m.resolver)}</LinkOut>
                )}
              </Stat>
              {resolution && m.result && (
                <Stat label="Settlement">
                  <LinkOut href={explorer('tx', resolution.hash)}>
                    {m.result === 'yes' ? 'Yes' : 'No'} won
                  </LinkOut>
                </Stat>
              )}
              <Stat label="Initial liquidity">{money(m.seeded)}</Stat>
              <Stat label="Yes / No claims">
                {fmt(m.yesFace, 3)} / {money(m.noFace)}
              </Stat>
              {m.version === 2 && <Stat label="Exit vault">{money(m.vault || 0)}</Stat>}
              <Stat label="Contract">
                <LinkOut href={explorer('contract', contract)}>{short(contract)}</LinkOut>
              </Stat>
            </div>
          </section>
          <section className="panel">
            <div className="line">
              <h3>Activity</h3>
              {w && (
                <button className="ghost" aria-pressed={mine} onClick={() => only(!mine)}>
                  {mine && <Check size={16} />} My trades
                </button>
              )}
            </div>
            <ActivityList
              m={m}
              items={activity.filter((e) => !mine || !w || e.address === w.address)}
              s={s}
            />
          </section>
        </div>
      </div>
      {props.side === 'receipt' && m.version === 2 && /^G[A-Z2-7]{55}$/.test(owner) && (
        <PayoutReceipt m={m} activity={activity} owner={owner} />
      )}
      {share && (
        <Dialog title="Share prediction" close={() => show(false)}>
          <p className="reviewTitle">{m.question}</p>
          <p className="muted">Send a challenge with your friend’s side preselected.</p>
          <div className="stack">
            {['yes', 'no'].map((a) => (
              <CopyButton
                key={a}
                label={'Copy ' + a.toUpperCase() + ' challenge'}
                text={location.origin + location.pathname + route(m) + '/' + a}
              />
            ))}
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Growth({ m, yes, value, payout }: { m: Market; yes: boolean; value: number; payout: number }) {
  const [next, adjust] = useState(40)
  const info = growthPreview(m, yes, value, next)
  if (!info || info.current !== payout) return null
  return (
    <details className="growth">
      <summary>How could my payout grow?</summary>
      <div className="sliderRow">
        <label htmlFor="hypothetical">Next {yes ? 'No' : 'Yes'} trade</label>
        <strong>{next} XLM</strong>
      </div>
      <input
        type="range"
        id="hypothetical"
        value={next}
        min={5}
        max={500}
        step={5}
        onChange={(e) => adjust(+e.target.value)}
      />
      <Stat label="Added credit">
        <span className="green">+{money(info.credit)}</span>
      </Stat>
      <Stat label="Projected winning payout">{money(info.after)}</Stat>
    </details>
  )
}

function MarketGraph({ m, chart, count, t }: { m: Market; chart: number[]; count: number; t: number }) {
  const active = m.oracle && !m.result && t < m.closes
  const [feed, choose] = useState(active)
  const [data, save] = useState<{ time: number; price: number }[]>([])
  const [down, offline] = useState(false)
  const asset = m.asset
  useEffect(() => {
    if (!active || (asset !== 'BTC' && asset !== 'XLM')) return
    let current = true
    const refresh = async () => {
      try {
        const points = await (await import('./chain')).observations(asset)
        if (current) {
          save(points)
          offline(points.length < 2)
        }
      } catch {
        if (current) offline(true)
      }
    }
    refresh()
    const id = setInterval(refresh, 30000)
    return () => {
      current = false
      clearInterval(id)
    }
  }, [active, asset])
  const show = active && feed && data.length > 1
  const latest = data.at(-1)
  const time = (ts: number) =>
    new Date(ts * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return (
    <section className="panel graph">
      <div className="line graphTitle">
        <h2>
          {show && latest ? (
            <>
              {price(latest.price)} <span>{asset}</span>
            </>
          ) : (
            <>
              {fmt(m.yesPct, 1)}% <span>Yes</span>
            </>
          )}
        </h2>
        {active ? (
          <div className="row graphChoice">
            <button aria-pressed={!show} onClick={() => choose(false)}>
              Odds
            </button>
            <button disabled={data.length < 2} aria-pressed={show} onClick={() => choose(true)}>
              Price
            </button>
          </div>
        ) : (
          <small>Pool odds by trade</small>
        )}
      </div>
      {show && latest ? (
        <>
          <Chart large values={data.map((item) => item.price)} times={data.map((item) => item.time)} />
          <div className="line">
            <small>
              Reflector · {time(data[0].time)}–{time(latest.time)}
            </small>
            <small>
              {t - latest.time > 360 || down
                ? 'Last observation'
                : m.target
                  ? 'Open ' + price(m.target)
                  : '5 min intervals'}
            </small>
          </div>
        </>
      ) : (
        <>
          <Chart large values={chart} />
          <div className="line">
            <small>Opening odds</small>
            <small>
              {count} recorded {count === 1 ? 'buy' : 'buys'}
            </small>
          </div>
        </>
      )}
    </section>
  )
}
