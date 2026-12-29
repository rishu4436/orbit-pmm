import { useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { LinkOut } from './visual'
import type { Snapshot } from './model'
import { explorer, stamp } from './util'

const sequence = [
  [
    'filled',
    'A limit order fills',
    'A trader deposits 20 test XLM for Yes. The trader fills the order once its minimum payout is met.',
  ],
  [
    'partial',
    'A quarter of the position sells',
    'The exit vault buys 25% of the trader’s position for 4.5 XLM. The rest stays exposed to the result.',
  ],
  [
    'propose',
    'The creator proposes Yes',
    'The question is whether Orbit v3 deployed at ledger 6,508,349. The proposal cites the deployment transaction.',
  ],
  [
    'dispute',
    'Another wallet challenges',
    'The challenge asks whether the ledger refers to the earlier code upload or the actual contract creation.',
  ],
  [
    'ruling',
    'The arbiter confirms Yes',
    'The evidence distinguishes the two transactions. The arbiter confirms that the contract was created at ledger 6,508,349.',
  ],
  [
    'claim',
    'The remaining position pays out',
    'The trader claims 26.9747898 XLM. Including the earlier sale, the 20 XLM prediction earned 11.4747898 XLM before fees.',
  ],
  [
    'execute',
    'The pledge is released',
    'The result also releases 3 test XLM from a separate escrow to the designated recipient.',
  ],
] as const
export function Walkthrough({ s }: { s: Snapshot }) {
  const [index, show] = useState(0)
  const [action, label, note] = sequence[index]
  const history = s.activity.filter((e) => e.id === 8 && e.version === 3)
  const holder = history.find((x) => x.action === 'partial')?.address
  const row = history.find((e) => e.action === action && (action !== 'claim' || e.address === holder))
  if (!row || !holder) return null
  return (
    <div className="guidedSteps">
      <div className="line">
        <small>
          Testnet replay · {index + 1} / {sequence.length}
        </small>
        <div className="row">
          <button
            className="icon"
            aria-label="Previous trade step"
            disabled={index === 0}
            onClick={() => show(index - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="icon"
            aria-label="Next trade step"
            disabled={index === sequence.length - 1}
            onClick={() => show(index + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <h3>{label}</h3>
      <p>{note}</p>
      <div className="line">
        <small>{stamp(row.time)}</small>
        <LinkOut href={explorer('tx', row.hash)}>Transaction</LinkOut>
      </div>
      <div className="line">
        <a href="#market/3/8">
          See the ruling <ArrowUpRight size={14} />
        </a>
        <a href={'#market/3/8/receipt/' + holder}>
          See the receipt <ArrowUpRight size={14} />
        </a>
      </div>
    </div>
  )
}
