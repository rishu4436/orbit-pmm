import { device, native, origin } from './mobile'
import { hash, StrKey, Keypair, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk'
import { Buffer } from 'buffer'
import type { Wallet, WalletMode } from './model'
import { network, server, wait } from './ledger'

const session = 'orbit:testnet:session:v2'
const credentialKey = 'orbit:testnet:passkey:v2'
let sessionKey: Keypair | undefined
const randomBytes = () => crypto.getRandomValues(new Uint8Array(32))
const prfSalt = new TextEncoder().encode('orbit.soroban.testnet.wallet.v2')
type PrfResult = AuthenticationExtensionsClientOutputs & {
  prf?: { enabled?: boolean; results?: { first: ArrayBuffer } }
}

// The authenticator derives the wallet seed on demand. Only the credential ID
// stays in local storage; a PRF login is never downgraded to a temporary wallet.
async function unlockPasskey() {
  if (!window.isSecureContext || !navigator.credentials || !window.PublicKeyCredential)
    throw Error('Passkeys require HTTPS and a compatible device.')
  let id = localStorage.getItem(credentialKey)
  const extensions = { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs
  if (!id) {
    const credential = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Orbit Testnet' },
        user: { id: randomBytes(), name: 'Orbit Testnet', displayName: 'Orbit Testnet' },
        challenge: randomBytes(),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        timeout: 90000,
        authenticatorSelection: { userVerification: 'required', residentKey: 'required' },
        extensions,
      },
    })) as PublicKeyCredential | null
    if (!credential) throw Error('Passkey creation cancelled.')
    const prf = (credential.getClientExtensionResults() as PrfResult).prf
    if (!prf?.enabled && !prf?.results?.first)
      throw Error('This authenticator does not support passkey PRF.')
    id = Buffer.from(credential.rawId).toString('base64')
    localStorage.setItem(credentialKey, id)
    if (prf.results?.first) return Keypair.fromRawEd25519Seed(Buffer.from(prf.results.first))
  }
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(),
      allowCredentials: [{ type: 'public-key', id: Uint8Array.from(Buffer.from(id, 'base64')) }],
      userVerification: 'required',
      timeout: 90000,
      extensions,
    },
  })) as PublicKeyCredential | null
  const seed = (credential?.getClientExtensionResults() as PrfResult | undefined)?.prf?.results?.first
  if (!seed) throw Error('This authenticator does not support passkey PRF.')
  return Keypair.fromRawEd25519Seed(Buffer.from(seed))
}

async function fundTestnet(address: string) {
  const response = await fetch('https://friendbot.stellar.org/?addr=' + address, {
    signal: AbortSignal.timeout(40000),
  })
  for (let i = 0; i < 5; i++) {
    if (await server.getAccount(address).catch(() => null)) return
    if (!response.ok) break
    await wait(1000)
  }
  throw Error('Stellar Friendbot is busy. Please retry in a moment.')
}

export async function connect(mode: WalletMode): Promise<Wallet> {
  let address: string
  let key: Keypair | undefined
  if (mode === 'device') {
    if (!native) throw Error('Open Orbit on Android.')
    const result = await device.wallet({ operation: 'unlock' })
    address = StrKey.encodeEd25519PublicKey(Buffer.from(result.publicKey, 'base64'))
    if (!(await server.getAccount(address).catch(() => null))) await fundTestnet(address)
  } else if (mode === 'freighter') {
    const api = await import('@stellar/freighter-api')
    if (!(await api.isConnected()).isConnected) throw Error('Freighter extension not detected.')
    const access = await api.requestAccess()
    if (access.error || !access.address) throw Error('Freighter connection cancelled.')
    if ((await api.getNetwork()).networkPassphrase !== network)
      throw Error('Switch Freighter to Testnet.')
    address = access.address
  } else {
    key = mode === 'passkey' ? await unlockPasskey() : Keypair.random()
    address = key.publicKey()
    if (mode === 'temporary' || !(await server.getAccount(address).catch(() => null)))
      await fundTestnet(address)
  }
  sessionKey = key
  sessionStorage.setItem(
    session,
    JSON.stringify({ address, mode, temporary: mode === 'temporary' ? key?.secret() : undefined }),
  )
  return { address, mode }
}
export function restore(): Wallet | null {
  try {
    const { address, mode, temporary } = JSON.parse(sessionStorage.getItem(session) || 'null')
    if (mode === 'temporary') {
      sessionKey = Keypair.fromSecret(temporary)
      if (sessionKey.publicKey() !== address) return null
    } else if (mode !== 'freighter' && mode !== 'passkey') return null
    return { address, mode }
  } catch {
    return null
  }
}
export function disconnect() {
  sessionKey = undefined
  sessionStorage.removeItem(session)
}
async function signDevice(wallet: Wallet, digest: Buffer, operation: 'transaction' | 'social') {
  const pair = Keypair.fromPublicKey(wallet.address)
  const answer = await device.wallet({
    operation,
    expected: pair.rawPublicKey().toString('base64'),
    digest: digest.toString('base64'),
  })
  if (!answer.signature || !pair.verify(digest, Buffer.from(answer.signature, 'base64')))
    throw Error('The device wallet did not match.')
  return answer.signature
}
export async function sign(tx: Transaction, wallet: Wallet) {
  if (tx.source !== wallet.address || tx.networkPassphrase !== network)
    throw Error('Wallet or network changed.')
  if (wallet.mode === 'device') {
    tx.addSignature(wallet.address, await signDevice(wallet, tx.hash(), 'transaction'))
    return tx
  }
  if (wallet.mode === 'freighter') {
    const api = await import('@stellar/freighter-api')
    const { signedTxXdr, error, signerAddress } = await api.signTransaction(tx.toXDR(), {
      address: wallet.address,
      networkPassphrase: network,
    })
    if (error || !signedTxXdr) throw Error('Signing cancelled.')
    const signed = TransactionBuilder.fromXDR(signedTxXdr, network)
    if ((signerAddress && signerAddress !== wallet.address) || !signed.hash().equals(tx.hash()))
      throw Error('Wallet returned a different transaction.')
    return signed as Transaction
  }
  if (wallet.mode === 'passkey' && !sessionKey) sessionKey = await unlockPasskey()
  if (!sessionKey || sessionKey.publicKey() !== wallet.address)
    throw Error('Reconnect your wallet to sign.')
  tx.sign(sessionKey)
  return tx
}

export async function signSocial(wallet: Wallet, message: string) {
  if (!message.startsWith('Orbit PMM social · Stellar Testnet\n' + origin + '\n'))
    throw Error('Invalid Orbit action.')
  const digest = hash(Buffer.from('Stellar Signed Message:\n' + message))
  if (wallet.mode === 'device') return signDevice(wallet, digest, 'social')
  if (wallet.mode === 'freighter') {
    const api = await import('@stellar/freighter-api')
    const result = await api.signMessage(message, {
      address: wallet.address,
      networkPassphrase: network,
    })
    if (result.error || !result.signedMessage || result.signerAddress !== wallet.address)
      throw Error('Message signing cancelled.')
    const sig =
      typeof result.signedMessage === 'string'
        ? Buffer.from(result.signedMessage, 'base64')
        : Buffer.from(result.signedMessage)
    if (!Keypair.fromPublicKey(wallet.address).verify(digest, sig))
      throw Error('Freighter could not confirm this message.')
    return sig.toString('base64')
  }
  if (wallet.mode === 'passkey' && !sessionKey) sessionKey = await unlockPasskey()
  if (!sessionKey || sessionKey.publicKey() !== wallet.address) throw Error('Reconnect your wallet.')
  return sessionKey.sign(digest).toString('base64')
}
