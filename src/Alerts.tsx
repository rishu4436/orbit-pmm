import { native, mobilePermission, scheduleWatch, showDeviceNote } from './mobile'
import { useSocial } from './SocialContext'
import { SocialInbox } from './Social'
import { useEffect, useState } from 'react'
import { Bell, X } from 'lucide-react'
import { Dialog } from './visual'
import { checkAlerts, eventHit, type Rule, type Alerts } from './alerts'
import type { Market, Snapshot } from './model'
import { key, now, phase, route, stamp } from './util'

const store = 'orbit:alerts:1'
function read(): Alerts {
  try {
    const data = JSON.parse(localStorage.getItem(store) || 'null')
    if (Array.isArray(data?.rules) && Array.isArray(data?.inbox)) return data
  } catch {}
  return { rules: [], inbox: [] }
}
export function AlertCenter({ s, selected }: { s: Snapshot; selected?: Market }) {
  const social = useSocial()
  const [data, set] = useState(read)
  const [open, show] = useState(false)
  const [id, pick] = useState('')
  const [kind, choose] = useState<Rule['kind']>('result')
  const [limit, threshold] = useState(60)
  const [permission, ask] = useState(() =>
    native || typeof Notification === 'undefined' ? null : Notification.permission,
  )
  const [enabled, enable] = useState(() => native && localStorage.getItem('orbit:notify') === 'yes')
  const [deviceError, report] = useState('')
  const savedIds = native ? localStorage.getItem('orbit:saved') : null
  const owner = social.w?.address || ''
  useEffect(() => {
    if (!native) return
    const targets = [...social.n.stories.values()].filter((x) => x.author === owner).map((x) => x.id)
    void scheduleWatch(
      enabled,
      s,
      social.loaded ? owner || 'guest' : '',
      social.following,
      targets,
      social.cursor,
    ).catch(() => report('Could not schedule background checks.'))
  }, [enabled, s, savedIds, social.loaded, owner, social.n, social.cursor, social.following.join(',')])
  const synced = s.source === 'live'
  const list = s.markets.filter((m) => !['Refund', 'Resolved'].includes(phase(m, now())))
  const market = id ? list.find((m) => key(m) === id) : list[0]
  const unread = data.inbox.filter((n) => !n.seen).length
  useEffect(() => {
    if (!synced) return
    const saved = read(),
      next = checkAlerts(saved, s.markets, now())
    if (next !== saved) {
      save(next)
      if (enabled)
        for (const note of next.inbox.filter((n) => !saved.inbox.some((p) => p.id === n.id))) {
          void showDeviceNote(note).catch(() =>
            report('Check notification permissions in Android settings.'),
          )
        }
      if (
        !native &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted' &&
        localStorage.getItem('orbit:notify') === 'yes'
      ) {
        for (const note of next.inbox.filter((n) => !saved.inbox.some((p) => p.id === n.id))) {
          try {
            const alert = new Notification('Orbit · Stellar Testnet', {
              body: note.message,
              tag: note.id,
            })
            alert.onclick = () => {
              window.focus()
              location.hash = note.href
              alert.close()
            }
          } catch {}
        }
      }
    }
  }, [s, synced])
  useEffect(() => {
    const refresh = (e: StorageEvent) => {
      if (e.key === store) set(read())
    }
    const toggle = () => launch()
    window.addEventListener('storage', refresh)
    window.addEventListener('orbit:alert', toggle)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('orbit:alert', toggle)
    }
  })
  function save(next: Alerts) {
    localStorage.setItem(store, JSON.stringify(next))
    set(next)
  }
  function launch() {
    const m = list.find((x) => selected && key(x) === key(selected)) || list[0]
    pick(m ? key(m) : '')
    choose('result')
    show(true)
  }
  function close() {
    show(false)
    if (unread) save({ ...data, inbox: data.inbox.map((n) => ({ ...n, seen: true })) })
  }
  return (
    <>
      <button className="icon alertBell" aria-label="Market alerts" onClick={launch}>
        <Bell size={19} />
        {(unread > 0 || social.unread > 0) && <i />}
      </button>
      {open && (
        <Dialog title="Market alerts" close={close}>
          <SocialInbox close={close} />
          {native ? (
            <>
              <label className="row alertOpt">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={async (e) => {
                    const value = e.currentTarget.checked
                    report('')
                    if (value && !(await mobilePermission().catch(() => false))) {
                      report('Allow notifications in Android settings.')
                      return
                    }
                    localStorage.setItem('orbit:notify', value ? 'yes' : 'no')
                    enable(value)
                  }}
                />{' '}
                Device notifications
              </label>
              <p>
                Android checks for trader activity and saved markets closing within an hour. Odds and
                settlement alerts update while Orbit is open.
              </p>
              {deviceError && <p role="alert">{deviceError}</p>}
            </>
          ) : (
            <p>Alerts check live Testnet updates while Orbit is open on this device.</p>
          )}
          {!market && id && <p>This market has ended. Reopen alerts to choose another.</p>}
          {market && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const rule: Rule = { id: key(market), kind, limit, armed: false }
                rule.armed = !eventHit(market, rule, now())
                save({
                  ...data,
                  rules: [rule, ...data.rules.filter((r) => r.id !== rule.id || r.kind !== kind)],
                })
              }}
            >
              <label className="field">
                Market
                <select
                  value={key(market)}
                  onChange={(e) => {
                    pick(e.target.value)
                    choose('result')
                  }}
                >
                  {list.map((m) => (
                    <option key={key(m)} value={key(m)}>
                      {m.question} · V{m.version} #{m.id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Notify me when
                <select value={kind} onChange={(e) => choose(e.target.value as Rule['kind'])}>
                  <option value="result">Market settles or becomes refundable</option>
                  {now() < market.closes && (
                    <>
                      <option value="above">Yes odds rise to or above</option>
                      <option value="below">Yes odds fall to or below</option>
                    </>
                  )}
                </select>
              </label>
              {kind !== 'result' && (
                <label className="field">
                  Threshold in % · Current Yes {market.yesPct}%
                  <input
                    type="number"
                    min={1}
                    max={99}
                    step={1}
                    value={limit || ''}
                    onChange={(e) => threshold(+e.target.value)}
                    required
                  />
                </label>
              )}
              <button className="primary full">Save alert</button>
            </form>
          )}
          {permission === 'default' && (
            <button
              className="plain full"
              onClick={async () => {
                const p = await Notification.requestPermission()
                ask(p)
                if (p === 'granted') localStorage.setItem('orbit:notify', 'yes')
              }}
            >
              Enable browser notifications
            </button>
          )}
          {permission === 'granted' && (
            <label className="row alertOpt">
              <input
                type="checkbox"
                defaultChecked={localStorage.getItem('orbit:notify') === 'yes'}
                onChange={(e) => localStorage.setItem('orbit:notify', e.target.checked ? 'yes' : 'no')}
              />{' '}
              Browser notifications
            </label>
          )}
          {data.rules.map((r, i) => {
            const m = s.markets.find((m) => key(m) === r.id)
            return (
              <div className="line alertItem" key={r.id + r.kind}>
                <a href={m ? route(m) : '#markets'} onClick={close}>
                  <small>
                    {r.kind === 'result'
                      ? 'Settlement'
                      : 'Yes ' +
                        (r.kind === 'above' ? '≥' : '≤') +
                        ' ' +
                        r.limit +
                        '%' +
                        (r.armed ? '' : ' · Waiting for next crossing')}
                  </small>
                  {m?.question ?? r.id}
                </a>
                <button
                  className="icon"
                  aria-label="Remove alert"
                  onClick={() => save({ ...data, rules: data.rules.filter((_, k) => k !== i) })}
                >
                  <X size={15} />
                </button>
              </div>
            )
          })}
          {data.inbox.length > 0 && (
            <div className="line alertItem">
              <h3>Recent alerts</h3>
              <button className="plain" onClick={() => save({ ...data, inbox: [] })}>
                Clear
              </button>
            </div>
          )}
          {data.inbox.map((n) => (
            <a key={n.id} className="alertItem" href={n.href} onClick={close}>
              <small>{stamp(n.time)}</small>
              {n.message}
            </a>
          ))}
        </Dialog>
      )}
    </>
  )
}
