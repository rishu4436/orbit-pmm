import { useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import demo from '../chain/demo-v4.json'
import deployment from '../chain/v4-receipts.json'
import { LinkOut } from './visual'
import { explorer, fmt } from './util'

const { transactions: tx, result, accounts } = demo
const amount = (value: number) => fmt(value, 7) + ' test XLM'
const market = '#market/4/' + tx.order.market
const created = fmt(deployment.receipts.deploy.ledger, 0)
const uploaded = fmt(deployment.receipts.wasm.ledger, 0)
const sequence = [
  [
    tx.order,
    'A trader places a Yes limit order',
    `The trader puts ${amount(result.orderXLM)} in escrow. The order can fill only if a Yes win would pay at least ${amount(result.minimumXLM)}.`,
  ],
  [
    tx.fill,
    'Another wallet submits the fill',
    `The contract checks the minimum and spends the escrowed stake. The trader now holds a claim worth ${amount(result.filledXLM)} if Yes wins.`,
  ],
  [
    tx.sale,
    `The trader sells ${result.soldPct}%`,
    `The funded exit vault pays ${amount(result.cashXLM)} immediately. The remaining position pays ${amount(result.remainingPayoutXLM)} if Yes wins.`,
  ],
  [
    tx.proposal,
    'The resolver proposes Yes',
    `The question asks whether Orbit v4 was created on Stellar Testnet at ledger ${created}. The resolver cites the contract creation transaction.`,
  ],
  [
    tx.challenge,
    'A second wallet challenges the result',
    'The challenger asks the arbiter to distinguish two transactions. Uploading the contract code happened before creating the contract itself.',
  ],
  [
    tx.ruling,
    'The arbiter confirms Yes',
    `Stellar recorded the code upload at ledger ${uploaded} and the contract creation at ${created}. The creation ledger decides this market.`,
  ],
  [
    tx.claim,
    'The trader claims the remaining payout',
    `The wallet receives ${amount(result.remainingPayoutXLM)}. Adding the earlier sale and subtracting the stake leaves ${amount(result.netBeforeNetworkFeesXLM)} before network fees.`,
  ],
] as const

export function Walkthrough({ close }: { close: () => void }) {
  const [index, show] = useState(0)
  const [row, label, note] = sequence[index]
  return (
    <section className="guidedSteps" aria-label="Testnet trade replay">
      <div className="line">
        <small>
          V4 replay · {index + 1} / {sequence.length}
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
      <div aria-live="polite" aria-atomic="true">
        <h3>{label}</h3>
        <p>{note}</p>
      </div>
      <div className="line">
        <small>Ledger {fmt(row.ledger, 0)}</small>
        <LinkOut href={explorer('tx', row.hash)}>Transaction</LinkOut>
      </div>
      <div className="line">
        <a href={market} onClick={close}>
          See the ruling <ArrowUpRight size={14} />
        </a>
        <a href={market + '/receipt/' + accounts.blue} onClick={close}>
          See the receipt <ArrowUpRight size={14} />
        </a>
        <LinkOut href="https://github.com/rishu4436/orbit-pmm/blob/main/chain/demo-v4.json">
          GitHub evidence
        </LinkOut>
      </div>
    </section>
  )
}
