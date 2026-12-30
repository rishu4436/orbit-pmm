import { useMemo, useState, useEffect } from 'react'
import {
  ArrowRight,
  Bookmark,
  ChevronDown,
  Clock3,
  Flame,
  Layers,
  LayoutGrid,
  Plus,
  Search,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react'
import { Chart, Token, Dialog } from './visual'
import { series, fmt, phase, route, timeLeft, key, visibleMarkets, roundWindow } from './util'
import type { Market, Snapshot } from './model'

import { categories, category, marketStats, ranked, title } from './discovery'
import { roundLabel } from './util'
import { Clapperboard, Trophy, Landmark, Cpu, TrendingUp, Radio } from 'lucide-react'

export function SymbolMark({ m }: { m: Market }) {
  const tag = category(m)
  const glyph = { Technology: Cpu, Sports: Trophy, Politics: Landmark, Entertainment: Clapperboard }[
    tag
  ]
  const Glyph = glyph ?? Radio
  if (!glyph) return <Token asset={m.asset} size={37} />
  return (
    <div className={'categoryMark ' + tag}>
      <Glyph size={20} />
    </div>
  )
}
const tabs = [
  ['All markets', LayoutGrid],
  ['Trending', TrendingUp],
  ['Live', Flame],
  ['Rounds', Timer],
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
  volume,
}: {
  m: Market
  s: Snapshot
  t: number
  active: boolean
  volume: number
  save: () => void
}) {
  const live = phase(m, t) === 'Open'
  const y = Math.round(m.yesPct)
  return (
    <article className="marketCard">
      <div className="row cardTop">
        <SymbolMark m={m} />
        <h3>
          <small className="cardKicker">
            {m.oracle
              ? roundLabel(m) + ' · Reflector'
              : m.question.startsWith('[Demo]')
                ? 'Testnet example'
                : category(m)}{' '}
            {m.review && m.review.count > 1 ? ' · ' + m.review.count + ' outcomes' : ''} {live && <i />}
          </small>
          <a href={route(m)} className="cover">
            {title(m)}
          </a>
          {m.oracle && <small className="roundWindow">{roundWindow(m)}</small>}
        </h3>
        <Book active={active} onClick={save} />
      </div>
      <div className="oddsline">
        <div>
          <strong>{m.invalid ? 'Void' : m.result ? m.result.toUpperCase() : y + '%'}</strong>
          <small>{m.invalid ? 'Refund' : m.result ? 'Won' : 'Yes'}</small>
        </div>
        <div className={m.yesPct >= 50 ? 'green' : 'red'}>
          <Chart values={series(m, s.activity)} />
        </div>
      </div>
      {live ? (
        <div className="pair">
          <a href={route(m) + '/yes'} className="yes">
            Yes <b>{y}%</b>
          </a>
          <a href={route(m) + '/no'} className="no">
            No <b>{100 - y}%</b>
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
          {fmt(volume, 1)} XLM vol.
        </span>
        {m.version >= 3 && <b>V{m.version}</b>}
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
    [topic, pick] = useState('All'),
    [period, duration] = useState('All rounds'),
    [limit, setLimit] = useState(9)
  useEffect(() => {
    setLimit(9)
  }, [tab, query, sort, topic, period])
  const minute = Math.floor(t / 60)
  const stats = useMemo(() => marketStats(s.activity, minute * 60 + 59), [s.activity, minute])
  const picks = visibleMarkets(s, tab, query, sort, saved, t).filter((m) =>
    tab === 'Rounds'
      ? m.oracle && (period === 'All rounds' || roundLabel(m) === period)
      : topic === 'All' || category(m) === topic,
  )
  const list = ranked(
    tab === 'Trending' ? picks.filter((m) => !!stats.get(key(m))?.day) : picks,
    stats,
    t,
    tab === 'Trending' && sort === 'Featured' ? 'Trending' : sort,
  )
  function chooseTab(k: string) {
    setTab(k)
    pick('All')
    duration('All rounds')
    if (k === 'All markets' || k === 'Trending') setSort('Featured')
  }
  const activeRounds = s.markets.some((m) => m.oracle && phase(m, t) === 'Open')
  return (
    <section id="markets" className="wrap listing">
      <div className="line marketHeader">
        <h2>
          Markets <small className="marketCount">{list.length}</small>
        </h2>
        <button className="ghost create" onClick={create}>
          <Plus size={17} /> Create market
        </button>
      </div>
      <div className="line toolbar">
        <div className="row tabs">
          {tabs.map(([k, I]) => (
            <button key={k} onClick={() => chooseTab(k)} aria-pressed={tab === k}>
              <I size={16} />
              {k}
            </button>
          ))}
          {!tabs.some(([k]) => k === tab) && (
            <button aria-pressed="true" onClick={() => chooseTab('All markets')}>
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
      <div
        className="topics"
        role="group"
        aria-label={tab === 'Rounds' ? 'Round duration' : 'Categories'}
      >
        {tab === 'Rounds'
          ? ['All rounds', '5 min', '15 min', '1 hour', '1 day'].map((p) => (
              <button key={p} aria-pressed={period === p} onClick={() => duration(p)}>
                {p}
              </button>
            ))
          : ['All', ...categories].map((c) => (
              <button key={c} aria-pressed={topic === c} onClick={() => pick(c)}>
                {c}
              </button>
            ))}
      </div>
      {tab === 'Rounds' && !activeRounds && (
        <div className="roundNote">
          <Timer size={17} />
          <span>
            No active price round. Automation is paused.{' '}
            <a href="#market/2/10">View a settled round ↗</a>
          </span>
        </div>
      )}
      {tab === 'Trending' && sort === 'Featured' && (
        <p className="trendNote">
          Ranked by 24-hour trading volume with double weight for the last hour.
        </p>
      )}
      {filters && (
        <Dialog title="Filter markets" close={() => setFilters(false)}>
          <label className="field">
            Show
            <select value={tab} onChange={(e) => chooseTab(e.target.value)}>
              {[...tabs.map(([k]) => k), 'Upcoming', 'Ended', 'Pilot'].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {['Featured', 'Volume', 'Ending soon', 'Most liquidity', 'Newest'].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <div className="row">
            <button
              className="ghost"
              onClick={() => {
                chooseTab('All markets')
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
              volume={stats.get(key(m))?.volume ?? 0}
              active={saved.includes(key(m))}
              save={() => toggle(m)}
            />
          ))}
        </div>
      ) : (
        <Empty
          title={
            tab === 'Rounds' && !query
              ? 'No ' + period.toLowerCase().replace('all rounds', 'price') + ' rounds yet'
              : tab === 'Trending' && !query
                ? 'No predictions in the last 24 hours'
                : tab === 'Saved' && !query
                  ? 'No saved markets yet'
                  : 'No matching markets'
          }
          note={tab === 'Saved' ? 'Use the bookmark on a market to save it here.' : undefined}
        >
          <button
            className="ghost"
            onClick={() => {
              chooseTab('All markets')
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
