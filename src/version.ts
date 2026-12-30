import v4 from '../chain/v4.json'
import v3 from '../chain/v3.json'
import v2 from '../chain/deployment.json'

export const v4Enabled = !!v4.contractId
if (
  v4Enabled &&
  (!/^C[A-Z2-7]{55}$/.test(v4.contractId) ||
    !/^G[A-Z2-7]{55}$/.test(v4.reader) ||
    !Number.isSafeInteger(v4.deployedLedger) ||
    v4.deployedLedger <= 0 ||
    v4.oracle !== v3.oracle ||
    !/^[0-9a-f]{64}$/.test(v4.wasmHash) ||
    [v3.contractId, v2.contractId].includes(v4.contractId))
)
  throw Error('Invalid v4 Testnet manifest')
export const currentVersion = v4Enabled ? 4 : 3
export function v4Id() {
  if (!v4Enabled) throw Error('Orbit v4 has no Testnet deployment yet.')
  return v4.contractId
}
