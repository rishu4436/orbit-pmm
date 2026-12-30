// The network is fixed for every path, including imported wallet signatures.
import {
  Account,
  Address,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk'
import type { Transaction } from '@stellar/stellar-sdk'

export const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 16000 })
export const network = Networks.TESTNET
export const v1 = 'CAHOK532O42MJBIXL5JHZHUG4O2DCL5KE7ORMG6HLIADZL4QQ3OJFE5C'
export const lookup = 'GAF6QFFHJP5FJ7FG2Q7W3PEUVYVJWFPWUT4WWQAOVOQPB2D5JJHY42YU'
export const unit = 10_000_000
export const xlm = (n: bigint | number = 0) => Number(n) / unit
export const stroops = (x: number) => {
  const raw = Math.round(x * unit)
  if (!Number.isSafeInteger(raw) || raw < 0) throw Error('Enter a valid XLM amount.')
  return BigInt(raw)
}
export const sc = {
  id: (value: number) => nativeToScVal(value, { type: 'u32' }),
  money: (value: number) => nativeToScVal(stroops(value), { type: 'i128' }),
  address: (value: string) => new Address(value).toScVal(),
  time: (value: number) => nativeToScVal(BigInt(Math.trunc(value)), { type: 'u64' }),
  text: (value: string) => nativeToScVal(value, { type: 'string' }),
  side: (value: boolean) => nativeToScVal(value, { type: 'bool' }),
}
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await work()
    } catch (e) {
      const { code, message } = e as { code?: number; message?: string }
      if (i >= 4 || (code !== -32004 && !/429|preflight queue|temporar|timeout/i.test(message || '')))
        throw e
      await wait(450 * (1 + i) + Math.random() * 400)
    }
  }
}
export const build = (account: Account, op: xdr.Operation) =>
  new TransactionBuilder(account, { fee: '5000', networkPassphrase: network })
    .addOperation(op)
    .setTimeout(120)
    .build()

export async function read(id: string, method: string, ...args: xdr.ScVal[]) {
  const tx = build(new Account(lookup, '0'), new Contract(id).call(method, ...args))
  const sim = await retry(() => server.simulateTransaction(tx))
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result)
    throw Error('error' in sim ? String(sim.error) : 'Quote unavailable.')
  return scValToNative(sim.result.retval)
}
export async function submit(tx: Transaction) {
  const result = await server.sendTransaction(tx)
  if (result.status !== 'PENDING' && result.status !== 'DUPLICATE') {
    const code = result.errorResult?.result().switch().name
    throw Error(
      code === 'txBadSeq'
        ? 'Wallet sequence changed. Refresh and retry.'
        : 'Submission failed: ' + (code || result.status),
    )
  }
  for (let step = 0; step < 40; step++) {
    await wait(step ? 1350 : 2300)
    const receipt = await server.getTransaction(result.hash).catch(() => null)
    if (!receipt || receipt.status === 'NOT_FOUND') continue
    if (receipt.status === 'FAILED')
      throw Error('Order not filled. Check the latest quote and retry. Transaction ' + result.hash)
    return {
      hash: result.hash,
      ledger: receipt.ledger,
      value: receipt.returnValue ? scValToNative(receipt.returnValue) : undefined,
    }
  }
  throw Error('Confirmation pending. Check activity before retrying. Transaction ' + result.hash)
}

// Read up to 90 keys per request. Build keys lazily so several weeks of
// quarter-hour rounds never allocate all the XDR structures in one batch.
export async function fetchEntries(
  chain: Contract,
  keys: { name: string; id: number; account?: string; num?: number }[],
  accept: (name: string, id: number, item: ReturnType<typeof scValToNative>, num?: number) => void,
) {
  let cursor = 0
  async function worker() {
    while (cursor < keys.length) {
      let end = Math.min(cursor + 90, keys.length)
      // Keep a market, its account and its pledge on one ledger snapshot.
      while (
        end < keys.length &&
        end > cursor &&
        keys[end].num == null &&
        keys[end].id === keys[end - 1].id
      )
        end--
      if (end === cursor) throw Error('Too many keys for one market.')
      const batch = keys.slice(cursor, end)
      cursor = end
      const page = batch.map(({ name, id, account, num }) => {
        const key = xdr.ScVal.scvVec([
          xdr.ScVal.scvSymbol(name),
          sc.id(id),
          ...(num != null ? [sc.id(num)] : []),
          ...(account ? [sc.address(account)] : []),
        ])
        return xdr.LedgerKey.contractData(
          new xdr.LedgerKeyContractData({
            contract: chain.address().toScAddress(),
            key,
            durability: xdr.ContractDataDurability.persistent(),
          }),
        )
      })
      const { entries } = await retry(() => server.getLedgerEntries(...page))
      for (const entry of entries) {
        const data = entry.val.contractData()
        const [name, id, num] = scValToNative(data.key())
        accept(name, id, scValToNative(data.val()), num)
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
