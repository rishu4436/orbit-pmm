# Orbit PMM v4 · Testnet results

The [v4 contract](https://stellar.expert/explorer/testnet/contract/CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2) is `CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2`. Stellar Testnet confirmed the [Wasm upload](https://stellar.expert/explorer/testnet/tx/8fc64f4825fe9d6f87d5b99c28ae7ce277075bcc2c3ca503cde62c553f211dea) at ledger 6518102 and [contract creation](https://stellar.expert/explorer/testnet/tx/ec83847422598a593705fc6e41f5331b1b218464ed4187e6d4d2694e6c23342d) at 6518103. [Deployment receipts](chain/v4-receipts.json)

On December 30, 2026 the verifier matched the deployed Wasm byte for byte against the tested release. Its SHA-256 digest is `ec7b09ff9ab439af84056c3c53f7d2d3c9dbb60027a33e38dfeee9dc486ece3e`. The network accepted a read-only simulation of v4 market creation. The initial deployment preceded the first three v4 markets.

## Three v4 markets and 25 Testnet transactions

On December 30, 2026 the [read-only verifier](chain/verify-demo-v4.ts) confirmed all 25 [recorded transactions](chain/demo-v4.json), including two storage lifetime extensions. It checks the contract and market identities, order conditions, sale, dispute and final claim. Run `npm ci` and `npm run verify:demo` to repeat the checks. The verifier reports transactions outside the RPC retention window separately.

- [Market 1](https://orbitpmm.vercel.app/#market/4/1) recorded a 20 XLM Yes trade with a 35.6479061 XLM winning payout. A 30 XLM No trade raised it to 36.0889061 XLM. A 15 XLM Yes purchase left it unchanged.
- [Market 2](https://orbitpmm.vercel.app/#market/4/2) recorded opposing predictions on a Node.js release, with links to the official release source and rules.
- [Market 3](https://orbitpmm.vercel.app/#market/4/3) used a known deployment ledger to exercise the full dispute process. The trader placed a 20 XLM order, sold 25% for 4.243 XLM and claimed 26.7359295 XLM after a ruling. One operator controlled the demo wallets. All amounts are test XLM.

## Contract verification

Run `npm run verify:v4` to check the public release. See [the economic report](docs/v4-economics.md) for local simulations and assumptions.

## Orbit PMM v3 · Testnet results

On December 29, 2026 the read-only verifier matched the deployed module and verified all 80 recorded market transactions on Stellar Testnet. Both native and Wasm suites passed 19 tests each. The website passed 49 tests and responsive Chromium checks from 320 to 1800 pixels. A separate browser session placed a 1 test XLM limit order on market 1, canceled it and verified the refund status.

## Verify v3 without a wallet

1. Open the [live app](https://orbitpmm.vercel.app/). Choose **Compare pools** and select each of the three recorded trades. The mint line comes from actual Orbit payouts on Stellar Testnet. The dashed line models a fee-free pari-mutuel pool with the same purchases and an even split of initial liquidity. Either method can pay more depending on the trades.
2. Open **How it works** for a seven-step replay of a v3 market. Each step links to a Testnet transaction. The embedded video covers the earlier v2 interface.
3. Inspect the [settled market](https://orbitpmm.vercel.app/#market/3/8). A trader [filled a 20 XLM order](https://stellar.expert/explorer/testnet/tx/be546362f6efb394fa2b6e0a79854763cd8541830953b580d6b6c2ea6a72b389) and [sold 25% for 4.5 XLM](https://stellar.expert/explorer/testnet/tx/75055f099a8c507da4670c55e4c69ccb931f46b50be87e3430cc000e42c52ce5). Another wallet [challenged the proposed result](https://stellar.expert/explorer/testnet/tx/0eb0b0d29a19896dce29853b8a81a003048a2a712bb4b383b4be6674c0f12caa). The [ruling](https://stellar.expert/explorer/testnet/tx/f1510523ed8df4ae43ec0ea5c3215ff310f6b0ac0f102982b31fc2f3615416aa) distinguished the contract upload from its creation. The trader [claimed 26.9747898 XLM](https://stellar.expert/explorer/testnet/tx/7d2b8523f26be2d02e474688f3e3437643a539128c3af8d01a8294fb7b545121). A separate pledge [released 3 XLM](https://stellar.expert/explorer/testnet/tx/172aa90be8cde702b9472ae9bcc2bea6ed3833ac1b74ee3681e6fef462bfe65e) to its recipient.
4. Compare the [trader’s receipt](https://orbitpmm.vercel.app/#market/3/8/receipt/GDBCYQMYHSJTXM654IXHBGWB363S74WVQNWSUKDIK426ZMSC7AGNX6QK) with the [public profile](https://orbitpmm.vercel.app/#traders/GDBCYQMYHSJTXM654IXHBGWB363S74WVQNWSUKDIK426ZMSC7AGNX6QK). The prediction earned 4.5 + 26.9747898 − 20 = **11.4747898 test XLM** before fees. Pledge transfers, liquidity and vault funding are excluded.
5. Explore the [linked Best Picture markets](https://orbitpmm.vercel.app/#market/3/4), [limit orders](https://orbitpmm.vercel.app/#market/3/1/orders) and [leaderboard](https://orbitpmm.vercel.app/#traders). The app reads recorded events on first load, then refreshes from the network.

The public [Soroban v3](https://stellar.expert/explorer/testnet/contract/CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV) address is `CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV`. [Deployment](chain/v3-receipts.json) · [Market transactions](chain/demo-v3.json) · [Browser order and cancellation](tests/v3-browser-receipts.json) · [Contract methods](CONTRACT.md)

[Market and review history](docs/review.webp) · [Verification commands](contract/README.md)

# Orbit PMM v2 · Testnet results

[Watch the current demo · 3 min 42 sec](https://orbitpmm.vercel.app/demo.mp4) · [View the v2 receipt](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6) · [Inspect the contract](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY)

On December 29, 2026, we tested Orbit on Stellar Testnet using demo wallets and free test XLM. The initial pilot checks verified 135 distinct transaction receipts. The public deployment test below covers 13 additional transactions. Payouts are conditional on the indicated result.

## One prediction from the walkthrough

The market asks whether XLM will be above $0.12 on January 5. Follow each linked transaction to see what changed for the first trader.

| Event | First trader’s payout if No wins | Change |
| --- | ---: | ---: |
| [Trader buys No for 20](https://stellar.expert/explorer/testnet/tx/f7564d81421faa603ef1bcfcb0a50860bdebebf72d9a53a8c8afbe0fff585849) | 37.5497458 | +37.5497458 |
| [Another wallet buys Yes for 40](https://stellar.expert/explorer/testnet/tx/c7f9f737f005d6906517d70aefccda79f814ecdbda5717207b6e775b0eb5015d) | 37.7466480 | +0.1969022 |
| [Another wallet buys No for 100](https://stellar.expert/explorer/testnet/tx/46090d32b11b7ebf47ab20869e9704b21778ea90667484adb4061211abc8e002) | 37.7466480 | 0 |
| [Trader takes back 5](https://stellar.expert/explorer/testnet/tx/2e052c301fe73393616984cb970877a5cdfb1437535f7f04bec1dbc64a4e0f54) | 30.2386269 | −7.5080211 |
| [Trader releases 5 more and reinvests 4](https://stellar.expert/explorer/testnet/tx/de3328f0cf01585d9b580e31947316fbccd6fa360d250c1c57cc1524293f023c) | 22.6190422 | −7.6195847 |

The last two actions exchanged part of the position for 6 XLM back to the wallet and 4 XLM invested in a Bitcoin market, before network fees. The new position pays 5.7740713 XLM if Yes wins there. The [receipt tests](tests/replay.test.ts) replay both markets from the [saved ledger events](chain/snapshot.json).

## Automated rounds

The first two rounds ran from 15:00 to 15:15 UTC. Reflector supplied both prices. The contract used 14 decimal places and the table rounds the displayed values.

| Round | Opening USD | Closing USD | Settlement |
| --- | ---: | ---: | --- |
| XLM #6 | $0.1091517 | $0.1089849 | [NO](https://stellar.expert/explorer/testnet/tx/fd81364b93222ff0fc3cff170a9bc6d62c7b23e859c60136a6ad330e8f929762) |
| BTC #7 | $48364.6888594 | $48176.3572379 | [NO](https://stellar.expert/explorer/testnet/tx/62cc97eaf5a2ad699e93d3ce990e2e8e185d02567a0e310dd7e5192861bef080) |

A browser wallet bought [4 XLM of Yes](https://stellar.expert/explorer/testnet/tx/c52c7f7867e4964c56effab24d04ae84c0d1d29ab6c4cdd317b3ee41afa17441) and [2 XLM of No](https://stellar.expert/explorer/testnet/tx/a4c2ee6875d6aac9ea264671f0ea28140d7ca18a6c3400ab7bdfc7e891a7ba10) in round #6. It [claimed 4.1212195 XLM](https://stellar.expert/explorer/testnet/tx/df1373d540bda41cebe3de7dc62f1d1098742a6642006eb31ccda6bd33f8d4d2) after settlement. The same wallet [pledged 1 XLM on No](https://stellar.expert/explorer/testnet/tx/948a611de457a99aa1c782151ed77928f8d8457c10825944c9ef4428beb8f6a2). The escrow worker [paid the recipient](https://stellar.expert/explorer/testnet/tx/013083243a74a50f58536cd09cb19cff799867542de3a520a632739d0c9e0391). The [round verifier](rounds/verify.ts) checks both native transfers, including the exact amounts and destinations.

## Public deployment test

On December 29, 2026 a new temporary wallet used the [public app](https://orbitpmm.vercel.app/) to buy [4 XLM of Yes](https://stellar.expert/explorer/testnet/tx/d9116832d0a708a6b3fa1c4900f15cd9a720e2b10dbb430ad1a68ff1fae17ed0) and [2 XLM of No](https://stellar.expert/explorer/testnet/tx/87662535635a7e08cf4ad1e899e120c667baaa4ce0156480ca681bd2c9f1b274) in XLM round #10. It [pledged 1 XLM on No](https://stellar.expert/explorer/testnet/tx/30e1a1c86ba3681d7ec442e3fc0bf0568202de5261c9550c0caba5921a228c6b). The local worker processes were stopped before these trades.

The Railway service performed the 15:45 UTC rollover. Each closing price matched the next opening price. The table rounds the displayed prices.

| Asset | Settlement | Closing price | Next market |
| --- | --- | ---: | --- |
| XLM | [#10 · YES](https://stellar.expert/explorer/testnet/tx/d8778a9856b890b72a1907fa70369c7604462b595fffabdc94b0979fa41c1ae7) | $0.1088709 | [Opened #12](https://stellar.expert/explorer/testnet/tx/8a35bd9357c326e129f4ab8e1f258da9140f616e9a1852ca3a5281e8b0f08826) |
| BTC | [#11 · YES](https://stellar.expert/explorer/testnet/tx/75aab10f3e160ac3b2e5dad5cc30362012dd35efad339a8ac19a847214cfd020) | $48238.3222591 | [Opened #13](https://stellar.expert/explorer/testnet/tx/ef3c5e6ea4e3c0a3725368f814b9ff6c44a536220318d25069d3e960a70b7982) |

The wallet [claimed 7.5446897 test XLM](https://stellar.expert/explorer/testnet/tx/3d8e60d73d83438e3ddaf313ed032fbd8b6c5dd72815ac45bf0e81d81b194736). The escrow worker [returned the pledge to the original wallet](https://stellar.expert/explorer/testnet/tx/9cbb6f25f308996d635c5627fad678fbcea743cdd7ef79d24ad561862aeb45cf). We checked the destination and amount of both native asset transfers. The service also seeded the next [XLM round](https://stellar.expert/explorer/testnet/tx/7e426f9c18b28a05743223d324d8820fe5790e50c9cb01fd5e5281682b2debe5) and [BTC round](https://stellar.expert/explorer/testnet/tx/3aa5b47ec50c8f628fb8a3fd9a28c1036fd4ecdc0c25a076e044cc331c31ad61) for 16:00 UTC.

[Inspect the public wallet receipt](https://orbitpmm.vercel.app/#market/2/10/receipt/GAJ5DIE2VD5ZIJLIJU5X4SAP3TJMCXVD7F6OFANHAPWZ5NZVA7WWMD2Z).

## Additional checks

- The [browser tests](tests/ui.mjs) covered layouts from 320 to 1,800 pixels, search, filtering, bookmarks, share links, wallet selection and receipt display.
- A [separate creator session](tests/creator-receipts.json) created and seeded a manual market with 50 test XLM. The creator bought Yes for 12, resolved the market and claimed the entire 62 XLM pool as its only trader and liquidity provider. [Other wallet tests](tests/browser-receipts.json) included a virtual WebAuthn authenticator. Hardware passkeys and the Freighter extension were not used in the recorded tests.
- A separate contract instance ran [18 transactions](chain/qa-receipts.json), including [switching sides](https://stellar.expert/explorer/testnet/tx/4d3c555e804033e408effcfd28a0e55c73af7a975801f125c23167c7d2b75356), [selling a position for 53.6813431 XLM](https://stellar.expert/explorer/testnet/tx/3a2e0b04f4ad12651ef81fc4c06d4b6b4dca15a5aee13a3b744071847ea471db), [a vault payout](https://stellar.expert/explorer/testnet/tx/271549d99c9b9a49a8afc179a0e8ed1bc6b7ac3d3ba014d82317192a1f50659f) and [a 212 XLM timeout refund](https://stellar.expert/explorer/testnet/tx/25984f10a4657a79c1058e91a53c399a4245affdd0ccaec974c9853d288272ff).
- The production build, 25 TypeScript tests and nine Rust tests passed. The Rust suite ran both natively and with the deployed WebAssembly module in the local host. The [contract guide](contract/README.md) explains the scope of the tests.
- Use the [project commands](README.md#checks-and-packaging) to repeat the checks. Historical RPC lookups depend on Testnet data retention. The walkthrough and saved event replay work independently of the network.
