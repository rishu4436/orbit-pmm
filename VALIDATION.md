# Orbit PMM v2 · Testnet results

[Watch the 85-second demo](public/demo.mp4) · [View the receipt](docs/receipt.webp) · [Inspect the contract](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY)

On December 29, 2026, we tested Orbit on Stellar Testnet using demo wallets and free test XLM. We verified 135 distinct transaction receipts. Payouts are conditional on the indicated result.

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

## Additional checks

- The [browser tests](tests/ui.mjs) covered layouts from 320 to 1,800 pixels, search, filtering, bookmarks, share links, wallet selection and receipt display.
- A [separate creator session](tests/creator-receipts.json) created and seeded a manual market with 50 test XLM. The creator bought Yes for 12, resolved the market and claimed the entire 62 XLM pool as its only trader and liquidity provider. [Other wallet tests](tests/browser-receipts.json) included a virtual WebAuthn authenticator. Hardware passkeys and the Freighter extension were not used in the recorded tests.
- A separate contract instance ran [18 transactions](chain/qa-receipts.json), including [switching sides](https://stellar.expert/explorer/testnet/tx/4d3c555e804033e408effcfd28a0e55c73af7a975801f125c23167c7d2b75356), [selling a position for 53.6813431 XLM](https://stellar.expert/explorer/testnet/tx/3a2e0b04f4ad12651ef81fc4c06d4b6b4dca15a5aee13a3b744071847ea471db), [a vault payout](https://stellar.expert/explorer/testnet/tx/271549d99c9b9a49a8afc179a0e8ed1bc6b7ac3d3ba014d82317192a1f50659f) and [a 212 XLM timeout refund](https://stellar.expert/explorer/testnet/tx/25984f10a4657a79c1058e91a53c399a4245affdd0ccaec974c9853d288272ff).
- The production build, 19 TypeScript tests and nine Rust tests passed. The Rust suite ran both natively and with the deployed WebAssembly module in the local host. The [contract guide](contract/README.md) explains the scope of the tests.
- Use the [project commands](README.md#checks-and-packaging) to repeat the checks. Historical RPC lookups depend on Testnet data retention. The walkthrough and saved event replay work independently of the network.
