import { native, shareLink, linkBase } from './mobile'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Share2, ArrowUpRight, Bitcoin, Check, Copy, Globe2, LoaderCircle, X } from 'lucide-react'
import type { Asset } from './model'
import { fmt, price } from './util'
export function Stellar({ size = 20 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
    >
      <circle cx="16" cy="16" r="11.7" strokeDasharray="30 7" transform="rotate(-12 16 16)" />
      <path d="M1 20 31 5M1 27 31 12" />
    </svg>
  )
}
export function Brand() {
  return (
    <a className="brand" href="#home">
      <img src="/mark.svg" width="41" height="41" alt="" />
      Orbit
    </a>
  )
}
export function Token({ asset, size = 43 }: { asset: Asset; size?: number }) {
  return (
    <span className={'coin ' + asset} style={{ width: size, height: size }} aria-label={asset}>
      {asset === 'BTC' ? (
        <Bitcoin strokeWidth={2.7} size={size * 0.69} style={{ transform: 'rotate(14deg)' }} />
      ) : asset === 'ETH' ? (
        <svg width="60%" height="78%" viewBox="0 0 32 52">
          <path fill="#fff" d="M16 1 1 26l15 9 15-9ZM1 29l15 22 15-22-15 9Z" />
          <path fill="#b0c2ff" d="M16 1v34l15-9Zm0 37v13l15-22Z" />
          <path fill="#758cea" d="m1 26 15-7 15 7-15 9Z" opacity=".66" />
        </svg>
      ) : asset === 'XLM' ? (
        <Stellar size={size * 0.69} />
      ) : asset === 'SOL' ? (
        <svg width="62%" viewBox="0 0 32 28">
          <defs>
            <linearGradient id="sol" x2=".4" y2="1">
              <stop stopColor="#18f6b3" />
              <stop offset="1" stopColor="#a865ff" />
            </linearGradient>
          </defs>
          <path fill="url(#sol)" d="M6 1h26l-6 6H0zm-6 10h26l6 6H6zm6 10h26l-6 6H0Z" />
        </svg>
      ) : (
        <Globe2 size={size * 0.58} />
      )}
    </span>
  )
}
export function Chart({
  values,
  large = false,
  times,
}: {
  values: number[]
  large?: boolean
  times?: number[]
}) {
  const id = useId(),
    [index, set] = useState<number | null>(null)
  const H = large ? 210 : 54,
    W = large ? 680 : 184
  const lowest = Math.min(...values),
    highest = Math.max(...values)
  const padding = times ? Math.max((highest - lowest) * 0.12, highest * 0.00001) : large ? 6 : 1
  const min = Math.max(0, lowest - padding),
    max = times ? highest + padding : Math.min(100, highest + padding)
  const label = (n: number) => (times ? price(n) : fmt(n, 1) + '%')
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * (W - 10) + 5,
    ((max - v) / (max - min)) * (H - 14) + 7,
  ])
  const path = pts
    .map(([x, y], i) => {
      if (!i) return 'M ' + x + ' ' + y
      const [prevX, prevY] = pts[i - 1],
        r = (x - prevX) * 0.32
      return 'C ' + (prevX + r) + ' ' + prevY + ' ' + (x - r) + ' ' + y + ' ' + x + ' ' + y
    })
    .join(' ')
  const active = index == null ? pts.length - 1 : Math.min(index, pts.length - 1)
  const [x, y] = pts[active]
  return (
    <div
      className={times ? 'chart bigChart feedChart' : large ? 'chart bigChart' : 'chart'}
      onPointerMove={
        large
          ? (e) => {
              let r = e.currentTarget.getBoundingClientRect()
              set(Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1))))
            }
          : undefined
      }
      onPointerLeave={() => set(null)}
    >
      {large && (
        <div className="axes">
          {[max, (min + max) / 2, min].map((n) => (
            <span key={n}>{label(n)}</span>
          ))}
        </div>
      )}
      <svg
        viewBox={'0 0 ' + W + ' ' + H}
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        role="img"
        aria-label={
          (times ? 'Reflector USD prices, latest ' : 'Yes odds by trade, currently ') +
          label(values.at(-1)!)
        }
      >
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".22" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {large &&
          [7, H / 2, H - 7].map((n) => (
            <path key={n} d={'M0 ' + n + ' H' + W} stroke="#2a2932" strokeDasharray="5 5" />
          ))}
        <path d={path + ' L' + (W - 5) + ' ' + H + 'H5Z'} fill={'url(#' + id + ')'} />
        <path
          d={path}
          stroke="currentColor"
          strokeWidth={large ? 2.5 : 1.8}
          vectorEffect="non-scaling-stroke"
          fill="none"
          strokeLinecap="round"
        />
        {index !== null && <path stroke="currentColor" strokeOpacity=".6" d={'M' + x + ' 0 V' + H} />}
        <circle cx={x} cy={y} r={large ? 7 : 5} fill="currentColor" opacity=".2" />
        <circle cx={x} cy={y} r={large ? 4 : 2.6} fill="currentColor" />
      </svg>
      {index != null && (
        <span
          className="tip"
          style={{ left: Math.min(90, Math.max(10, (x / W) * 100)) + '%', top: y - 32 }}
        >
          {label(values[active])}
          {times && (
            <small>
              {new Date(times[active] * 1000).toLocaleTimeString('en-GB', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </small>
          )}
        </span>
      )}
    </div>
  )
}
export const Spinner = () => <LoaderCircle size={18} className="spin" />
export function Dialog({
  title,
  close,
  children,
  locked = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !locked) close()
      }}
    >
      <div className="dialogBody">
        <div className="line dialogTop">
          <h2>{title}</h2>
          <button className="icon" disabled={locked} onClick={close} aria-label="Close">
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function CopyButton({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [done, set] = useState(false)
  if (native && text.startsWith(linkBase))
    return (
      <button className="ghost" onClick={() => shareLink(text)}>
        <Share2 size={16} />
        {label.replace(/^Copy/, 'Share')}
      </button>
    )
  return (
    <button
      className="ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set(true)
          setTimeout(() => set(false), 1600)
        } catch {
          window.prompt(label, text)
        }
      }}
    >
      {done ? <Check size={16} /> : <Copy size={16} />}
      {done ? 'Copied' : label}
    </button>
  )
}
export function LinkOut({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="external" target="_blank" rel="noreferrer" href={href}>
      {children}
      <ArrowUpRight size={15} />
    </a>
  )
}
export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="line stat">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  )
}
