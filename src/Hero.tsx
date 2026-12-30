import { native } from './mobile'
import { useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Download,
  Play,
  Repeat2,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react'
import type { Snapshot } from './model'
import { featured } from './discovery'
import { Dialog, LinkOut, Stellar } from './visual'
import { explorer, fmt, route } from './util'
import archived from '../chain/snapshot.json'

function Replay({ s }: { s: Snapshot }) {
  const [index, set] = useState(2)
  const [details, inspect] = useState(false)
  const data = useMemo(() => featured(s) ?? featured(archived as Snapshot), [s])
  if (!data) return null
  const { series, market, owner } = data
  const step = series[index]
  const increase = step.orbit - series[0].orbit
  const x = [18, 220, 422],
    y = (value: number) => 120 - (value - 35) * 15.7
  const points = (metric: 'orbit' | 'shared') =>
    series.map((e, i) => x[i] + ',' + y(e[metric])).join(' ')
  const label = ['20 XLM No', '+40 XLM Yes', '+100 XLM No']
  const explanations = [
    'A trader buys No with 20 test XLM. This is their payout if No wins.',
    'A new Yes trade adds ' +
      fmt(series[1].orbit - series[0].orbit, 7) +
      ' XLM to the first trader’s No payout.',
    'The next buyer also picks No. The first trader keeps their full payout if No wins.',
  ]
  return (
    <div className="replayCard">
      <div className="line">
        <span className="proofLabel">
          <Repeat2 size={16} />
          Payout replay
        </span>
        <button className="traceLink" onClick={() => inspect(true)}>
          Compare pools <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="replayHead line">
        <div>
          <small>Orbit · If No wins</small>
          <b>
            {fmt(step.orbit, 4)} <em>XLM</em>
          </b>
        </div>
        <div>
          <small>Shared pool model</small>
          <b>
            {fmt(step.shared, 4)} <em>XLM</em>
          </b>
        </div>
      </div>
      <svg
        className="payoutChart"
        viewBox="0 0 440 125"
        preserveAspectRatio="none"
        role="img"
        aria-label="Conditional payout across three recorded trades versus a hypothetical pari-mutuel pool"
      >
        <defs>
          <linearGradient id="curveFill" x2="0" y2="1">
            <stop stopColor="#66eabe" stopOpacity=".18" />
            <stop offset="1" stopColor="#66eabe" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[24, 60, 96].map((pos) => (
          <path key={pos} d={'M0 ' + pos + 'H440'} stroke="#ffffff16" strokeDasharray="2 4" />
        ))}
        {x.map((left, i) => (
          <path
            key={left}
            d={'M' + left + ' 4V124'}
            stroke={index === i ? '#ffffff40' : '#ffffff12'}
            strokeDasharray="3 4"
          />
        ))}
        <polygon points={points('orbit') + ' 422,125 18,125'} fill="url(#curveFill)" />
        {(['shared', 'orbit'] as const).map((metric) => {
          const color = metric === 'orbit' ? '#60e3b4' : '#bc9afa'
          return (
            <g key={metric}>
              <polyline
                fill="none"
                points={points(metric)}
                stroke={color}
                strokeWidth={metric === 'orbit' ? 2.6 : 2}
                strokeDasharray={metric === 'orbit' ? '' : '6 5'}
                strokeLinejoin="round"
              />
              {series.map((e, i) => (
                <g key={i}>
                  <circle
                    cx={x[i]}
                    cy={y(e[metric])}
                    r={index === i ? 11 : 0}
                    fill={color}
                    opacity=".14"
                  />
                  <circle
                    cx={x[i]}
                    cy={y(e[metric])}
                    fill={color}
                    r={index === i ? 5 : 3.5}
                    stroke="#15151a"
                    strokeWidth="1.5"
                  />
                </g>
              ))}
            </g>
          )
        })}
        {x.map((_, i) => (
          <rect
            key={i}
            x={[0, 119, 321][i]}
            width={[119, 202, 119][i]}
            height={125}
            fill="transparent"
            cursor="pointer"
            onClick={() => set(i)}
          />
        ))}
      </svg>
      <div className="replaySteps" role="group" aria-label="Walkthrough transactions">
        {label.map((txt, i) => (
          <button key={txt} aria-pressed={index === i} onClick={() => set(i)}>
            {txt}
          </button>
        ))}
      </div>
      <div className="line replayFoot">
        <span>
          <ShieldCheck size={15} />
          {index === 0
            ? 'Starting payout'
            : index === 1
              ? '+' + fmt(increase, 4) + ' XLM earned if No wins'
              : 'Same-side trade · No dilution'}
        </span>
        <a href={route(market) + '/receipt/' + owner}>
          Receipt <ArrowUpRight size={14} />
        </a>
      </div>
      {details && (
        <Dialog title="Compare payouts" close={() => inspect(false)}>
          <p className="reviewTitle">{market.question}</p>
          <p>
            Follow a 20 XLM No prediction through three recorded Stellar Testnet trades. Both columns
            show what that trader would receive if No wins.
          </p>
          <div className="compareTable">
            <div>
              <small>Trade</small>
              <small>Orbit</small>
              <small>Model</small>
            </div>
            {series.map((p, i) => (
              <button key={i} aria-pressed={i === index} onClick={() => set(i)}>
                <span>{label[i]}</span>
                <b>{fmt(p.orbit, 4)}</b>
                <span>{fmt(p.shared, 4)}</span>
              </button>
            ))}
          </div>
          <p>{explanations[index]}</p>
          <div className="line compareLinks">
            <LinkOut href={explorer('tx', step.event.hash)}>View trade</LinkOut>
            <a className="ghost" href={route(market) + '/receipt/' + owner}>
              Payout receipt <ExternalLink size={14} />
            </a>
          </div>
          <details className="formula">
            <summary>How the model works</summary>
            <p>
              The comparison uses a hypothetical zero-fee pari-mutuel pool. Half of the {market.seeded}{' '}
              XLM opening liquidity backs each side, then we add every recorded purchase through the
              selected trade. The No payout is 20 × total pool ÷ total on No. The model can pay more or
              less than Orbit. Orbit amounts come from replaying the actual contract events.
            </p>
          </details>
        </Dialog>
      )}
    </div>
  )
}
export function Hero({ s, guide, explore }: { s: Snapshot; guide: () => void; explore: () => void }) {
  return (
    <section className="wrap hero launch">
      <div className="planet">
        <img src="/ring.webp" alt="" />
      </div>
      <div className="launchCopy">
        <div className="launchEyebrow">
          <Stellar size={16} /> Stellar Testnet · Social predictions
        </div>
        <h1>
          Predict early.
          <br />
          <span>Keep your upside.</span>
        </h1>
        <p>Lock in a minimum payout if you win. Follow traders and verify their trades on Stellar.</p>
        <div className="row launchActions">
          <button className="primary" onClick={explore}>
            Explore markets <ArrowRight size={17} />
          </button>
          <button className="plain" onClick={guide}>
            <Play size={14} fill="currentColor" />
            How it works
          </button>
        </div>
        {!native && (
          <a className="androidDownload" href="/Orbit-PMM-v5.apk" download>
            <Download size={16} aria-hidden="true" />
            Download for Android
            <span>APK · 5.1.0 · 7 MB</span>
          </a>
        )}
      </div>
      {native ? (
        <details className="mobileReplay">
          <summary>Compare payouts</summary>
          <Replay s={s} />
        </details>
      ) : (
        <Replay s={s} />
      )}
    </section>
  )
}
