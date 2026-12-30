import { linkBase } from './mobile'
import { MarketSocial } from './Social'
import { Orders } from './Orders'
import { ReviewPanel } from './Review'
import { Bell } from 'lucide-react'
import { growthPreview, previewEntry, stroops, xlm } from './replay'
import { useState, useMemo, useEffect, useRef } from 'react'
import { DepthChart, LiquidityDepth, Simulation } from './Depth'
import { maximumSale, type Draft } from './depth.ts'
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
  phase,
  price,
  route,
  roundLabel,
  short,
  stamp,
  timeLeft,
  v1,
  tradingEnd,
  validAmount,
} from './util'
import { CopyButton, Dialog, LinkOut, Spinner, Stat } from './visual'
import { ActivityList, Proof } from './History'
import { PayoutReceipt, receiptLink } from './Receipt'
import { title, category } from './discovery'
import { Book, SymbolMark } from './Markets'
import deployment from '../chain/deployment.json'
import { riskTerms } from './pricing'
import { v4Id } from './version'
import v3 from '../chain/v3.json'

type Props = {
  m: Market
  t: number
  w: Wallet | null
  s: Snapshot
  review: (a: Action) => void
  login: () => void
}
type FormProps = Props & { p?: Position; side?: string; preset?: Draft; onDraft: (next: Draft) => void }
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
function Ticket({ w, m, p, s, t, side, review, login, preset, onDraft }: FormProps) {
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
  const [floor, setFloor] = useState(7500)
  const floorBps = m.vaultTotal ? m.floorBps! : floor
  const [bps, setBps] = useState(10000)
  const advanced = m.version >= 2
  const holding = !!p && !p.claimed && (p.deposited > 0 || (!p.seeded && p.yes + p.no > 0))
  const destinations = s.markets.filter(
    (other) => other.version === m.version && phase(other, t) === 'Open' && other.id !== m.id,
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
  useEffect(() => {
    if (kind === 'buy') onDraft({ yes, amount: value })
  }, [kind, yes, value, onDraft])
  useEffect(() => {
    if (!preset) return
    choose('buy')
    set(preset.yes)
    input(String(preset.amount))
    invest('')
  }, [preset])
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
    if (kind === 'cashout')
      return { ...base, type: 'cashout', amount: 0, bps: m.version >= 3 ? bps : undefined }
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
    if (kind === 'vault' && m.version === 4) return { ...base, type: kind, amount: value, floorBps }
    return { ...base, type: kind, amount: value }
  }
  const a = action()
  const needsQuote = kind === 'buy' || kind === 'cashout' || releasing
  const lookup =
    needsQuote && a
      ? JSON.stringify([
          a,
          w?.address,
          m.reserve,
          m.vault,
          m.yesFace,
          m.noFace,
          m.yesUnits,
          m.noUnits,
          p?.deposited,
          p?.yesUnits,
          p?.noUnits,
          kind === 'reuse' && [
            destination?.reserve,
            destination?.yesFace,
            destination?.noFace,
            destination?.yesUnits,
            destination?.noUnits,
          ],
        ])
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
      poll = setInterval(load, m.version === 4 ? 5000 : 21000)
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(poll)
    }
  }, [lookup, m.version])
  const q = data?.id === lookup ? data.q : undefined
  const maxSale = useMemo(
    () => (kind === 'cashout' && p && q?.cash === 0 ? maximumSale(m, p) : null),
    [kind, p, q, m],
  )
  const limits =
    kind === 'buy' && m.version === 4 ? riskTerms(m, yes, t, stroops(p?.deposited ?? 0)) : null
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
          {kind === 'vault' && m.version === 4 && (
            <>
              <label className="field">
                Vault capital floor
                <select
                  aria-label="Vault capital floor"
                  disabled={!!m.vaultTotal}
                  value={floorBps}
                  onChange={(e) => setFloor(+e.target.value)}
                >
                  {Array.from(new Set([5000, 7500, 9000, 10000, floorBps])).map((n) => (
                    <option value={n} key={n}>
                      {n / 100}% protected
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {m.vaultTotal
                  ? 'The first deposit fixed this floor.'
                  : 'Your first deposit sets the floor for everyone.'}{' '}
                The vault can risk up to {fmt(100 - floorBps / 100)}% of its capital before rounding.
              </p>
            </>
          )}
          {kind === 'vault' && m.version < 4 && (
            <p>
              The vault buys positions at a discount. If those positions lose, you can lose your entire
              deposit. Funding closes at the first sale.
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
          {kind === 'cashout' &&
            (m.version >= 3 ? (
              <div className="depthCash">
                <div className="line">
                  <label htmlFor="cash-fraction">Sell to exit vault</label>
                  <strong>{fmt(bps / 100)}%</strong>
                </div>
                <input
                  id="cash-fraction"
                  type="range"
                  min={1}
                  max={10000}
                  step={1}
                  value={bps}
                  aria-valuetext={fmt(bps / 100) + '%'}
                  onChange={(e) => setBps(Number(e.target.value))}
                />
                <div className="quick">
                  {[25, 50, 75, 100].map((v) => (
                    <button
                      type="button"
                      key={v}
                      aria-pressed={bps === v * 100}
                      onClick={() => setBps(v * 100)}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
                <Stat label="Prediction holdings kept">{fmt((10000 - bps) / 100)}%</Stat>
                {!!p?.seeded && <Stat label="Liquidity shares kept">100%</Stat>}
              </div>
            ) : (
              <p>Sell all prediction holdings to the exit vault. You keep your liquidity shares.</p>
            ))}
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
          {kind === 'vault' && validAmount(amount) && (
            <div className="stats preview">
              <Stat label="Vault after deposit">{money((m.vault || 0) + value)}</Stat>
              <Stat label="Your share after deposit">
                {fmt((100 * ((p?.vault || 0) + value)) / ((m.vault || 0) + value))}%
              </Stat>
            </div>
          )}
          {releasing && value > (p?.deposited || 0) && (
            <p role="alert">Enter up to {money(p?.deposited || 0)}.</p>
          )}
          {limits && (
            <div className="stats preview">
              <Stat label="Order limit">{fmt(q?.limit ?? xlm(limits.limit), 7)} XLM</Stat>
              <Stat label="Wallet limit">{money(xlm(limits.wallet))}</Stat>
              <Stat label="Trading cutoff">{stamp(tradingEnd(m))}</Stat>
            </div>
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
                <>
                  {q.discountBps != null && (
                    <>
                      <Stat label="Exit discount">{fmt(q.discountBps / 100)}%</Stat>
                      <Stat label="Required backing">{money(q.required!)}</Stat>
                      {!!q.cash && <Stat label="Backing after sale">{money(q.covered! - q.cash)}</Stat>}
                    </>
                  )}
                  <Stat label="Receive now">{q.cash ? money(q.cash) : 'No bid'}</Stat>
                  {maxSale && maxSale.bps !== bps && (
                    <button type="button" className="ghost full" onClick={() => setBps(maxSale.bps)}>
                      Quote max · {fmt(maxSale.bps / 100)}% for ~{money(maxSale.cash)}
                    </button>
                  )}
                </>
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
                  {q.feeBps != null && (
                    <>
                      <Stat label={'Trading fee · ' + fmt(q.feeBps / 100) + '%'}>
                        {fmt(q.fee!, 7)} XLM
                      </Stat>
                      <Stat label="Reserved for LPs">{fmt(q.fee! - q.credit!, 7)} XLM</Stat>
                      <Stat label="Opposing credit">{fmt(q.credit!, 7)} XLM</Stat>
                    </>
                  )}
                  {kind !== 'take' && (
                    <>
                      <Stat label={kind === 'buy' ? 'Winning payout' : 'New winning payout'}>
                        <span className="green">{money(q.payout)}</span>
                      </Stat>
                      <Stat label="Protected minimum · 0.5%">{fmt(guard(q.payout), 7)} XLM</Stat>
                      {kind === 'buy' && <Growth m={m} yes={yes} value={value} payout={q.payout} />}
                    </>
                  )}
                </>
              )}
            </div>
          )}
          {needsQuote && q && (
            <Simulation
              {...{ m, p, kind, q, yes, destination, place }}
              amount={value}
              bps={a?.type === 'cashout' ? a.bps : undefined}
              destinationPosition={
                kind === 'reuse' && destination
                  ? s.positions.find((other) => key(other) === key(destination))
                  : undefined
              }
            />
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
              {t < m.opens + 300 ? (
                simple({ ...base, type: 'start' })
              ) : (
                <p>The opening price was missed. Refunds unlock {stamp(m.deadline)}.</p>
              )}
            </>
          )}
          {status === 'Locked' && (
            <p>
              Trading ended at {stamp(tradingEnd(m))}. Resolution begins at {stamp(m.closes)}.
            </p>
          )}
          {status === 'Closed' &&
            (m.oracle && m.target && t < m.closes + 300 ? (
              simple({ ...base, type: 'settle' })
            ) : !m.oracle && !m.review && w?.address === m.resolver ? (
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
              <Stat label="Outcome">
                {m.result?.toUpperCase() || (m.invalid ? 'Invalid · refund' : 'Timeout')}
              </Stat>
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
  const activity = useMemo(() => s.activity.filter((e) => key(e) === key(m)), [s.activity, m])
  const [draft, setDraft] = useState<Draft>({ yes: props.side !== 'no', amount: 10 })
  const [preset, pick] = useState<Draft>()
  const rail = useRef<HTMLDivElement>(null)
  const owner = location.hash.split('/')[4]
  const resolution = activity.find((e) => ['settle', 'resolve', 'invalid'].includes(e.action))
  const contract =
    m.version === 4
      ? v4Id()
      : m.version === 1
        ? v1
        : m.version === 2
          ? deployment.contractId
          : v3.contractId
  return (
    <div className="wrap subpage trade">
      <div className="line backbar">
        <a href="#markets" className="plain">
          <ArrowLeft size={16} />
          Markets
        </a>
        <div className="row">
          {t < m.deadline && !m.result && !m.invalid && (
            <button
              className="icon"
              aria-label="Set an alert"
              onClick={() => window.dispatchEvent(new Event('orbit:alert'))}
            >
              <Bell size={18} />
            </button>
          )}
          <Book active={saved.includes(key(m))} onClick={() => toggle(m)} />
          <button className="ghost" onClick={() => show(true)}>
            <Share2 size={16} />
            Share
          </button>
        </div>
      </div>
      <div className="tradeHead row">
        <SymbolMark m={m} />
        <div>
          <h1>{title(m)}</h1>
          <div className="summary row">
            <span>{category(m)}</span>
            <span>
              <Clock3 />
              {timeLeft(m, t)}
            </span>
            <span>
              <Layers />
              {money(m.reserve)} pool
            </span>
            <span>
              {m.oracle ? roundLabel(m) + ' · Reflector' : m.review ? 'Reviewed' : 'Manual'} · V
              {m.version}
            </span>
          </div>
        </div>
      </div>
      <div className="tradeGrid">
        <DepthChart {...{ m, t, draft, activity }} owner={w?.address} />
        <div className="rail" ref={rail}>
          <Ticket {...props} p={p} preset={preset} onDraft={setDraft} />
          <MarketSocial m={m} />
          <Orders {...props} deposited={p?.deposited} balance={s.balance} />
          {p && (
            <section className="panel">
              <h3 className="row">
                <ShieldCheck size={19} />
                Your payout
              </h3>
              <Proof p={p} m={m} />
              {w &&
                m.version >= 2 &&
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
          <ReviewPanel {...props} />
          {m.version >= 2 && (
            <LiquidityDepth
              {...{ m, p, t, draft }}
              pick={(next) => {
                pick(next)
                rail.current?.scrollIntoView({
                  block: 'start',
                  behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                    ? 'instant'
                    : 'smooth',
                })
              }}
            />
          )}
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
              {m.version === 4 && <Stat label="Trading cutoff">{stamp(tradingEnd(m))}</Stat>}
              <Stat label="Closes">{stamp(m.closes)}</Stat>
              <Stat label="Refund deadline">{stamp(m.deadline)}</Stat>
              <Stat label="Resolution">
                {m.oracle ? (
                  <LinkOut href={explorer('contract', m.version >= 3 ? v3.oracle : deployment.oracle)}>
                    Reflector
                  </LinkOut>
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
              {m.version >= 2 && <Stat label="Exit vault">{money(m.vault || 0)}</Stat>}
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
      {props.side === 'receipt' && m.version >= 2 && /^G[A-Z2-7]{55}$/.test(owner) && (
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
                text={linkBase + route(m) + '/' + a}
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
  const now = Math.floor(Date.now() / 1000)
  const first = m.version === 4 ? previewEntry(m, yes, value, now) : null
  const max = first
    ? Math.min(500, 5 * Math.floor(xlm(riskTerms(first.market, !yes, now).limit) / 5))
    : 500
  const displayed = Math.min(next, max)
  const info = growthPreview(m, yes, value, displayed, now)
  if (!info || info.current !== payout) return null
  return (
    <details className="growth">
      <summary>How could my payout grow?</summary>
      <div className="sliderRow">
        <label htmlFor="hypothetical">Next {yes ? 'No' : 'Yes'} trade</label>
        <strong>{displayed} XLM</strong>
      </div>
      <input
        type="range"
        id="hypothetical"
        value={displayed}
        min={5}
        max={max}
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
