import { startMobile, native, device, readArchive, cacheHistory } from './mobile'
import {
  ChartNoAxesCombined,
  MessagesSquare,
  Trophy,
  BriefcaseBusiness,
  CircleUserRound,
} from 'lucide-react'
import { SocialProvider } from './SocialContext'
import { Feed, MyProfile, Pulse } from './Social'
import { Simulator } from './Simulator'
import { Walkthrough } from './Walkthrough'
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
import {
  now,
  short,
  key,
  stamp,
  fmt,
  money,
  v1,
  actionTitle,
  claimDue,
  errorText,
  explorer,
} from './util'
import { Brand, Dialog, LinkOut, CopyButton, Spinner, Stat } from './visual'
import { Markets } from './Markets'
import { Hero } from './Hero'
import { ActivityPage, Portfolio } from './History'
import { Trade } from './Trade'
import { People } from './People'
import { CreateForm } from './Create'
import { outcomeLabel } from './Review'
import { AlertCenter } from './Alerts'
import initial from '../chain/snapshot.json'
import './design.css'
import './app.css'
import './orbit.css'
import './social.css'
import './mobile.css'
startMobile()

Object.assign(globalThis, { Buffer })
const api = () => import('./chain')
type Modal = 'guide' | 'wallet' | 'create' | 'confirm' | 'success' | null
const nav = [
  ['markets', 'Markets'],
  ['feed', 'Feed'],
  ['traders', 'Leaderboard'],
  ['portfolio', 'Portfolio'],
  ['profile', 'Profile'],
]
const icons = [ChartNoAxesCombined, MessagesSquare, Trophy, BriefcaseBusiness, CircleUserRound]
const walletList = native
  ? ([
      ['device', Fingerprint, 'Device wallet', 'Create or unlock with biometrics'],
      ['temporary', WalletIcon, 'Temporary wallet', 'Free test XLM · This session only'],
    ] as const)
  : ([
      ['temporary', WalletIcon, 'Temporary wallet', 'Free test XLM · This tab only'],
      ['freighter', Plug, 'Freighter', 'Connect the browser extension'],
      ['passkey', Fingerprint, 'Passkey', 'Use a supported device or security key'],
    ] as const)
function Guide({ close }: { close: () => void }) {
  return (
    <>
      <video
        className="walkthrough"
        aria-label="Captioned Orbit Testnet walkthrough"
        src="/demo.mp4"
        poster="/demo-cover.jpg"
        controls
        playsInline
        preload="metadata"
      >
        <track kind="captions" src="/demo.vtt" srcLang="en" label="English" />
        <a href="/demo.mp4">Open the narrated demo</a>
      </video>
      <p className="guideCaption">
        Follow a real Stellar Testnet order from escrow to payout. This exercise used a known outcome
        and demo wallets controlled by one operator.
      </p>
      <Walkthrough close={close} />
      <div className="guide">
        {(
          [
            [
              ShieldCheck,
              'Choose Yes or No',
              'Check the minimum winning payout before signing. Once the trade fills, later purchases on your side can’t dilute your claim. A losing prediction can pay zero.',
            ],
            [
              ArrowUpRight,
              'Earn from the other side',
              'When a buyer takes the other side, part of the trading fee can increase your winning payout. V4 adjusts fees with market imbalance, price moves and time to close.',
            ],
            [
              ArrowDownToLine,
              'Take Back or cash out',
              'Take Back trades some potential winnings for available funds. A vault may also offer to buy part or all of your position. Its inventory and loss limit can restrict the sale.',
            ],
            [
              ArrowRightLeft,
              'Switch or reinvest',
              'Put recovered XLM on a different outcome or another market in a single transaction. Choose a position in your portfolio to see these options.',
            ],
            [
              Clock3,
              'Claim after settlement',
              'Reviewed markets allow challenges before a result becomes final. After settlement, claim any winnings. If the deadline passes without a result, you can claim a refund of your remaining deposit.',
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
    [s, setS] = useState<Snapshot>(() => readArchive(initial as Snapshot))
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
  const current = ['activity', 'portfolio', 'market', 'traders', 'v4', 'feed', 'profile'].includes(page)
    ? page
    : 'markets'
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
    if (native && !navigator.onLine) {
      failure('Offline · Saved market history')
      refreshing(false)
      return
    }
    refreshing(true)
    try {
      const data = await (await api()).snapshot(who?.address)
      if (n === seq.current) {
        if (data.source === 'live') {
          setS(data)
          cacheHistory(data)
        }
        failure(
          data.source === 'snapshot'
            ? native
              ? 'Offline · Saved market history'
              : 'Saved market data · Live sync unavailable'
            : '',
        )
      }
    } catch {
      if (n === seq.current) failure('Live sync unavailable · Showing the last market update')
    } finally {
      if (n === seq.current) refreshing(false)
    }
  }, [])
  useEffect(() => {
    if (native) void device.ready()
    const lost = () => {
      if (native) {
        seq.current++
        failure('Offline · Saved market history')
        refreshing(false)
      }
    }
    window.addEventListener('offline', lost)
    let active = true
    api().then((lib) => {
      if (active) {
        const x = lib.restore()
        wallet(x)
      }
    })
    return () => {
      window.removeEventListener('offline', lost)
      active = false
    }
  }, [])
  useEffect(() => {
    update(w)
    const timer = setInterval(() => {
      if (!waiting.current && (!document.hidden || localStorage.getItem('orbit:notify') === 'yes'))
        update(w)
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
    if (native && !navigator.onLine) {
      error('Reconnect to submit your transaction.')
      return
    }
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
  const back = () =>
    open(
      (order?.type === 'create' || order?.type === 'interval') && modal === 'confirm' ? 'create' : null,
    )
  return (
    <SocialProvider {...{ s, w, login }}>
      <header>
        <div className="wrap bar">
          <Brand />
          <nav>
            {nav.map(([p, label], i) => {
              const Icon = icons[i]
              return (
                <a
                  key={p}
                  href={'#' + p}
                  className={
                    p === current || (current === 'market' && p === 'markets') ? 'selected' : ''
                  }
                >
                  {native && <Icon size={21} />}
                  {native && p === 'traders' ? 'Ranks' : label}
                </a>
              )
            })}
          </nav>
          <div className="row rightNav">
            <AlertCenter s={s} selected={selected} />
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
        {!!fault && current !== 'v4' && (
          <div className="wrap syncIssue" role="status">
            {fault}{' '}
            <button onClick={() => update(w)} disabled={loading}>
              {loading ? 'Refreshing…' : 'Retry'}
            </button>
          </div>
        )}
        {current === 'v4' ? (
          <Simulator />
        ) : current === 'markets' ? (
          <>
            <Hero s={s} guide={() => open('guide')} explore={explore} />
            <Pulse />
            <Markets {...{ s, t, saved, toggle }} create={create} />
          </>
        ) : current === 'feed' ? (
          <Feed key={path} path={path} t={t} />
        ) : current === 'profile' ? (
          w ? (
            <People {...{ s, t, w }} address={w.address} />
          ) : (
            <MyProfile />
          )
        ) : current === 'traders' ? (
          <People {...{ s, t, w }} address={version} />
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
            {!native && (
              <a className="plain" href="/Orbit-PMM-v5.apk" download>
                Android APK 5.1.0
              </a>
            )}
            <a className="plain" href="#activity">
              Activity
            </a>
            <a className="plain" href="#v4">
              V4 simulator
            </a>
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
              {native && (
                <p className="deviceInfo">
                  This Testnet wallet stays on this device. Uninstalling Orbit, clearing its data or
                  changing enrolled biometrics can remove access.
                </p>
              )}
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
          <CreateForm w={w!} s={s} review={review} draft={order} />
        </Dialog>
      )}
      {modal === 'confirm' && order && (
        <Dialog title={actionTitle(order)} locked={!!busy} close={back}>
          <p className="reviewTitle">
            {order.type === 'create'
              ? order.question
              : order.type === 'interval'
                ? order.asset + ' price round'
                : orderMarket?.question}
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
            {order.type === 'interval' && (
              <>
                <Stat label="Opens">{stamp(order.opens)}</Stat>
                <Stat label="Closes">{stamp(order.opens + order.seconds)}</Stat>
                <Stat label="Price feed">Reflector</Stat>
              </>
            )}
            {order.type === 'create' && order.version >= 3 && (
              <>
                {order.options?.map((opt, i) => (
                  <Stat key={opt} label={'Outcome ' + (i + 1)}>
                    {opt}
                  </Stat>
                ))}
                <Stat label="Resolution source">{order.source}</Stat>
                <Stat label="Rules">{order.rules}</Stat>
                <Stat label="Adjudicator">{order.arbiter}</Stat>
                <Stat label="Challenge window">{order.window! / 60} min</Stat>
              </>
            )}
            {'text' in order && (
              <Stat label={order.type === 'comment' ? 'Public comment' : 'Evidence'}>{order.text}</Stat>
            )}
            {'choice' in order && orderMarket && (
              <Stat label="Outcome">{outcomeLabel(s, orderMarket, order.choice)}</Stat>
            )}
            {order.type === 'vault' && order.floorBps != null && (
              <Stat label="Vault capital floor">{fmt(order.floorBps / 100)}%</Stat>
            )}
            {order.type === 'limit' && <Stat label="Escrow expires">{stamp(order.expires)}</Stat>}
            {'num' in order && (
              <>
                <Stat label="Order">{'#' + order.num}</Stat>
                {orderMarket?.orders
                  ?.filter((o) => o.num === order.num)
                  .map((o) => (
                    <div key={o.num}>
                      <Stat label="Owner">{o.user}</Stat>
                      <Stat
                        label={
                          order.type === 'fill_order'
                            ? o.yes
                              ? 'Buy Yes'
                              : 'Buy No'
                            : 'Refund to owner'
                        }
                      >
                        {fmt(o.amount, 7)} XLM
                      </Stat>
                      <Stat label="Minimum winning payout">{fmt(o.min, 7)} XLM</Stat>
                    </div>
                  ))}
              </>
            )}
            {order.type === 'finalize' && orderMarket?.review && (
              <Stat label="Final result">
                {outcomeLabel(s, orderMarket, orderMarket.review.choice)}
              </Stat>
            )}
            {'amount' in order && order.type !== 'cashout' && (
              <Stat label={['take', 'reuse', 'switch'].includes(order.type) ? 'Release' : 'Amount'}>
                {fmt(order.amount, 7)} XLM
              </Stat>
            )}
            {'maxCost' in order && order.maxCost != null && (
              <Stat label="Hedge cost limit">{money(order.maxCost)}</Stat>
            )}
            {order.type === 'reuse' && (
              <>
                <Stat label="Destination">
                  {
                    s.markets.find((m) => m.version === order.version && m.id === order.destination)
                      ?.question
                  }
                </Stat>
                <Stat label={'Stake on ' + (order.yes ? 'Yes' : 'No')}>
                  {money(order.stake ?? order.amount)}
                </Stat>
              </>
            )}
            {order.type === 'cashout' && (
              <Stat label="Sell">{(order.bps ?? 10000) / 100}% of prediction holdings</Stat>
            )}
            {'min' in order && order.min != null && (
              <Stat label={order.type === 'cashout' ? 'Minimum cash' : 'Minimum winning payout'}>
                {fmt(order.min, 7)} XLM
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
              if ((order.type === 'create' || order.type === 'interval') && receipt.marketId)
                location.hash = '#market/' + order.version + '/' + receipt.marketId
              else if (order.type === 'reuse')
                location.hash = '#market/' + order.version + '/' + order.destination
            }}
          >
            {order.type === 'create' || order.type === 'interval'
              ? 'Open market & seed'
              : order.type === 'reuse'
                ? 'Open destination'
                : 'Done'}
            <ArrowRight size={16} />
          </button>
        </Dialog>
      )}
    </SocialProvider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
