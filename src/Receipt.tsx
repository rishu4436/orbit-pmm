import { linkBase } from './mobile'
import { useMemo } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import type { Activity, Market } from './model'
import { replay } from './replay'
import { displayAct, explorer, fmt, money, route, short, stamp } from './util'
import { CopyButton, Dialog, LinkOut, Stat } from './visual'

const delta = (n: number) => (n > 0 ? '+' : '') + fmt(n, 7)
export function receiptLink(m: Market, owner: string) {
  return route(m) + '/receipt/' + owner
}
export function PayoutReceipt({
  m,
  activity,
  owner,
}: {
  m: Market
  activity: Activity[]
  owner: string
}) {
  const proof = useMemo(() => replay(m, activity, owner), [m, activity, owner])
  const link = linkBase + receiptLink(m, owner)
  const ordered = activity.filter((e) => e.address === owner)
  const amount = (type: string[]) =>
    ordered.reduce((total, e) => total + (type.includes(e.action) ? e.amount : 0), 0)
  const paid = amount(['claim'])
  return (
    <Dialog
      title="Payout receipt"
      close={() => {
        location.hash = route(m)
      }}
    >
      <p className="reviewTitle">{m.question}</p>
      <div className="line">
        <LinkOut href={explorer('account', owner)}>{short(owner)}</LinkOut>
        <CopyButton text={link} label="Copy receipt" />
      </div>
      {!proof?.log.length ? (
        <p className="networkNote">A complete trade history for this wallet is unavailable.</p>
      ) : (
        <>
          <div className="stats">
            <Stat label="Total traded">{money(amount(['buy', 'switch', 'reuse']))}</Stat>
            {amount(['take_back']) > 0 && (
              <Stat label="Recovered incl. reuse">{money(amount(['take_back']))}</Stat>
            )}
            {amount(['cashout', 'partial']) > 0 && (
              <Stat label="Vault sale">{money(amount(['cashout', 'partial']))}</Stat>
            )}
            <Stat label="Yes payout">
              <span className="green">{money(proof.yes)}</span>
            </Stat>
            <Stat label="No payout">
              <span className="red">{money(proof.no)}</span>
            </Stat>
            {m.result && <Stat label="Result">{m.result.toUpperCase()}</Stat>}
            {paid > 0 && (
              <Stat label="Claim incl. liquidity">
                <LinkOut href={explorer('tx', ordered.find((e) => e.action === 'claim')!.hash)}>
                  {money(paid)}
                </LinkOut>
              </Stat>
            )}
          </div>
          <p className="proofNote">
            <ShieldCheck size={15} /> Replayed from Testnet trades · Excludes LP shares
          </p>
          <div className="trail">
            <div className="trailHead">
              <span>Payout changes</span>
              <span>Yes · XLM</span>
              <span>No · XLM</span>
            </div>
            {proof.log.map(({ event, deltaYes, deltaNo }, i) => (
              <a
                target="_blank"
                rel="noreferrer"
                key={event.hash + i}
                href={explorer('tx', event.hash)}
              >
                <div>
                  {owner === event.address ? displayAct(event) : 'Trade credit'}{' '}
                  <ExternalLink size={12} />
                  <small>{stamp(event.time)}</small>
                </div>
                {[deltaYes, deltaNo].map((n, index) => (
                  <span key={index} className={n > 0 ? 'green' : n < 0 ? 'red' : ''}>
                    {n ? delta(n) : '—'}
                  </span>
                ))}
              </a>
            ))}
          </div>
        </>
      )}
    </Dialog>
  )
}
