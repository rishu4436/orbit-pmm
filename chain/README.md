# Stellar Testnet adapter

Orbit reads all four Testnet deployments. The five original markets use v1. They remain available through the Pilot filter and support buying and claiming. Orbit v2 has its own market IDs, accounts, receipts and liquidity. The app keys markets by both contract version and ID. New markets created in the app use [v4](v4.json). See the [operator guide](../contract/README.md) for independent v3 setup, TTL extension and future resolutions. The v2 pilot instructions below refer to the original [v2 release](https://github.com/rishu4436/orbit-pmm/tree/5d2b202da6db23dde326c821325b0bf2add1ea94).

## Verify the deployment

Run the commands below from the project root using Node 24 and `npm ci`.

- `npm run verify:v4` checks the deployed Wasm, constructor arguments and [receipts](v4-receipts.json) against the public Testnet records.
- `node --use-env-proxy --import tsx chain/verify.ts` checks the public v2 module digest, pilot and QA transaction confirmations, then reconciles the QA settlement and refund. RPC retains past transactions for a limited period.
- `node --use-env-proxy --import tsx chain/archive.ts` refreshes the launch snapshot of markets and public receipts. The browser requests ledger state, wallet positions and fresh events after loading. The saved snapshot is for browsing while disconnected.
- `npm test` includes an offline replay of v2 payout floors and historical chart odds from pilot trades.
- `node --use-env-proxy --import tsx chain/qa.ts` runs a new transaction lifecycle on an isolated Testnet instance. It uses a temporary Friendbot account and the pilot module. It replaces the QA receipts on successful completion. Allow about four minutes for trading, settlement and refund windows.

The pilot contract is [CAFQ…OXIY](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY). The full address, deployment ledger and code digest are in [deployment.json](deployment.json). [Pilot receipts](pilot-receipts.json) record synthetic activity in test XLM. [QA receipts](qa-receipts.json) document a separate experiment. [Automatic XLM and BTC rounds](../rounds/README.md) require the keeper to be running or a participant to trigger the permissionless opening and settlement calls.

## Wallets

Temporary wallets generate a new Testnet key in the browser and use Friendbot. Session storage keeps the key in this tab through reloads. Disconnecting or closing the tab clears access.

Passkeys require HTTPS or localhost and an authenticator that supports the WebAuthn PRF extension. The authenticator produces a domain-bound wallet seed during sign-in. The browser stores the credential ID locally and holds the unlocked key in memory during the session. Use the same browser profile and origin to reconnect. The browser never downgrades an unsupported passkey request to an unrelated temporary wallet.

Freighter must be on Stellar Testnet. Signed transactions are checked against the prepared transaction before broadcast.

## Reset a legacy v2 demo

For v2, use a separate checkout at the v2 release above and follow the contract guide at that revision. To provision a new pilot, run `NEW_PILOT=1 node --use-env-proxy --import tsx chain/deploy.ts ../my-orbit-test-wallets`. This writes replacement deployment and pilot receipt files, so use a fresh checkout to preserve the original evidence. The test wallet directory must be outside the website root. Use a new directory for each new deployment. The first test wallet resolves these five manual markets. Local keys stay outside the repository.

The script uploads and verifies the module, funds paired liquidity and exit vaults, then places demo trades. To resume an interrupted pilot, run the same command without `NEW_PILOT=1` using the same directory. Rerun the QA script, start the keeper and refresh the snapshot. If the original v1 deployment has expired from Testnet, the adapter skips the unavailable pilot.

## Maintaining Testnet storage

Run `node --use-env-proxy --import tsx chain/renew.ts` to inspect the remaining lifetime of the v2 instance, code, and original manual pilot markets and positions known to the archive. The default command only reads. Adding `--extend` uses an ephemeral Friendbot wallet to extend eligible entries to 1,036,800 ledgers, roughly 60 days at five seconds per ledger. It compares the stored values before and after the operation.

On December 29 we confirmed the [first 20 entries](https://stellar.expert/explorer/testnet/tx/d7be17bd8e1966149954a2f2f6dde16bcc4161de7a648db17acc8b82141f49d1) and [other eight entries](https://stellar.expert/explorer/testnet/tx/fa6061c50c1b0fe881988321db550bb73a33f4614f980568463c4eef2100b144) through at least ledger 7,543,845. An extension covers the listed entries once. Later positions, ongoing Testnet retention and network resets have their own lifecycles.
