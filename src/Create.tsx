import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { PERIODS, TICKERS, type Period, type Ticker } from '../rounds/schedule'
import type { Action, Snapshot, Wallet } from './model'
import { now, stamp } from './util'
import { Token } from './visual'
import {
  byteLength,
  categories,
  intervalMarket,
  intervalSlots,
  reviewDraft,
  reviewedMarket,
  validateArbiter,
  type Rules,
} from './creation'
import './create.css'

type Props = { review: (a: Action) => void; draft: Action | null; w: Wallet; s: Snapshot }
const formats = ['Yes / No', 'Multi-outcome', 'Price round'] as const
type Format = (typeof formats)[number]
const duration = (seconds: number) =>
  seconds >= 86400
    ? seconds / 86400 + (seconds === 86400 ? ' day' : ' days')
    : seconds >= 3600
      ? seconds / 3600 + (seconds === 3600 ? ' hour' : ' hours')
      : seconds / 60 + ' min'
function localDate(time: number) {
  if (!Number.isFinite(time)) return ''
  const date = new Date(time * 1000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function ClockChoice({
  label,
  value,
  min,
  max,
  change,
}: {
  label: string
  value: number
  min: number
  max: number
  change: (time: number) => void
}) {
  return (
    <label>
      {label}
      <input
        type="datetime-local"
        required
        value={localDate(value)}
        min={localDate(min)}
        max={localDate(max)}
        onChange={(e) => change(new Date(e.target.value).getTime() / 1000)}
      />
    </label>
  )
}
function Count({ value, max }: { value: string; max: number }) {
  const size = byteLength(value)
  if (size < max * 0.75) return null
  return (
    <small className={size > max ? 'red' : ''}>
      {size} / {max} bytes
    </small>
  )
}

function Resolution({ d, update, multi }: { d: Rules; update: (p: Partial<Rules>) => void; multi: boolean }) {
  const windows = [60, 300, 900, 3600, 21600, 86400]
  const gracePeriods = [300, 900, 3600, 21600, 86400, 259200, 604800]
  const max = now() + 90 * 86400 - d.grace
  const prefix = '[' + d.category + '] ' + d.question.trim()
  const longest = multi
    ? d.outcomes
        .map((o) => prefix + ' · ' + o.trim())
        .reduce((x, y) => (byteLength(x) > byteLength(y) ? x : y), prefix)
    : prefix
  return (
    <>
      <div className="createQuestion">
        <label>
          <span>
            Question <Count value={longest} max={180} />
          </span>
          <input
            type="text"
            required
            value={d.question}
            maxLength={180}
            placeholder={multi ? 'Who will win the final?' : 'Will the home team win?'}
            onChange={(e) => update({ question: e.target.value })}
          />
        </label>
        <label>
          Category
          <select
            value={d.category}
            onChange={(e) => update({ category: e.target.value as Rules['category'] })}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      {multi && (
        <div className="createOutcomes">
          <div className="line">
            <strong>Outcomes</strong>
            <button
              type="button"
              disabled={d.outcomes.length >= 6}
              onClick={() => update({ outcomes: [...d.outcomes, ''] })}
            >
              <Plus size={14} />
              Add outcome
            </button>
          </div>
          <div className="createPair">
            {d.outcomes.map((o, i) => (
              <div className="createChoice" key={i}>
                <small>{i + 1}</small>
                <input
                  aria-label={'Outcome ' + (i + 1)}
                  required
                  value={o}
                  maxLength={180}
                  onChange={(e) =>
                    update({ outcomes: d.outcomes.map((v, index) => (index === i ? e.target.value : v)) })
                  }
                  placeholder={'Outcome ' + (i + 1)}
                />
                {d.outcomes.length > 2 && (
                  <button
                    type="button"
                    aria-label={'Remove outcome ' + (i + 1)}
                    onClick={() => update({ outcomes: d.outcomes.filter((_, j) => i !== j) })}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="createPair createDates">
        <ClockChoice
          label="Trading opens · local"
          value={d.opens}
          min={now() + 1}
          max={max - 60}
          change={(opens) => update({ opens })}
        />
        <ClockChoice
          label="Trading closes · local"
          value={d.closes}
          min={d.opens + 60}
          max={max}
          change={(closes) => update({ closes })}
        />
      </div>
      <div className="createSection">Resolution</div>
      <label>
        <span>
          Evidence source <Count value={d.source.trim()} max={256} />
        </span>
        <input
          required
          value={d.source}
          maxLength={256}
          placeholder="Official source or URL"
          onChange={(e) => update({ source: e.target.value })}
        />
      </label>
      <label>
        <span>
          Resolution rules <Count value={d.rules.trim()} max={512} />
        </span>
        <textarea
          required
          rows={2}
          value={d.rules}
          maxLength={512}
          onChange={(e) => update({ rules: e.target.value })}
          placeholder={
            multi
              ? 'How is the winner chosen? What happens in a tie?'
              : 'What counts as a Yes, No or invalid result?'
          }
        />
      </label>
      <label>
        Independent arbiter
        <input
          required
          type="text"
          minLength={56}
          maxLength={56}
          pattern="G[A-Z2-7]{55}"
          spellCheck={false}
          value={d.arbiter}
          onChange={(e) => update({ arbiter: e.target.value.trim() })}
          placeholder="G… · Stellar Testnet address"
        />
      </label>
      <div className="createPair">
        <label>
          Challenge window
          <select value={d.window} onChange={(e) => update({ window: +e.target.value })}>
            {windows
              .filter((v) => v < d.grace)
              .map((v) => (
                <option key={v} value={v}>
                  {duration(v)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Refund after close
          <select
            value={d.grace}
            onChange={(e) => {
              const grace = +e.target.value
              update({
                grace,
                window: d.window < grace ? d.window : windows.filter((v) => v < grace).at(-1)!,
              })
            }}
          >
            {gracePeriods.map((v) => (
              <option key={v} value={v}>
                {duration(v)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  )
}

const pageSize = 6
const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const clock = (t: number) =>
  new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
function Round({ s, draft, review }: Pick<Props, 's' | 'draft' | 'review'>) {
  const edit = draft?.type === 'interval' ? draft : null
  const [asset, pair] = useState<Ticker>(edit?.asset ?? 'XLM')
  const [period, range] = useState<Period>(PERIODS.find((n) => n === edit?.seconds) ?? 900)
  const [time, tick] = useState(now)
  useEffect(() => {
    const interval = setInterval(() => tick(now()), 10000)
    return () => clearInterval(interval)
  }, [])
  const slots = useMemo(() => intervalSlots(s.markets, asset, period, time), [s.markets, asset, period, time])
  const [selected, choose] = useState(edit?.opens ?? slots.find((value) => value > time + 90) ?? slots[0])
  const offset = Math.max(0, Math.floor(slots.indexOf(selected) / pageSize)) * pageSize
  const [error, fail] = useState('')
  const valid = slots.includes(selected)
  function pick(a: Ticker, n: Period) {
    pair(a)
    range(n)
    const available = intervalSlots(s.markets, a, n, time)
    choose(available.find((v) => v > time + 90) ?? available[0])
    fail('')
  }
  return (
    <form
      className="createFields"
      onSubmit={(e) => {
        e.preventDefault()
        try {
          review(intervalMarket(s.markets, asset, period, selected, now()))
        } catch (e) {
          fail((e as Error).message)
        }
      }}
    >
      <div className="createPair">
        {TICKERS.map((a) => (
          <button
            className="createAsset"
            aria-label={a + ' / USD'}
            type="button"
            key={a}
            aria-pressed={a === asset}
            onClick={() => pick(a, period)}
          >
            <Token asset={a} size={26} />
            {a} / USD
          </button>
        ))}
      </div>
      <div className="createSwitch" role="group" aria-label="Duration">
        {PERIODS.map((n) => (
          <button type="button" key={n} aria-pressed={n === period} onClick={() => pick(asset, n)}>
            {duration(n)}
          </button>
        ))}
      </div>
      <div className="line createOpenings">
        <strong>Available openings · local</strong>
        <div>
          <input
            type="date"
            aria-label="Opening date"
            min={localDate(slots[0]).slice(0, 10)}
            max={localDate(slots.at(-1) ?? NaN).slice(0, 10)}
            value={valid ? localDate(selected).slice(0, 10) : ''}
            onChange={(e) => {
              const start = new Date(e.target.value + 'T00:00').getTime() / 1000
              const next = slots.find((v) => v >= start)
              if (next != null) {
                choose(next)
                fail('')
              }
            }}
          />
          <button
            type="button"
            className="icon"
            aria-label="Earlier openings"
            disabled={offset === 0}
            onClick={() => {
              choose(slots[offset - pageSize])
              fail('')
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="icon"
            aria-label="Later openings"
            disabled={offset + pageSize >= slots.length}
            onClick={() => {
              choose(slots[offset + pageSize])
              fail('')
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="createSlots">
        {slots.slice(offset, offset + pageSize).map((slot) => (
          <button
            type="button"
            key={slot}
            aria-pressed={selected === slot}
            onClick={() => {
              choose(slot)
              fail('')
            }}
          >
            <small>{day(slot)}</small>
            <b>{clock(slot)}</b>
            {slot === selected && <Check size={14} />}
          </button>
        ))}
      </div>
      <div className="createRoundInfo">
        <strong>Will {asset} finish at or above its opening price?</strong>
        {valid && (
          <span>
            {stamp(selected)} – {stamp(selected + period)}
          </span>
        )}
        <span>Reflector · USD · Refunds 30 min after close if unresolved</span>
      </div>
      <div className="createSubmit">
        {(error || !valid) && <p role="alert">{error || 'Choose an available opening.'}</p>}
        <button type="submit" className="primary full" disabled={!valid}>
          Review round <ArrowRight size={17} />
        </button>
      </div>
    </form>
  )
}

export function CreateForm({ review, draft, w, s }: Props) {
  const custom = draft?.type === 'create' ? draft : null
  const [format, change] = useState<Format>(
    draft?.type === 'interval' ? 'Price round' : custom?.options ? 'Multi-outcome' : 'Yes / No',
  )
  const [d, set] = useState(() => reviewDraft(custom, now()))
  const [error, fail] = useState('')
  const [busy, check] = useState(false)
  function update(patch: Partial<Rules>) {
    set((v) => ({ ...v, ...patch }))
    fail('')
  }
  const multi = format === 'Multi-outcome'
  return (
    <div className="createForm">
      <div className="createSwitch" role="group" aria-label="Market type">
        {formats.map((f) => (
          <button
            type="button"
            disabled={busy}
            key={f}
            aria-pressed={format === f}
            onClick={() => {
              change(f)
              fail('')
            }}
          >
            {f}
          </button>
        ))}
      </div>
      {format === 'Price round' ? (
        <Round {...{ s, draft, review }} />
      ) : (
        <form
          className="createFields"
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            check(true)
            try {
              const action = reviewedMarket(d, multi, w.address, now())
              await validateArbiter(action.arbiter!)
              review(action)
            } catch (e) {
              fail((e as Error).message)
            } finally {
              check(false)
            }
          }}
        >
          <Resolution {...{ d, update, multi }} />
          <div className="createSubmit">
            {error && <p role="alert">{error}</p>}
            <button type="submit" className="primary full" disabled={busy}>
              {busy ? 'Checking arbiter' : 'Review market'}
              <ArrowRight size={17} />
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
