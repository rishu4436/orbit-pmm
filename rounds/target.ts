// A process owns one cadence and one contract. Never accept a caller-supplied
// contract ID, network URL, signing key or feed from the worker configuration.
import { xdr } from '@stellar/stellar-sdk'
import v2 from '../chain/deployment.json'
import v3 from '../chain/v3.json'
import { sc } from '../src/ledger.ts'
import { FEED, PERIOD, PERIODS, type Ticker } from './schedule.ts'

export function workerTarget(version = '2', seconds = String(PERIOD)) {
  if (version !== '2' && version !== '3') throw Error('ORBIT_WORKER_VERSION must be 2 or 3')
  const period = PERIODS.find((n) => String(n) === seconds)
  if (!period || (version === '2' && period !== PERIOD))
    throw Error('ORBIT_ROUND_SECONDS must be 900 for v2 or 300, 900, 3600 or 86400 for v3')
  const manifest = version === '3' ? v3 : v2
  if (manifest.oracle !== FEED || !manifest.contractId || !manifest.deployedLedger)
    throw Error('Missing or invalid Stellar Testnet deployment')
  return {
    version: Number(version),
    manifest,
    period,
    create: version === '3' ? 'create_interval' : 'create_round',
    lookup: version === '3' ? 'interval_id' : 'round_id',
    args(asset: Ticker, opens: number) {
      const args = [xdr.ScVal.scvSymbol(asset), sc.time(opens)]
      if (version === '3') args.push(sc.time(period))
      return args
    },
  }
}

export const target = workerTarget(process.env.ORBIT_WORKER_VERSION, process.env.ORBIT_ROUND_SECONDS)
