import { useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, Check, MessageCircle } from 'lucide-react'
import type { Activity, Action, Market, Review, Snapshot, Wallet } from './model'
import { CreatorReputation } from './People'
import { traderLink, walletAddress } from './History'
import { clock, explorer, fmt, key, route, short, stamp } from './util'
import './review.css'

type Props = {
  m: Market
  s: Snapshot
  w: Wallet | null
  t: number
  review: (action: Action) => void
  login: () => void
}
type Reviewed = Props & { r: Review }
type Task = 'propose' | 'dispute' | 'adjudicate' | 'finalize'

function sibling(s: Snapshot, m: Market, choice: number) {
  if (!m.review || choice < 1 || choice > m.review.count) return undefined
  const id = m.review.first + choice - 1
  return s.markets.find((other) => other.version === m.version && other.id === id)
}

export function outcomeLabel(s: Snapshot, m: Market, choice: number): string {
  if (choice === 0) return 'Invalid · Refund remaining stakes'
  if ((m.review?.count ?? 1) === 1)
    return choice === 1 ? 'Yes' : choice === 2 ? 'No' : 'Unknown outcome'
  const question = sibling(s, m, choice)?.question
  if (!question) return 'Outcome ' + choice
  // Markets created in Orbit share a question prefix. Keep full names for
  // groups created outside the application with different questions.
  const separator = ' · '
  const split = question.indexOf(separator)
  if (split < 0 || !m.review) return question
  const prefix = question.slice(0, split + separator.length)
  const common = Array.from({ length: m.review.count }, (_, i) => sibling(s, m, i + 1)?.question).every(
    (value) => value?.startsWith(prefix) && value.length > prefix.length,
  )
  return common ? question.slice(prefix.length) : question
}

function Person({ address }: { address: string }) {
  return walletAddress(address) ? (
    <a href={traderLink(address)} title={address}>
      {short(address)}
    </a>
  ) : (
    <a href={explorer('contract', address)} target="_blank" rel="noreferrer" title={address}>
      {short(address)}
    </a>
  )
}

function Reference({ value }: { value: string }) {
  const link = value.replace(/[.,!?]+$/, '')
  try {
    const url = new URL(link)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
      return (
        <>
          <a href={url.href} target="_blank" rel="noreferrer" dir="ltr">
            {link}
            <ArrowUpRight size={13} />
          </a>
          {value.slice(link.length)}
        </>
      )
    }
  } catch {
    /* Display malformed references as plain text. */
  }
  return <>{value}</>
}
function OnChainText({ text }: { text: string }) {
  return (
    <span dir="auto">
      {text
        .trim()
        .split(/(https?:\/\/[^\s]+)/gi)
        .map((value, i) => (i % 2 ? <Reference key={i} value={value} /> : value))}
    </span>
  )
}

function Time({ time }: { time: number }) {
  const when = new Date(time * 1000)
  return (
    <time dateTime={when.toISOString()}>
      {when.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'short',
      })}
    </time>
  )
}

function Tx({ event }: { event: Activity }) {
  return (
    <a
      href={explorer('tx', event.hash)}
      target="_blank"
      rel="noreferrer"
      aria-label={'View transaction · ' + stamp(event.time)}
    >
      {stamp(event.time)} <ArrowUpRight size={13} />
    </a>
  )
}

function windowLength(seconds: number) {
  if (seconds % 86400 === 0) return fmt(seconds / 86400) + (seconds === 86400 ? ' day' : ' days')
  if (seconds % 3600 === 0) return fmt(seconds / 3600) + (seconds === 3600 ? ' hour' : ' hours')
  if (seconds % 60 === 0) return fmt(seconds / 60) + (seconds === 60 ? ' minute' : ' minutes')
  return fmt(seconds) + ' seconds'
}

function Linked({ s, m, r, t }: Reviewed) {
  return (
    <div className="reviewLinks">
      <div className="line">
        <strong>Linked outcomes</strong>
        <small>One winner</small>
      </div>
      {Array.from({ length: r.count }, (_, i) => {
        const target = sibling(s, m, i + 1)
        if (!target)
          return (
            <div className="missingOutcome" key={i}>
              Outcome {i + 1} unavailable
            </div>
          )
        const active = target.id === m.id
        return (
          <a href={route(target)} aria-current={active ? 'page' : undefined} key={target.id}>
            <span>{i + 1}</span>
            <strong dir="auto">{outcomeLabel(s, m, i + 1)}</strong>
            <span>
              {target.invalid
                ? 'Invalid'
                : target.result
                  ? target.result.toUpperCase()
                  : t >= target.deadline
                    ? 'Refund'
                    : !target.seeded
                      ? 'Unfunded'
                      : fmt(target.yesPct, 1) + '% Yes'}
            </span>
            {active ? <Check size={15} /> : <ArrowRight size={15} />}
          </a>
        )
      })}
    </div>
  )
}

function Evidence({
  label,
  actor,
  event,
  choice,
  children,
}: {
  label: string
  actor: string
  event?: Activity
  choice?: string
  children: ReactNode
}) {
  return (
    <article className="reviewHistory">
      <div className="line">
        <strong>{label}</strong>
        {event && <Tx event={event} />}
      </div>
      <div className="reviewSigner">
        <Person address={actor} />
        {choice && (
          <>
            {' '}
            · <bdi>{choice}</bdi>
          </>
        )}
      </div>
      <p>{children}</p>
    </article>
  )
}

function TextField({
  label,
  value,
  set,
  max,
}: {
  label: string
  value: string
  set: (v: string) => void
  max: number
}) {
  const used = new TextEncoder().encode(value.trim()).length
  return (
    <label className="field">
      <span>
        {label}
        <small className={used > max ? 'red' : ''}>
          {used} / {max} bytes
        </small>
      </span>
      <textarea
        value={value}
        aria-label={label}
        aria-invalid={used > max}
        rows={max > 280 ? 3 : 2}
        required
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}

function validText(value: string, limit: number) {
  const text = value.trim()
  return !!text && new TextEncoder().encode(text).length <= limit
}

// The proposal window has to fit *strictly* before the refund deadline.
// Contested outcomes can be adjudicated immediately, even before until.
function nextTask(m: Market, r: Review, t: number): Task | undefined {
  if (m.result || m.invalid || t < m.closes || t >= m.deadline) return
  if (!r.until) return t + r.window < m.deadline ? 'propose' : undefined
  if (r.challenger) return 'adjudicate'
  return t < r.until ? 'dispute' : 'finalize'
}

function ReviewAction({ task, m, s, r, w, login, review }: Reviewed & { task: Task }) {
  const [choice, select] = useState<number>()
  const [reason, write] = useState('')
  const resolver = w?.address === m.resolver,
    arbiter = w?.address === r.arbiter
  const base = { version: m.version, id: m.id }
  if (!w) {
    const label = {
      propose: 'Connect resolver wallet',
      adjudicate: 'Connect arbiter wallet',
      dispute: 'Connect to challenge',
      finalize: 'Connect to finalize',
    }[task]
    return (
      <button className="ghost reviewLogin" onClick={login}>
        {label}
      </button>
    )
  }
  if (
    (task === 'propose' && !resolver) ||
    (task === 'adjudicate' && !arbiter) ||
    (task === 'dispute' && (arbiter || resolver))
  )
    return null
  if (task === 'finalize')
    return (
      <button className="primary reviewLogin" onClick={() => review({ ...base, type: 'finalize' })}>
        Finalize result <ArrowRight size={16} />
      </button>
    )
  const canChoose = task !== 'dispute'
  const ready = validText(reason, 512) && (!canChoose || choice != null)
  const field = {
    propose: 'Evidence',
    dispute: 'Reason for challenge',
    adjudicate: 'Reason for ruling',
  }[task]
  return (
    <form
      className="reviewForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        const text = reason.trim()
        if (task === 'dispute') review({ ...base, type: 'dispute', text })
        else if (choice != null) review({ ...base, type: task, choice, text })
      }}
    >
      {canChoose && (
        <fieldset>
          <legend>{task === 'propose' ? 'Proposed outcome' : 'Final outcome'}</legend>
          {[...Array.from({ length: Math.max(2, r.count) }, (_, i) => i + 1), 0].map((i) => {
            const disabled = i > 0 && r.count > 1 && !sibling(s, m, i)
            return (
              <label key={i}>
                <input
                  type="radio"
                  name="reviewChoice"
                  checked={choice === i}
                  disabled={disabled}
                  value={i}
                  onChange={() => select(i)}
                />
                <bdi>{outcomeLabel(s, m, i)}</bdi>
              </label>
            )
          })}
        </fieldset>
      )}
      <TextField label={field} value={reason} set={write} max={512} />
      <button className="primary" disabled={!ready}>
        {task === 'propose'
          ? 'Review proposal'
          : task === 'dispute'
            ? 'Review challenge'
            : 'Review ruling'}{' '}
        <ArrowRight size={16} />
      </button>
    </form>
  )
}

function ReviewedMarket(props: Reviewed) {
  const { m, s, r, t } = props
  const task = nextTask(m, r, t)
  const events = useMemo(
    () => s.activity.filter((a) => a.version === m.version && (a.id === r.first || a.id === m.id)),
    [m.id, m.version, r.first, s.activity],
  )
  const record = (action: string) => events.find((e) => e.action === action && e.id === r.first)
  const proposal = record('propose')
  const dispute = record('dispute')
  const ruling = record('ruling')
  const result = events.find((e) => e.id === m.id && (e.action === 'resolve' || e.action === 'invalid'))
  // Adjudication overwrites Review.choice. Only show the original choice if
  // its event survived or the stored proposal has never been overwritten.
  const proposed = proposal?.choice ?? dispute?.choice ?? (r.ruling ? undefined : r.choice)
  const final = m.invalid || !!m.result
  const labels: Record<Task, string> = {
    propose: 'Awaiting proposal',
    dispute: 'Open to challenges',
    adjudicate: 'In dispute',
    finalize: 'Ready to finalize',
  }
  function stage() {
    if (m.invalid) return 'Invalid'
    if (m.result) return 'Settled'
    if (t >= m.deadline) return 'Timed out'
    if (t < m.closes) return 'Before close'
    return task ? labels[task] : 'Proposal window closed'
  }
  return (
    <section className="panel reviewPanel">
      <div className="line">
        <h3>Resolution rules</h3>
        <span className="reviewStatus">{stage()}</span>
      </div>
      {r.count > 1 && <Linked {...props} />}
      <div className="reviewTerms">
        <div>
          <small>Source</small>
          <p>
            <OnChainText text={r.source} />
          </p>
        </div>
        <div>
          <small>Rules</small>
          <p dir="auto">{r.rules}</p>
        </div>
        <div className="reviewMeta">
          <div>
            <small>Resolver</small>
            <Person address={m.resolver} />
          </div>
          <div>
            <small>Arbiter</small>
            <Person address={r.arbiter} />
          </div>
          <div>
            <small>Challenge window</small>
            <span>{windowLength(r.window)}</span>
          </div>
          <div>
            <small>Resolution deadline</small>
            <Time time={m.deadline} />
          </div>
        </div>
      </div>
      <CreatorReputation s={s} t={t} address={m.resolver} />
      {!!r.until && (
        <Evidence
          label="Proposal"
          actor={m.resolver}
          event={proposal}
          choice={proposed != null ? outcomeLabel(s, m, proposed) : undefined}
        >
          <OnChainText text={r.evidence} />
        </Evidence>
      )}
      {r.challenger && (
        <Evidence label="Challenge" actor={r.challenger} event={dispute}>
          <OnChainText text={r.objection} />
        </Evidence>
      )}
      {!!r.ruling && (
        <Evidence label="Ruling" actor={r.arbiter} event={ruling} choice={outcomeLabel(s, m, r.choice)}>
          <OnChainText text={r.ruling} />
        </Evidence>
      )}
      <div className="reviewProgress">
        {final ? (
          <div className="line">
            <strong>
              {m.invalid
                ? 'Invalid · Refunds available'
                : r.count > 1
                  ? 'Winner · ' +
                    outcomeLabel(s, m, r.choice) +
                    ' · This market ' +
                    m.result?.toUpperCase()
                  : 'Final outcome · ' + m.result?.toUpperCase()}
            </strong>
            {result && <Tx event={result} />}
          </div>
        ) : t >= m.deadline ? (
          'The deadline passed without a result. Remaining stakes are refundable.'
        ) : t < m.closes ? (
          <>
            The resolver can propose an outcome after <Time time={m.closes} />.
          </>
        ) : task === 'propose' ? (
          <>
            The resolver can submit evidence before <Time time={m.deadline - r.window} />.
          </>
        ) : task === 'dispute' ? (
          <>
            Challenges close <Time time={r.until} /> · {clock(r.until - t)} left
          </>
        ) : task === 'adjudicate' ? (
          'The arbiter can rule on this challenge before the resolution deadline.'
        ) : task === 'finalize' ? (
          'No challenge was filed. Any wallet can finalize the proposed outcome.'
        ) : (
          <>
            Too little time remains for a full challenge window. Refunds unlock{' '}
            <Time time={m.deadline} />.
          </>
        )}
      </div>
      {task && <ReviewAction key={task} {...props} task={task} />}
    </section>
  )
}

function Composer({ m, review }: { m: Market; review: Props['review'] }) {
  const [text, write] = useState('')
  return (
    <form
      className="reviewForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (validText(text, 280))
          review({ id: m.id, version: m.version, type: 'comment', text: text.trim() })
      }}
    >
      <TextField label="Public comment" value={text} set={write} max={280} />
      <button className="ghost" disabled={!validText(text, 280)}>
        Review comment <ArrowRight size={15} />
      </button>
    </form>
  )
}

function Discussion({ m, s, w, review, login }: Props) {
  const [limit, more] = useState(5)
  const comments = useMemo(
    () =>
      s.activity.filter(
        (e) => e.action === 'comment' && e.version === m.version && e.id === m.id && e.text,
      ),
    [m.id, m.version, s.activity],
  )
  const latest = w && comments.find((e) => e.address === w.address)
  return (
    <section className="panel reviewPanel discussionPanel">
      <div className="line">
        <h3 className="row">
          <MessageCircle size={18} />
          Discussion
        </h3>
        <small>Stellar Testnet</small>
      </div>
      {w ? (
        <Composer key={w.address + '/' + (latest?.hash ?? '')} m={m} review={review} />
      ) : (
        <button className="ghost reviewLogin" onClick={login}>
          Connect to comment
        </button>
      )}
      {comments.slice(0, limit).map((e, i) => (
        <article className="reviewHistory" key={e.eventId || e.hash + i}>
          <div className="line">
            <Person address={e.address} />
            <Tx event={e} />
          </div>
          <p dir="auto">{e.text}</p>
        </article>
      ))}
      {comments.length > limit && (
        <button className="ghost more" onClick={() => more((v) => v + 10)}>
          Show earlier comments
        </button>
      )}
    </section>
  )
}
export function ReviewPanel(props: Props) {
  const { m, s, t } = props
  return (
    <>
      {!m.oracle &&
        (m.version === 3 && m.review ? (
          <ReviewedMarket key={key(m)} {...props} r={m.review} />
        ) : (
          <section className="panel reviewPanel">
            <div className="line">
              <h3>Market creator</h3>
              <Person address={m.resolver} />
            </div>
            <CreatorReputation s={s} t={t} address={m.resolver} />
          </section>
        ))}
      {m.version === 3 && <Discussion {...props} key={'comments/' + key(m)} />}
    </>
  )
}
