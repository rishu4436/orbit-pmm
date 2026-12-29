import { useState, useEffect } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  Clock3,
  Flame,
  Layers,
  LayoutGrid,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react'
import { Chart, Token, Stellar, Dialog } from './visual'
import { series, fmt, phase, route, timeLeft, key, visibleMarkets, roundWindow } from './util'
import type { Market, Snapshot } from './model'

export function Hero({ guide, explore }: { guide: () => void; explore: () => void }) {
  return (
    <section className="hero wrap">
      <div className="planet">
        <img src="/ring.webp" fetchPriority="high" alt="" />
      </div>
      <div className="intro">
        <div className="overline">
          <Stellar size={17} /> Powered by Stellar
        </div>
        <h1>
          Predict the future.
          <br />
          <span>Keep your upside.</span>
        </h1>
        <p>Lock in your minimum winning payout and watch it grow as others trade the opposite side.</p>
        <div className="row calls">
          <button className="primary" onClick={explore}>
            Explore markets <ArrowDown size={17} />
          </button>
          <button className="watch" onClick={guide}>
            <i>
              <Play size={11} fill="currentColor" />
            </i>
            How it works
          </button>
        </div>
      </div>
    </section>
  )
}
const tabs = [
  ['All markets', LayoutGrid],
  ['Live', Flame],
  ['15 min', Timer],
  ['Saved', Bookmark],
] as const
export function Book({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      className={'icon save ' + (active ? 'on' : '')}
      aria-label={active ? 'Remove bookmark' : 'Save market'}
      aria-pressed={active}
      onClick={onClick}
    >
      <Bookmark size={19} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
function Card({
  m,
  s,
  t,
  active,
  save,
}: {
  m: Market
  s: Snapshot
  t: number
  active: boolean
  save: () => void
}) {
  const live = phase(m, t) === 'Open'
  const y = Math.round(m.yesPct)
  return (
    <article className="marketCard">
      <div className="row cardTop">
        <Token asset={m.asset} />
        <h3>
          <a href={route(m)} className="cover">
            {m.question}
          </a>
          {m.oracle && <small className="roundWindow">{roundWindow(m)}</small>}
        </h3>
        <Book active={active} onClick={save} />
      </div>
      <div className="oddsline">
        <div>
          <strong>{m.result ? m.result.toUpperCase() : y + '%'}</strong>
          <small>{m.result ? 'Won' : 'Yes'}</small>
        </div>
        <div className={m.yesPct >= 50 ? 'green' : 'red'}>
          <Chart values={series(m, s.activity)} />
        </div>
      </div>
      {live ? (
        <div className="pair">
          <a href={route(m) + '/yes'} className="yes">
            Yes <ArrowUpRight size={16} />
          </a>
          <a href={route(m) + '/no'} className="no">
            No <ArrowUpRight size={16} style={{ transform: 'rotate(90deg)' }} />
          </a>
        </div>
      ) : (
        <a className="ghost details" href={route(m)}>
          {phase(m, t) === 'Seeding' ? 'Provide liquidity' : 'View market'}
          <ArrowRight size={16} />
        </a>
      )}
      <div className="line cardFoot">
        <span>
          <Layers />
          {fmt(m.reserve, 1)} XLM
        </span>
        {m.oracle && <b>15 min</b>}
        {m.version === 1 && s.markets.some((a) => a.version === 2) && <b>V1</b>}
        <span>
          <Clock3 />
          {timeLeft(m, t)}
        </span>
      </div>
    </article>
  )
}
export function Empty({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children?: React.ReactNode
}) {
  return (
    <div className="empty">
      <img src="/mark.svg" alt="" width="52" />
      <h3>{title}</h3>
      {note && <p>{note}</p>}
      {children}
    </div>
  )
}
export function Markets({
  s,
  t,
  saved,
  toggle,
  create,
}: {
  s: Snapshot
  t: number
  saved: string[]
  toggle: (m: Market) => void
  create: () => void
}) {
  const [tab, setTab] = useState('All markets'),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState('Featured'),
    [filters, setFilters] = useState(false),
    [limit, setLimit] = useState(9)
  useEffect(() => {
    setLimit(9)
  }, [tab, query, sort])
  const list = visibleMarkets(s, tab, query, sort, saved, t)
  return (
    <section id="markets" className="wrap listing">
      <div className="line marketHeader">
        <h2>Markets</h2>
        <button className="ghost create" onClick={create}>
          <Plus size={17} /> Create market
        </button>
      </div>
      <div className="line toolbar">
        <div className="row tabs">
          {tabs.map(([k, I]) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k}>
              <I size={16} />
              {k}
            </button>
          ))}
          {!tabs.some(([k]) => k === tab) && (
            <button aria-pressed="true" onClick={() => setTab('All markets')}>
              {tab}
              <X size={15} />
            </button>
          )}
        </div>
        <div className="row searchRow">
          <label className="search">
            <Search size={17} />
            <input
              type="search"
              value={query}
              aria-label="Search markets"
              placeholder="Search markets"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            className={'ghost filter ' + (sort !== 'Featured' ? 'on' : '')}
            aria-label="Filter and sort"
            onClick={() => setFilters(true)}
          >
            <SlidersHorizontal size={17} />
            <span>{sort === 'Featured' ? 'Filter' : sort}</span>
            <ChevronDown size={14} />
          </button>
        </div>
      </div>
      {filters && (
        <Dialog title="Filter markets" close={() => setFilters(false)}>
          <label className="field">
            Show
            <select value={tab} onChange={(e) => setTab(e.target.value)}>
              {[...tabs.map(([k]) => k), 'Upcoming', 'Ended', 'Pilot'].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {['Featured', 'Ending soon', 'Most liquidity', 'Newest'].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <div className="row">
            <button
              className="ghost"
              onClick={() => {
                setTab('All markets')
                setQuery('')
                setSort('Featured')
              }}
            >
              Reset
            </button>
            <button className="primary grow" onClick={() => setFilters(false)}>
              Show {list.length} markets
            </button>
          </div>
        </Dialog>
      )}
      {list.length ? (
        <div className="cardgrid">
          {list.slice(0, limit).map((m) => (
            <Card
              key={key(m)}
              {...{ s, t, m }}
              active={saved.includes(key(m))}
              save={() => toggle(m)}
            />
          ))}
        </div>
      ) : (
        <Empty
          title={tab === 'Saved' && !query ? 'No saved markets yet' : 'No matching markets'}
          note={tab === 'Saved' ? 'Use the bookmark on a market to save it here.' : undefined}
        >
          <button
            className="ghost"
            onClick={() => {
              setTab('All markets')
              setQuery('')
            }}
          >
            See all markets
          </button>
        </Empty>
      )}
      {limit < list.length && (
        <button className="ghost more" onClick={() => setLimit((v) => v + 9)}>
          Show more <ChevronDown size={16} />
        </button>
      )}
    </section>
  )
}
