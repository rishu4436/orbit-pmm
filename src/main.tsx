import { Buffer } from 'buffer'
import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef, useCallback } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock3,
  ShieldCheck,
  Wallet as WalletIcon,
  Fingerprint,
  Plug,
  RefreshCcw,
  ArrowDownToLine,
  LogOut,
  ArrowRightLeft,
} from 'lucide-react'
import type { Wallet, WalletMode, Snapshot, Market, Action, Receipt } from './model'
import { now, short, key, stamp, money, v1, actionTitle, claimDue, errorText, explorer } from './util'
import { Brand, Dialog, LinkOut, CopyButton, Spinner, Stat } from './visual'
import { Hero, Markets } from './Markets'
import { ActivityPage, Portfolio } from './History'
import { Trade, CreateForm } from './Trade'
import initial from '../chain/snapshot.json'
import './design.css'
import './app.css'

Object.assign(globalThis, { Buffer })
const api = () => import('./chain')
type Modal = 'guide' | 'wallet' | 'create' | 'confirm' | 'success' | null
const nav = [
  ['markets', 'Markets'],
  ['portfolio', 'Portfolio'],
  ['activity', 'Activity'],
]
const walletList = [
  ['temporary', WalletIcon, 'Temporary wallet', 'Free test XLM · This tab only'],
  ['freighter', Plug, 'Freighter', 'Connect the browser extension'],
  ['passkey', Fingerprint, 'Passkey', 'Use a supported device or security key'],
] as const
function Guide({ close }: { close: () => void }) {
  return (
    <>
      <video
        className="walkthrough"
        aria-label="Captioned Orbit Testnet walkthrough"
        src="/demo.mp4"
        poster="/ring.webp"
        controls
        playsInline
        preload="metadata"
        autoPlay
        muted
      />
      <div className="guide">
        {(
          [
            [
              ShieldCheck,
              'Choose Yes or No',
              'Your quote shows the minimum payout if you win. Later buys on your side can’t dilute it. A losing prediction pays zero.',
            ],
            [
              ArrowUpRight,
              'Earn from the other side',
              'Orbit shares 5% of each stake between the other side and liquidity providers. Follow the credits in your portfolio.',
            ],
            [
              ArrowDownToLine,
              'Take Back or cash out',
              'When eligible, recover part of your stake in exchange for some possible winnings. A funded vault can also buy your full position at a discount.',
            ],
            [
              ArrowRightLeft,
              'Switch or reinvest',
              'Put recovered XLM on a different outcome or another market in a single transaction. Choose a position in your portfolio to see these options.',
            ],
            [
              Clock3,
              'Claim after settlement',
              'Reflector settles 15-minute rounds. Creators resolve other markets. If the deadline passes with no result, claim your remaining deposit.',
            ],
          ] as const
        ).map(([Icon, name, text]) => (
          <div className="explain" key={name}>
            <Icon size={20} />
            <div>
              <b>{name}</b>
              <p>{text}</p>
            </div>
          </div>
        ))}
      </div>
      <button className="primary full" onClick={close}>
        Got it
      </button>
    </>
  )
}
function getSaved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem('orbit:saved') || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function App() {
  const [path, go] = useState(location.hash),
    [modal, show] = useState<Modal>(null),
    [s, setS] = useState<Snapshot>(initial as Snapshot)
  const [w, wallet] = useState<Wallet | null>(null),
    [t, tick] = useState(now),
    [saved, pin] = useState(getSaved)
  const [busy, work] = useState(''),
    [err, error] = useState(''),
    [loading, refreshing] = useState(true),
    [fault, failure] = useState('')
  const [order, prepare] = useState<Action | null>(null),
    [receipt, record] = useState<Receipt | null>(null)
  const seq = useRef(0),
    waiting = useRef(false),
    creating = useRef(false)
  const [page, version, id, side] = path.slice(1).split('/')
  const selected = s.markets.find((m) => m.version === Number(version) && m.id === Number(id))
  const current = ['activity', 'portfolio', 'market'].includes(page) ? page : 'markets'
  const open = (target: Modal) => {
    show(target)
    error('')
  }
  const login = () => {
    creating.current = false
    open('wallet')
  }
  const create = () => {
    prepare(null)
    creating.current = true
    open(w ? 'create' : 'wallet')
  }
  const update = useCallback(async (who?: Wallet | null) => {
    const n = ++seq.current
    refreshing(true)
    try {
      const data = await (await api()).snapshot(who?.address)
      if (n === seq.current) {
        if (data.source === 'live') setS(data)
        failure(data.source === 'snapshot' ? 'Saved market data · Live sync unavailable' : '')
      }
    } catch {
      if (n === seq.current) failure('Live sync unavailable · Showing the last market update')
    } finally {
      if (n === seq.current) refreshing(false)
    }
  }, [])
  useEffect(() => {
    let active = true
    api().then((lib) => {
      if (active) {
        const x = lib.restore()
        wallet(x)
      }
    })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    update(w)
    const timer = setInterval(() => {
      if (!document.hidden && !waiting.current) update(w)
    }, 30000)
    const onFocus = () => {
      if (!waiting.current) update(w)
    }
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [w, update])
  useEffect(() => {
    const timer = setInterval(() => tick(now()), 1000)
    const move = () => {
      go(location.hash)
      if (!waiting.current) open(null)
    }
    window.addEventListener('hashchange', move)
    return () => {
      clearInterval(timer)
      window.removeEventListener('hashchange', move)
    }
  }, [])
  useEffect(() => {
    if (path === '#markets')
      requestAnimationFrame(() => document.getElementById('markets')?.scrollIntoView())
    else window.scrollTo(0, 0)
  }, [path])
  function explore() {
    if (current === 'markets')
      document.getElementById('markets')?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    else location.hash = '#markets'
  }
  function toggle(m: Market) {
    const k = key(m),
      next = saved.includes(k) ? saved.filter((x) => x !== k) : [...saved, k]
    pin(next)
    localStorage.setItem('orbit:saved', JSON.stringify(next))
  }
  async function connect(mode: WalletMode) {
    if (waiting.current) return
    waiting.current = true
    work(mode)
    error('')
    try {
      const a = await api()
      const user = await a.connect(mode)
      wallet(user)
      open(creating.current ? 'create' : null)
      creating.current = false
    } catch (e) {
      error(errorText(e))
    } finally {
      work('')
      waiting.current = false
    }
  }
  async function logout() {
    ;(await api()).disconnect()
    wallet(null)
    setS((old) => ({
      ...old,
      balance: undefined,
      positions: [],
      markets: old.markets.map((m) => ({ ...m, treasury: undefined })),
    }))
    open(null)
  }
  function review(a: Action) {
    if (!w) {
      login()
      return
    }
    prepare(a)
    open('confirm')
  }
  async function confirm() {
    if (!order || !w || waiting.current) return
    waiting.current = true
    work('sign')
    error('')
    try {
      const r = await (await api()).send(order, w)
      record(r)
      open('success')
      void update(w)
    } catch (e) {
      error(errorText(e))
    } finally {
      work('')
      waiting.current = false
    }
  }
  const orderMarket = order ? s.markets.find((m) => key(m) === key(order)) : undefined
  const back = () => open(order?.type === 'create' && modal === 'confirm' ? 'create' : null)
  return (
    <>
      <header>
        <div className="wrap bar">
          <Brand />
          <nav>
            {nav.map(([p, label]) => (
              <a
                key={p}
                href={'#' + p}
                className={p === current || (current === 'market' && p === 'markets') ? 'selected' : ''}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="row rightNav">
            <div className="testnet">
              <i /> Stellar Testnet
            </div>
            <button className="primary connect" onClick={login}>
              <WalletIcon size={17} />
              {w ? short(w.address) : 'Connect wallet'}
            </button>
          </div>
        </div>
      </header>
      <main>
        {current === 'markets' ? (
          <>
            <Hero guide={() => open('guide')} explore={explore} />
            <Markets {...{ s, t, saved, toggle }} create={create} />
          </>
        ) : current === 'portfolio' ? (
          <Portfolio {...{ s, t, w, login }} />
        ) : current === 'activity' ? (
          <ActivityPage {...{ s, w }} />
        ) : selected ? (
          <Trade key={path} m={selected} {...{ w, s, t, side, login, review, toggle, saved }} />
        ) : (
          <div className="wrap subpage empty">
            {loading ? (
              <Spinner />
            ) : (
              <>
                <h2>Market unavailable</h2>
                <a className="ghost" href="#markets">
                  All markets
                </a>
              </>
            )}
          </div>
        )}
      </main>
      <footer className="wrap">
        <div className="line footerbar">
          <Brand />
          <div className="row">
            <button className="plain" onClick={() => open('guide')}>
              How it works
            </button>
            <LinkOut href={explorer('contract', s.contract || v1)}>Contract</LinkOut>
            <button
              className="sync"
              onClick={() => update(w)}
              disabled={loading}
              aria-label="Refresh markets"
            >
              <RefreshCcw size={13} className={loading ? 'spin' : ''} />
              {fault ||
                (s.source === 'live'
                  ? 'Ledger ' + s.ledger.toLocaleString()
                  : loading
                    ? 'Syncing Testnet'
                    : 'Saved data')}
            </button>
          </div>
        </div>
        <p>Stellar Testnet · Test XLM only · Pilot activity includes demo trades.</p>
      </footer>
      {modal === 'guide' && (
        <Dialog title="How Orbit works" close={() => open(null)}>
          <Guide close={() => open(null)} />
        </Dialog>
      )}
      {modal === 'wallet' && (
        <Dialog title={w ? 'Your wallet' : 'Connect wallet'} close={() => open(null)} locked={!!busy}>
          {w ? (
            <>
              <div className="walletBody">
                <span>{walletList.find((a) => a[0] === w.mode)?.[2]} · Stellar Testnet</span>
                <h2>{s.balance != null ? money(s.balance) : '…'}</h2>
                <div className="address">{w.address}</div>
              </div>
              <div className="line">
                <CopyButton text={w.address} label="Copy address" />
                <LinkOut href={explorer('account', w.address)}>Explorer</LinkOut>
              </div>
              <button className="ghost full logout" onClick={logout}>
                <LogOut size={16} /> Disconnect
              </button>
            </>
          ) : (
            <>
              <p className="network">Stellar Testnet</p>
              {walletList.map(([mode, Icon, title, subtitle]) => (
                <button
                  className="walletOption"
                  key={mode}
                  disabled={!!busy}
                  onClick={() => connect(mode)}
                >
                  <Icon size={21} />
                  <span>
                    {title}
                    <small>{busy === mode ? 'Connecting…' : subtitle}</small>
                  </span>
                  {busy === mode ? <Spinner /> : <ChevronRight size={18} />}
                </button>
              ))}
            </>
          )}
          {err && <p role="alert">{err}</p>}
        </Dialog>
      )}
      {modal === 'create' && (
        <Dialog title="Create market" close={() => open(null)}>
          <CreateForm review={review} draft={order?.type === 'create' ? order : null} />
        </Dialog>
      )}
      {modal === 'confirm' && order && (
        <Dialog title={actionTitle(order)} locked={!!busy} close={back}>
          <p className="reviewTitle">
            {order.type === 'create' ? order.question : orderMarket?.question}
          </p>
          <div className="stats">
            <Stat label="Wallet">{short(w!.address)} · Testnet</Stat>
            {order.type === 'create' && (
              <>
                <Stat label="Trading opens">{stamp(order.opens)}</Stat>
                <Stat label="Closes">{stamp(order.closes)}</Stat>
                <Stat label="Refund deadline">{stamp(order.deadline)}</Stat>
              </>
            )}
            {'amount' in order && order.type !== 'cashout' && (
              <Stat label={['take', 'reuse', 'switch'].includes(order.type) ? 'Release' : 'Amount'}>
                {money(order.amount)}
              </Stat>
            )}
            {'maxCost' in order && order.maxCost != null && (
              <Stat label="Hedge cost limit">{money(order.maxCost)}</Stat>
            )}
            {order.type === 'reuse' && (
              <>
                <Stat label="Destination">
                  {s.markets.find((m) => m.version === 2 && m.id === order.destination)?.question}
                </Stat>
                <Stat label={'Stake on ' + (order.yes ? 'Yes' : 'No')}>
                  {money(order.stake ?? order.amount)}
                </Stat>
              </>
            )}
            {order.type === 'cashout' && <Stat label="Sell">All prediction holdings</Stat>}
            {'min' in order && order.min != null && (
              <Stat label={order.type === 'cashout' ? 'Minimum cash' : 'Minimum winning payout'}>
                {money(order.min)}
              </Stat>
            )}
            {order.type === 'treasury' && (
              <>
                <Stat label="Recipient">
                  <span className="address">{order.recipient}</span>
                </Stat>
                <Stat label="Pay if">{order.yes ? 'Yes' : 'No'}</Stat>
              </>
            )}
            {order.type === 'claim' && orderMarket && (
              <Stat label={orderMarket.result ? 'Winning payout' : 'Refund'}>
                {money(
                  claimDue(
                    orderMarket,
                    s.positions.find((p) => key(p) === key(order)),
                    t,
                  ),
                )}
              </Stat>
            )}
            {order.type === 'buy' && <Stat label="If incorrect">0 XLM</Stat>}
          </div>
          {err && <p role="alert">{err}</p>}
          <button className="primary full" disabled={!!busy} onClick={confirm}>
            {busy ? (
              <>
                <Spinner />
                Confirming on Stellar…
              </>
            ) : (
              'Confirm transaction'
            )}
          </button>
        </Dialog>
      )}
      {modal === 'success' && order && receipt && (
        <Dialog title="Confirmed on Stellar" close={() => open(null)}>
          <div className="success">
            <CheckCircle2 size={46} />
            <h3>{actionTitle(order)}</h3>
            <LinkOut href={explorer('tx', receipt.hash)}>View transaction</LinkOut>
          </div>
          <button
            className="primary full"
            onClick={() => {
              open(null)
              if (order.type === 'create' && receipt.marketId)
                location.hash = '#market/2/' + receipt.marketId
              else if (order.type === 'reuse') location.hash = '#market/2/' + order.destination
            }}
          >
            {order.type === 'create'
              ? 'Open market & seed'
              : order.type === 'reuse'
                ? 'Open destination'
                : 'Done'}
            <ArrowRight size={16} />
          </button>
        </Dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
