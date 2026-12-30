import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Layers3 } from 'lucide-react'
import type { Activity, Market, Position, Quote } from './model'
import { growthPreview, replay } from './replay'
import { fmt, money, phase, price } from './util'
import { Stat } from './visual'
import {
  tradeHistory,
  windowedOdds,
  volumeBars,
  sizedOrder,
  liquidity,
  releaseProjection,
  cashoutProjection,
  type Draft,
  type Window,
} from './depth.ts'
import './depth.css'

const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const day = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const pct = (n: number) => fmt(n, 2) + '%'
const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 2)
const axisValue = (v: number) => fmt(v, v < 10 ? 4 : 2)
type Point = { x: number; y: number; title: string; note?: string; yes?: number; no?: number }
type Mode = 'Price' | 'Odds' | 'Volume' | 'Growth' | 'Position'
type Feed = { time: number; price: number }

function Plot({
  points,
  mode,
  axis,
  labels,
  negative = false,
}: {
  points: Point[]
  mode: Mode
  axis: (v: number) => string
  labels: string[]
  negative?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const id = useId()
  const bars = mode === 'Volume'
  const max = Math.max(...points.map((x) => x.y)),
    min = Math.min(...points.map((x) => x.y))
  const spread = Math.max(max - min, mode === 'Odds' ? 10 : Math.max(1e-7, max * 0.001))
  const floor = bars ? 0 : Math.max(0, min - spread * 0.16)
  const ceiling = bars
    ? Math.max(max * 1.12, 0.0000001)
    : Math.min(mode === 'Odds' ? 100 : Infinity, max + spread * 0.16)
  const y = (n: number) => 100 - (100 * (n - floor)) / (ceiling - floor)
  const index = Math.min(points.length - 1, hover ?? points.length - 1)
  const point = points[index]
  const curve = points
    .map((v, i) => {
      if (!i) return 'M' + v.x + ' ' + y(v.y)
      if (mode === 'Growth') return 'L' + v.x + ' ' + y(v.y)
      const p = points[i - 1]
      if (mode === 'Odds' || mode === 'Position') return 'H' + v.x + ' V' + y(v.y)
      // A smooth connection without inventing extrema between observations.
      const dx = (v.x - p.x) / 3
      return (
        'C' + (p.x + dx) + ' ' + y(p.y) + ' ' + (v.x - dx) + ' ' + y(v.y) + ' ' + v.x + ' ' + y(v.y)
      )
    })
    .join(' ')
  function select(x: number) {
    let choice = 0
    for (let i = 1; i < points.length; i++)
      if (Math.abs(points[i].x - x) <= Math.abs(points[choice].x - x)) choice = i
    setHover(choice)
  }
  return (
    <div className={'depthPlot ' + (mode === 'Price' ? 'feedChart ' : '') + (negative ? 'down' : '')}>
      <div
        className="depthArea"
        role="slider"
        tabIndex={0}
        aria-label={mode + ' history'}
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={index + 1}
        aria-valuetext={point.title + ' · ' + axis(point.y)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          select((100 * (e.clientX - r.left)) / r.width)
        }}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          select((100 * (e.clientX - r.left)) / r.width)
        }}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          const next: Record<string, number> = {
            ArrowLeft: index - 1,
            ArrowRight: index + 1,
            Home: 0,
            End: points.length - 1,
          }
          if (e.key in next) {
            e.preventDefault()
            setHover(Math.max(0, Math.min(points.length - 1, next[e.key])))
          }
          if (e.key === 'Escape') setHover(null)
        }}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="depthGuide" style={{ top: i * 25 + '%' }}>
            <span>{axis(ceiling - ((ceiling - floor) * i) / 4)}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          role="img"
          aria-label={mode + ' · ' + axis(points.at(-1)!.y)}
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".23" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".008" />
            </linearGradient>
          </defs>
          {bars ? (
            points.map((v, i) => {
              const w = Math.min(6, 74 / points.length)
              const top = y(v.y),
                seam = y(v.no ?? 0)
              return (
                <g key={i} opacity={hover === null || index === i ? 1 : 0.55}>
                  <rect
                    fill="var(--green)"
                    x={v.x - w / 2}
                    y={top}
                    width={w}
                    height={Math.max(0, seam - top)}
                  />
                  <rect
                    fill="var(--red)"
                    x={v.x - w / 2}
                    y={seam}
                    width={w}
                    height={Math.max(0, 100 - seam)}
                  />
                </g>
              )
            })
          ) : (
            <>
              <path d={curve + ' L100 100 H0 Z'} fill={'url(#' + id + ')'} />
              <path
                d={curve}
                vectorEffect="non-scaling-stroke"
                strokeWidth="2.25"
                strokeLinejoin="round"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
              />
            </>
          )}
        </svg>
        {hover !== null && <i className="depthCross" style={{ left: point.x + '%' }} />}
        {!bars && <i className="depthDot" style={{ left: point.x + '%', top: y(point.y) + '%' }} />}
        {hover !== null && (
          <div
            className="depthTip"
            style={{
              left: 'clamp(0px, calc(' + point.x + '% - 72px), 100% - 144px)',
              top: y(point.y) > 48 ? '6%' : '55%',
            }}
          >
            <small>{point.title}</small>
            <b>
              {axis(point.y)} {bars || mode === 'Growth' || mode === 'Position' ? 'XLM' : ''}
            </b>
            {point.note && <small>{point.note}</small>}
          </div>
        )}
      </div>
      <div className="depthTicks">
        {labels.map((label, i) => (
          <span key={i}>{label}</span>
        ))}
      </div>
    </div>
  )
}

const windows: Window[] = ['Trades', '15m', '1h', '1d', 'All']
const ranges = [15, 30, 60] as const
const scaleIndexes = (n: number) => [
  ...new Set(Array.from({ length: 5 }, (_, i) => Math.round(((n - 1) * i) / 4))),
]
const percent = (n: number, max: number) => (max ? (100 * n) / max : 0)
const tick = (ts: number) => day(ts) + ' · ' + clock(ts)
export function DepthChart({
  m,
  t,
  activity,
  draft,
  owner,
}: {
  m: Market
  t: number
  activity: Activity[]
  draft: Draft
  owner?: string
}) {
  const asset = m.asset
  const live = t < m.closes && !m.result && !m.invalid
  const isSpot = asset === 'XLM' || asset === 'BTC'
  const [mode, select] = useState<Mode>(m.oracle && live ? 'Price' : 'Odds')
  const [window, frame] = useState<Window>('Trades')
  const [minutes, range] = useState<number>(60)
  const [side, setSide] = useState(true)
  const [data, save] = useState<Feed[]>([])
  const [offline, failed] = useState(false)
  const [horizon, limit] = useState(m.version === 4 ? 10 : 100)
  useEffect(() => {
    if (!isSpot || !live) return
    let active = true
    async function refresh() {
      try {
        const current = await (await import('./chain')).observations(asset as 'BTC' | 'XLM')
        if (active) {
          save(current)
          failed(current.length < 2)
        }
      } catch {
        if (active) failed(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 30000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [asset, live, isSpot])
  const fills = useMemo(() => tradeHistory(m, activity), [m, activity])
  const log = useMemo(
    () => (owner ? replay(m, activity, owner)?.log.slice().reverse() : undefined),
    [m, activity, owner],
  )
  const growth = useMemo(() => {
    if (m.version < 2 || phase(m, t) !== 'Open' || draft.amount <= 0) return []
    const points: Point[] = []
    for (let i = 0; i <= 20; i++) {
      const amount = (horizon * (i || 1)) / 20
      const row = growthPreview(m, draft.yes, draft.amount, amount, t)
      if (!row) return []
      const credit = i ? row.credit : 0
      points.push({
        x: i * 5,
        y: i ? row.after : row.current,
        title: fmt(i ? amount : 0) + ' XLM · ' + (draft.yes ? 'No' : 'Yes'),
        note: '+' + fmt(credit, 7) + ' credit',
      })
    }
    return points
  }, [m, draft, horizon, live, m.version === 4 ? t : t < m.opens])
  const feed = data.filter((p) => p.time >= (data.at(-1)?.time ?? 0) - minutes * 60)
  const tabs: Mode[] = ['Odds']
  if (isSpot && live) tabs.push('Price')
  tabs.push('Volume')
  if (growth.length) tabs.push('Growth')
  if (log?.length) tabs.push('Position')
  const current: Mode =
    mode === 'Price' && feed.length >= 2 && live
      ? 'Price'
      : mode !== 'Price' && tabs.includes(mode)
        ? mode
        : 'Odds'
  const { samples, trades, total, yes, start, end } = windowedOdds(m, fills, window, t)
  const tradesAxis = window === 'Trades'
  const seen = trades.length
  const value = tradeValue(total)
  const axes = tradesAxis
    ? scaleIndexes(samples.length).map((i) =>
        i === 0 ? 'Start' : samples[i].action ? '#' + i : 'Latest',
      )
    : [0, 0.25, 0.5, 0.75, 1].map((i) =>
        end - start >= 4 * 86400
          ? day(start + i * (end - start))
          : end - start > 86400
            ? tick(start + i * (end - start))
            : clock(start + i * (end - start)),
      )
  let title = fmt(m.yesPct, 2) + '%',
    unit = 'Yes',
    axis = pct
  let delta = m.yesPct - samples[0].price
  let change = signed(delta) + ' pp'
  let points: Point[] = samples.map((s, i) => ({
    x:
      tradesAxis || start === end
        ? percent(i, samples.length - 1)
        : percent(s.time - start, end - start),
    y: s.price,
    title: tick(s.time),
    note: s.amount
      ? money(s.amount) + ' · ' + (s.side ? 'Yes' : 'No')
      : s.action === 'take_back'
        ? 'Take Back'
        : i
          ? 'Pool odds'
          : 'Opening odds',
  }))
  let labels = axes
  const volCaption = seen + ' ' + (seen === 1 ? 'trade' : 'trades') + ' · ' + value + ' XLM'
  let left = volCaption,
    right = 'Pool odds'
  if (current === 'Volume') {
    const bars = volumeBars(trades, start, end, tradesAxis)
    title = value
    unit = 'XLM'
    axis = axisValue
    change = ''
    points = bars.map((b, i) => ({
      x: percent(i + 0.5, bars.length),
      y: b.yes + b.no,
      yes: b.yes,
      no: b.no,
      title: tick(b.time),
      note: fmt(b.yes) + ' Yes · ' + fmt(b.no) + ' No',
    }))
    if (tradesAxis) labels = scaleIndexes(bars.length).map((i) => '#' + (i * Math.ceil(seen / 32) + 1))
    left = 'Yes · ' + money(yes)
    right = 'No · ' + money(total - yes)
  } else if (current === 'Price') {
    const last = feed.at(-1)!
    title = price(last.price)
    unit = asset
    axis = price
    delta = 100 * (last.price / feed[0].price - 1)
    change = signed(delta) + '%'
    points = feed.map((f) => ({
      x: percent(f.time - feed[0].time, last.time - feed[0].time),
      y: f.price,
      title: tick(f.time),
      note: 'Reflector · USD',
    }))
    labels = scaleIndexes(feed.length).map((i) => clock(feed[i].time))
    left = 'Reflector · ' + clock(last.time)
    right =
      offline || t - last.time > 360
        ? 'Last observation'
        : m.oracle && m.target
          ? 'Open ' + price(m.target)
          : 'USD · 5 min intervals'
  } else if (current === 'Growth') {
    points = growth
    const due = growth.at(-1)!.y
    title = fmt(due, 4)
    unit = 'XLM'
    delta = due - growth[0].y
    change = '+' + fmt(delta, 4)
    axis = axisValue
    labels = [0, 0.25, 0.5, 0.75, 1].map((k) => fmt(horizon * k))
    left = money(draft.amount) + ' on ' + (draft.yes ? 'Yes' : 'No')
    right = 'Next ' + (draft.yes ? 'No' : 'Yes') + ' order · XLM'
  } else if (current === 'Position' && log) {
    const key = side ? 'yes' : 'no'
    const history = [{ x: 0, y: 0, title: 'Before first trade', note: 'Trader payout' }]
    log.forEach((row, i) =>
      history.push({
        x: percent(i + 1, log.length),
        y: row[key],
        title: tick(row.event.time),
        note: row.event.address === owner ? 'Your position' : 'Pool change',
      }),
    )
    points = history
    title = fmt(history.at(-1)!.y, 4)
    unit = 'XLM'
    axis = axisValue
    change = ''
    labels = scaleIndexes(history.length).map((i) => (i ? '#' + i : 'Start'))
    left = 'If ' + (side ? 'Yes' : 'No') + ' wins'
    right = 'Excludes LP shares'
  }
  return (
    <section className="panel graph depthPanel">
      <div className="depthTop">
        <div className="depthTabs graphChoice" role="group" aria-label="Chart metric">
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={current === tab}
              disabled={tab === 'Price' && feed.length < 2}
              onClick={() => select(tab)}
            >
              {tab}
            </button>
          ))}
        </div>
        <div className="depthIntervals" role="group" aria-label="Chart range">
          {current === 'Price'
            ? ranges.map((n) => (
                <button key={n} aria-pressed={n === minutes} onClick={() => range(n)}>
                  {n === 60 ? '1h' : n + 'm'}
                </button>
              ))
            : current === 'Growth'
              ? (m.version === 4
                  ? [5, 10, 25, 50, 100].filter((n) => growthPreview(m, draft.yes, draft.amount, n, t))
                  : [50, 100, 500]
                ).map((n) => (
                  <button key={n} aria-pressed={n === horizon} onClick={() => limit(n)}>
                    {n} XLM
                  </button>
                ))
              : current === 'Position'
                ? [true, false].map((b) => (
                    <button key={String(b)} aria-pressed={side === b} onClick={() => setSide(b)}>
                      {b ? 'Yes' : 'No'}
                    </button>
                  ))
                : windows.map((k) => (
                    <button key={k} aria-pressed={k === window} onClick={() => frame(k)}>
                      {k}
                    </button>
                  ))}
        </div>
      </div>
      <div className="depthTitle">
        <h2>
          {title}
          <span>{unit}</span>
        </h2>
        {change && (
          <strong className={delta < 0 ? 'red' : delta > 0 ? 'green' : ''}>
            {delta < 0 ? <ArrowDownRight size={14} /> : delta > 0 ? <ArrowUpRight size={14} /> : null}
            {change}
          </strong>
        )}
        {current === 'Growth' && <small>Projected payout</small>}
      </div>
      {current === 'Volume' && !seen ? (
        <div className="depthBlank">No trades in this period</div>
      ) : (
        <Plot
          key={current + window + minutes + horizon}
          mode={current}
          points={points}
          axis={axis}
          labels={labels}
          negative={current === 'Position' ? !side : delta < 0}
        />
      )}
      <div className={'depthFoot ' + (current === 'Volume' ? 'flow' : '')}>
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </section>
  )
}

function tradeValue(n: number) {
  return fmt(n, n < 1 ? 7 : 2)
}

type LiquidityTab = 'Depth' | 'Liquidity' | 'Exit vault'
function Ladder({ m, draft, pick }: { m: Market; draft: Draft; pick: (next: Draft) => void }) {
  const sizes = [5, 10, 25, 50, 100]
  if (draft.amount > 0 && !sizes.includes(draft.amount) && sizedOrder(m, draft.yes, draft.amount))
    sizes.push(draft.amount)
  sizes.sort((a, b) => a - b)
  const cap = sizes.at(-1)!
  function priceCell(amount: number, yes: boolean) {
    const quote = sizedOrder(m, yes, amount)
    const active = draft.yes === yes && draft.amount === amount
    const side = yes ? 'Yes' : 'No'
    const impact = quote?.impact
    return (
      <button
        type="button"
        className={yes ? 'depthBid' : 'depthAsk'}
        aria-label={
          side + ' · ' + money(amount) + (quote ? ' · ' + money(quote.payout) + ' payout' : '')
        }
        aria-pressed={active}
        disabled={!quote}
        onClick={() => pick({ yes, amount })}
      >
        <i aria-hidden style={{ width: percent(amount, cap) + '%' }} />
        <b>{quote ? fmt(quote.payout, quote.payout < 1 ? 7 : 3) : '—'}</b>
        {impact != null && <small>{pct(impact)}</small>}
      </button>
    )
  }
  return (
    <>
      <div className="depthRow depthHeader">
        <span>Yes payout</span>
        <span>Stake</span>
        <span>No payout</span>
      </div>
      {sizes.map((a) => (
        <div className="depthRow" key={a}>
          {priceCell(a, true)}
          <span>{fmt(a, 7)}</span>
          {priceCell(a, false)}
        </div>
      ))}
      <div className="depthFoot">
        <span>Stake & payout in XLM</span>
        <span>% price impact</span>
      </div>
    </>
  )
}

function Split({ a, b }: { a: number; b: number }) {
  return (
    <div className="depthSplit" aria-hidden="true">
      <i style={{ width: percent(a, a + b) + '%' }} />
    </div>
  )
}

export function LiquidityDepth({
  m,
  t,
  p,
  draft,
  pick,
}: {
  m: Market
  t: number
  p?: Position
  draft: Draft
  pick: (next: Draft) => void
}) {
  const live = phase(m, t) === 'Open'
  const tabs: LiquidityTab[] = ['Liquidity', 'Exit vault']
  if (live && m.yesUnits && m.noUnits) tabs.unshift('Depth')
  const [tab, show] = useState<LiquidityTab>()
  const selected = tab && tabs.includes(tab) ? tab : tabs[0]
  const { lpYes, lpNo, share, spent } = liquidity(m, p)
  const vault = m.vault ?? 0
  const total = m.vaultTotal ?? (m.vaultOpen ? vault : undefined)
  return (
    <section className="panel depthLiquidity">
      <div className="depthTop">
        <h3>
          <Layers3 size={17} />
          Pool
        </h3>
        <div className="depthTabs" role="group" aria-label="Pool data">
          {tabs.map((k) => (
            <button key={k} aria-pressed={selected === k} onClick={() => show(k)}>
              {k}
            </button>
          ))}
        </div>
      </div>
      {selected === 'Depth' ? (
        <Ladder {...{ m, draft, pick }} />
      ) : selected === 'Liquidity' ? (
        <>
          <div className="depthAmounts">
            <div>
              <small>Opening liquidity</small>
              <b>{money(m.seeded)}</b>
            </div>
            <div>
              <small>Pool reserve</small>
              <b>{money(m.reserve)}</b>
            </div>
          </div>
          {[true, false].map((yes) => {
            const lp = yes ? lpYes : lpNo
            const claims = yes ? m.yesFace : m.noFace
            return (
              <div key={String(yes)} className="depthOutcome">
                <strong className={yes ? 'green' : 'red'}>{yes ? 'Yes' : 'No'} wins</strong>
                <Split a={lp} b={claims} />
                <div className="depthFoot">
                  <span>LPs · {money(lp)}</span>
                  <span>Claims · {money(claims)}</span>
                </div>
              </div>
            )
          })}
          {m.version === 4 && <Stat label="LP fees in reserve">{money(m.lpFees ?? 0)}</Stat>}
          {share > 0 && <Stat label="Your LP share">{pct(share * 100)}</Stat>}
        </>
      ) : (
        <>
          <div className="depthAmounts">
            <div>
              <small>{live && m.version !== 4 ? 'Available for exits' : 'Unspent funds'}</small>
              <b>{money(vault)}</b>
            </div>
            <div>
              <small>Vault deposits</small>
              <b>{total != null ? money(total) : '—'}</b>
            </div>
          </div>
          {spent != null && (
            <div className="depthOutcome">
              <Split a={vault} b={spent} />
              <div className="depthFoot">
                <span>Unspent · {pct(percent(vault, total || 0))}</span>
                <span>Paid for exits · {money(spent)}</span>
              </div>
            </div>
          )}
          {m.version === 4 && !!total && (
            <Stat label="Capital floor">
              {fmt(m.floorBps! / 100)}% · {money((total * m.floorBps!) / 10000)}
            </Stat>
          )}
          <Stat label="Cash out">
            {live && vault > 0 ? (m.version === 4 ? 'Subject to a bid' : 'Open') : 'Closed'}
          </Stat>
          <Stat label="Vault funding">{m.vaultOpen && (live || t < m.opens) ? 'Open' : 'Closed'}</Stat>
          {!!p?.vault && (
            <Stat label="Your deposit">
              {money(p.vault)}
              {total ? ' · ' + pct(percent(p.vault, total)) : ''}
            </Stat>
          )}
        </>
      )}
    </section>
  )
}

type Payouts = { yes: number; no: number; refund: number }
function Comparison({ p, next, caption }: { p?: Position; next: Payouts; caption: string }) {
  const original: Payouts = {
    yes: p?.yes ?? 0,
    no: p?.no ?? 0,
    refund: p?.refundable ?? (p?.deposited || 0) + (p?.seeded || 0),
  }
  return (
    <div className="depthCompare">
      <div>
        <span>{caption}</span>
        <span>Now</span>
        <span>After</span>
      </div>
      {(['yes', 'no', 'refund'] as const).map((k) => (
        <div key={k}>
          <span>{{ yes: 'If Yes', no: 'If No', refund: 'Refund' }[k]}</span>
          <span>{tradeValue(original[k])}</span>
          <b className={next[k] > original[k] ? 'green' : next[k] < original[k] ? 'red' : ''}>
            {tradeValue(next[k])}
          </b>
        </div>
      ))}
    </div>
  )
}

export function Simulation({
  m,
  p,
  kind,
  q,
  yes,
  amount,
  place,
  destination,
  destinationPosition,
  bps,
}: {
  m: Market
  p?: Position
  kind: string
  q: Quote
  yes: boolean
  amount: number
  place: number
  destination?: Market
  destinationPosition?: Position
  bps?: number
}) {
  if (m.version < 2 || q.eligible === false) return null
  const target = kind === 'reuse' ? destination : kind === 'buy' ? m : null
  const order =
    target && target.version === m.version
      ? sizedOrder(
          target,
          yes,
          kind === 'buy' ? amount : place,
          kind === 'buy' ? p : destinationPosition,
        )
      : null
  const matched = order?.payout === q.payout ? order : null
  const next =
    kind === 'buy'
      ? matched?.position
      : p
        ? kind === 'cashout'
          ? cashoutProjection(m, p, q, bps)
          : releaseProjection(m, p, amount, q, kind === 'switch' ? yes : undefined)
        : null
  if (!next && !matched) return null
  return (
    <div className="depthSimulation">
      {matched && target && (
        <details>
          <summary>
            Price impact <strong>{matched.impact == null ? '—' : pct(matched.impact)}</strong>
          </summary>
          <Stat label="Cost per 1 XLM payout">{money(matched.effective)}</Stat>
          <Stat label="Before size impact">{money(matched.spot)}</Stat>
          <Stat label="Yes odds">
            {pct(target.yesPct)} → {pct(matched.yesPct)}
          </Stat>
        </details>
      )}
      {next && (
        <details open={kind !== 'buy'}>
          <summary>Position after trade · XLM</summary>
          <Comparison p={p} next={next} caption={kind === 'reuse' ? '#' + m.id : 'Outcome'} />
          {kind === 'reuse' && matched && destination && (
            <Comparison
              p={destinationPosition}
              next={matched.position}
              caption={'#' + destination.id}
            />
          )}
        </details>
      )}
    </div>
  )
}
