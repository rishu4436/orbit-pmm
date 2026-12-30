import { socialRequest, origin } from './mobile'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Snapshot, Wallet } from './model'
import {
  buildNetwork,
  message,
  notifications,
  type Action,
  type Network,
  type SocialEvent,
} from './social'
import { short } from './util'
type State = {
  cursor: number
  loaded: boolean
  n: Network
  w: Wallet | null
  login: () => void
  publish: (a: Action) => Promise<string | undefined>
  busy: boolean
  notice: string
  offline: boolean
  refresh: () => Promise<void>
  following: string[]
  toggle: (address: string) => void
  name: (address: string) => string
  notes: ReturnType<typeof notifications>
  unread: number
  markRead: () => void
  isUnread: (note: { time: number; id: string }) => boolean
}
const Context = createContext<State | null>(null)
export function useSocial() {
  return useContext(Context)!
}
function localList() {
  try {
    const data = JSON.parse(localStorage.getItem('orbit:following') || '[]')
    return Array.isArray(data)
      ? data.filter((s): s is string => typeof s === 'string' && /^G[A-Z2-7]{55}$/.test(s))
      : []
  } catch {
    return []
  }
}
export function SocialProvider({
  s,
  w,
  login,
  children,
}: {
  s: Snapshot
  w: Wallet | null
  login: () => void
  children: ReactNode
}) {
  const [loaded, setLoaded] = useState(false)
  const [events, set] = useState<SocialEvent[]>([]),
    cursor = useRef(0),
    [offline, fail] = useState(false)
  const [notice, say] = useState(''),
    [busy, working] = useState(false),
    lock = useRef(false)
  const [guest, watch] = useState<string[]>(localList)
  const n = useMemo(() => buildNetwork(events, s), [events, s])
  const name = (address: string) => {
    const p = n.profiles.get(address)
    return p ? '@' + p.name : short(address)
  }
  const refresh = useCallback(async () => {
    try {
      for (;;) {
        const start = cursor.current
        const r = await socialRequest('/api/social?after=' + start, {
          cache: 'no-store',
          signal: AbortSignal.timeout(16000),
        })
        if (!r.ok) throw Error()
        const data = await r.json()
        if (!Array.isArray(data.events) || !Number.isSafeInteger(data.cursor)) throw Error()
        if (cursor.current !== start) continue
        if (data.events.length) {
          cursor.current = data.cursor
          set((old) => [...old, ...data.events])
        }
        if (!data.more) break
      }
      setLoaded(true)
      fail(false)
    } catch {
      fail(true)
    }
  }, [])
  useEffect(() => {
    void refresh()
    const update = () => {
      if (!document.hidden) void refresh()
    }
    const timer = setInterval(update, 15000)
    window.addEventListener('focus', update)
    const sync = () => watch(localList())
    window.addEventListener('storage', sync)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      window.removeEventListener('storage', sync)
    }
  }, [refresh])
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => say(''), 5500)
      return () => clearTimeout(timer)
    }
  }, [notice])
  const me = w?.address
  async function publish(action: Action) {
    if (!w) {
      login()
      return
    }
    if (lock.current) return
    lock.current = true
    working(true)
    say('')
    try {
      const body = {
        author: w.address,
        time: Math.floor(Date.now() / 1000),
        nonce: crypto.randomUUID().replaceAll('-', ''),
        action,
      }
      const signature = await (await import('./wallet')).signSocial(w, message(origin, body))
      const response = await socialRequest('/api/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, signature }),
        signal: AbortSignal.timeout(25000),
      })
      const result = await response.json().catch(() => ({ error: 'Social service unavailable.' }))
      if (!response.ok || !result.id) throw Error(result.error || 'Could not save. Please retry.')
      await refresh()
      return result.id as string
    } catch (e) {
      say(e instanceof Error ? e.message : 'Unable to sign. Try again.')
    } finally {
      lock.current = false
      working(false)
    }
  }
  const following = me
    ? n.edges.flatMap((e) => (e.author === me && e.action.type === 'follow' ? [e.action.target] : []))
    : guest
  function toggle(target: string) {
    if (me) {
      void publish({ type: 'follow', target, active: !following.includes(target) })
      return
    }
    const next = guest.includes(target) ? guest.filter((x) => x !== target) : [...guest, target]
    watch(next)
    try {
      localStorage.setItem('orbit:following', JSON.stringify(next))
    } catch {}
  }
  const notes = useMemo(() => (me ? notifications(n, s, me) : []), [n, s, me])
  const inbox = 'orbit:seen:' + me
  type Watermark = { time: number; ids: string[] }
  const [seen, mark] = useState<Record<string, Watermark>>({})
  const stamp = useMemo(() => {
    if (seen[inbox]) return seen[inbox]
    try {
      const saved = JSON.parse(localStorage.getItem(inbox) || 'null')
      if (Number.isFinite(saved?.time) && Array.isArray(saved.ids)) return saved as Watermark
    } catch {}
    return { time: 0, ids: [] as string[] }
  }, [inbox, seen])
  const isUnread = (e: { time: number; id: string }) =>
    e.time > stamp.time || (e.time === stamp.time && !stamp.ids.includes(e.id))
  function markRead() {
    const time = notes[0]?.time ?? 0
    const next = { time, ids: notes.filter((e) => e.time === time).map((e) => e.id) }
    mark({ ...seen, [inbox]: next })
    try {
      localStorage.setItem(inbox, JSON.stringify(next))
    } catch {}
  }
  const unread = notes.filter(isUnread).length
  return (
    <Context.Provider
      value={{
        cursor: cursor.current,
        loaded,
        n,
        w,
        login,
        publish,
        busy,
        offline,
        notice,
        refresh,
        following,
        toggle,
        name,
        notes,
        unread,
        markRead,
        isUnread,
      }}
    >
      {children}
      {notice && (
        <button className="socialToast" role="alert" onClick={() => say('')}>
          {notice}
        </button>
      )}
    </Context.Provider>
  )
}
