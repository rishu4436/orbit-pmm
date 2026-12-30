import { useMemo, useState } from 'react'
import { SlidersHorizontal, RotateCcw } from 'lucide-react'
import { scenario } from './scenario'
import { xlm } from './replay'
import { fmt, money, clock } from './util'
import { Stat } from './visual'
import './simulator.css'

const defaults = { flow: 0, yes: true, amount: 20, left: 3600, floor: 75 }
export function Simulator() {
  const [inputs, set] = useState(defaults)
  const { flow, yes, amount, left, floor } = inputs
  const { market, terms, order, exit } = useMemo(
    () => scenario(flow, yes, amount, left, floor * 100),
    [flow, yes, amount, left, floor],
  )
  const slider = (
    field: Exclude<keyof typeof defaults, 'yes'>,
    title: string,
    value: string,
    min: number,
    max: number,
    step: number,
  ) => (
    <label>
      <span className="line">
        {title}
        <strong>{value}</strong>
      </span>
      <input
        type="range"
        aria-label={title}
        min={min}
        max={max}
        step={step}
        value={inputs[field]}
        onChange={(e) => set({ ...inputs, [field]: Number(e.target.value) })}
      />
    </label>
  )
  return (
    <div className="wrap subpage simulator">
      <div className="row labLabel">
        <SlidersHorizontal size={15} /> Orbit v4 · Simulation
      </div>
      <h1>Test a trade</h1>
      <p>
        Try a one-hour market with 200 XLM in opening liquidity and an 80 XLM exit vault. All amounts
        are simulated.
      </p>
      <div className="labGrid">
        <section className="panel">
          <div className="line">
            <h3>Market conditions</h3>
            <button className="plain" onClick={() => set(defaults)}>
              <RotateCcw size={14} /> Reset
            </button>
          </div>
          {slider(
            'flow',
            'First trade',
            flow ? (flow > 0 ? 'Yes · ' : 'No · ') + money(Math.abs(flow)) : 'None',
            -50,
            50,
            5,
          )}
          {slider('left', 'Time to close', clock(left), 0, 3600, 15)}
          {slider('floor', 'Vault floor', floor + '%', 50, 100, 5)}
          <div className="labSides">
            {[true, false].map((side) => (
              <button
                key={String(side)}
                aria-pressed={side === yes}
                onClick={() => set({ ...inputs, yes: side })}
              >
                {side ? 'Buy Yes' : 'Buy No'}
              </button>
            ))}
          </div>
          {slider('amount', 'Your stake', money(amount), 1, 80, 1)}
        </section>
        <section className="panel" aria-live="polite">
          <h3>Winning payout</h3>
          <div className="labPayout">
            {order
              ? money(xlm(order.face))
              : left <= 60
                ? 'Trading locked'
                : terms.limit < BigInt(amount) * 10000000n
                  ? 'Over order limit'
                  : 'No valid quote'}
          </div>
          <div className="line">
            <span className="green">Yes {fmt(market.yesPct)}%</span>
            <span className="red">No {fmt(100 - market.yesPct)}%</span>
          </div>
          <div className="labTrack">
            <div style={{ width: market.yesPct + '%' }} />
          </div>
          <Stat label="Order limit">{money(xlm(terms.limit))}</Stat>
          <Stat label="Wallet limit">{money(xlm(terms.wallet))}</Stat>
          <Stat label="Entry fee">{left <= 60 ? 'Closed' : fmt(Number(terms.fee) / 100) + '%'}</Stat>
          <Stat label="LP fee share">{order ? money(xlm(order.fee - order.credit)) : '—'}</Stat>
          <Stat label="Opposing credit">{order ? money(xlm(order.credit)) : '—'}</Stat>
          <hr />
          <Stat label="Protected vault capital">{money((80 * floor) / 100)}</Stat>
          <Stat label="Largest immediate sale">
            {exit ? fmt(exit.bps / 100) + '%' : order ? 'No bid' : '—'}
          </Stat>
          <Stat label="Exit discount">
            {exit?.discount != null ? fmt(exit.discount / 100) + '%' : '—'}
          </Stat>
          <Stat label="Cash on sale">{exit ? money(exit.cash) : '—'}</Stat>
        </section>
      </div>
      <p>
        The first trade happens at opening. Your quote reflects its effect on the odds and how recently
        they moved. The vault bids for as much of your new position as it can cover. Trading locks in
        the last minute.
      </p>
    </div>
  )
}
