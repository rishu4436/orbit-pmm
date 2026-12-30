# Orbit PMM

**A social prediction market on Stellar where later buyers on your side can’t dilute your winning payout.**

[Open Orbit](https://orbitpmm.vercel.app/) · [Watch the demo · 3 min 42 sec](https://orbitpmm.vercel.app/demo.mp4) · [Check a payout](https://orbitpmm.vercel.app/#market/4/1/receipt/GDL4OE3ZN52T7III3QTM37A2CFLUXYNLQYLLR3RN2Z7PXJJZ7IJAZ2PK) · [Download Android](https://orbitpmm.vercel.app/Orbit-PMM-v5.apk) · [How to run](#how-to-run)

Orbit lets forecasters take a Yes or No position, see the minimum they’ll receive if they win and share the reasoning behind a trade. Anyone can check that trade against Stellar Testnet, follow changes to the payout and see how a disputed result was decided.

[![Orbit PMM on Stellar Testnet. Watch the narrated product demo.](public/demo-cover.jpg)](https://orbitpmm.vercel.app/demo.mp4)

## What happens when more traders agree with you?

In a pool that divides the final pot among winners, a late rush to the winning side can reduce an early trader’s payout. Orbit’s Soroban contract prices each new purchase separately. It preserves the winning claims already issued and can credit them when someone trades against them.

[Open this Bitcoin receipt](https://orbitpmm.vercel.app/#market/4/1/receipt/GDL4OE3ZN52T7III3QTM37A2CFLUXYNLQYLLR3RN2Z7PXJJZ7IJAZ2PK) without a wallet. The first trader put **20 test XLM on Yes** and signed a minimum winning payout of **35.4696665 XLM**. Here’s what the contract recorded across three trades.

| Stellar Testnet transaction | First trader’s payout if Yes wins | Change |
| --- | ---: | --- |
| [Buy 20 XLM of Yes](https://stellar.expert/explorer/testnet/tx/00b805696c582d13c5d38cf4e23ea1c13462ff728c85e74cc60db0e0d9985cbe) | 35.6479061 XLM | Filled above the signed minimum |
| [Another trader buys 30 XLM of No](https://stellar.expert/explorer/testnet/tx/a4a283b93760845c3e459d7a5de796d3316f789cc9fcf409a9cae7a0576df01c) | 36.0889061 XLM | +0.441 XLM from the opposing fee |
| [A third trader buys 15 XLM of Yes](https://stellar.expert/explorer/testnet/tx/6578e112dbdb4baa9c884f28983a1b3e166cae100d30188de6e621d0db6f2902) | 36.0889061 XLM | Unchanged |

The figures include the stake. A losing prediction can pay zero. Selling or changing your own position can reduce the claim. The receipt lists payout changes, while [market activity](https://orbitpmm.vercel.app/#market/4/1) also shows the third purchase.

## Explore Orbit without a wallet

| Open | What to check |
| --- | --- |
| [A signed Bitcoin forecast](https://orbitpmm.vercel.app/#feed/post/a3fa4515dac84075ab762441b8f423ec) | Compare the forecast with the reply. Expand the proof to see the author’s trade, entry cost and publication time. |
| [A software release market](https://orbitpmm.vercel.app/#market/4/2) | Read which Node.js releases count, the time window, evidence source and challenge rules before choosing a side. |
| [A disputed result](https://orbitpmm.vercel.app/#market/4/3) | Compare the proposal, objection and ruling. The question turns on the difference between uploading code and creating a contract. |
| [The trade simulator](https://orbitpmm.vercel.app/#v4) | Raise the vault floor from 75% to 90%. At the default stake, the share available for immediate sale falls from 100% to 48.66%. |

### From order to payout

A trader [placed a 20 XLM limit order](https://stellar.expert/explorer/testnet/tx/549ad96e3d544335b3d1f1d32dcace96c41d1e1756735221622a526a7c4d9395) with a minimum winning payout of 30 XLM. [A second wallet submitted the fill](https://stellar.expert/explorer/testnet/tx/9ecf747a30da73891f722ec44de1848c199898ab9dc93d93ec342e1420fec3d4). The trader [sold a quarter of the position](https://stellar.expert/explorer/testnet/tx/c131b9305716a099c41af242bf70a6f03dd85252339d0844d31e06dfad953e25) for 4.243 XLM and left the rest open.

The resolver [proposed Yes](https://stellar.expert/explorer/testnet/tx/275e58d3115cc4165368506ec5c484a3eb61b4d83eac2d9accc746f8fed52c86). A [challenge](https://stellar.expert/explorer/testnet/tx/fdb90869652c5c4505389bc5279d60c67ca715dcc7ead4d6c1d08e06f3381ace) asked which ledger counted. Stellar recorded the [code upload](https://stellar.expert/explorer/testnet/tx/8fc64f4825fe9d6f87d5b99c28ae7ce277075bcc2c3ca503cde62c553f211dea) at 6,518,102 and [contract creation](https://stellar.expert/explorer/testnet/tx/ec83847422598a593705fc6e41f5331b1b218464ed4187e6d4d2694e6c23342d) at 6,518,103. The arbiter [confirmed Yes](https://stellar.expert/explorer/testnet/tx/37696dd991359532c2af070b7ced7a6b7866b4f5bfaef6c35debddf36dc2d17f). The trader [claimed 26.7359295 XLM](https://stellar.expert/explorer/testnet/tx/f29cd197e7a68bca2a785f504354b8f5954d2f5044237099c8c6d819a88c5db3) on the remaining position.

[View the settlement receipt](https://orbitpmm.vercel.app/#market/4/3/receipt/GDL4OE3ZN52T7III3QTM37A2CFLUXYNLQYLLR3RN2Z7PXJJZ7IJAZ2PK) · [Inspect all 25 transactions](chain/demo-v4.json) · [Read the verification results](VALIDATION.md)

This was a known-answer exercise on Stellar Testnet. One operator controls the labeled demo wallets, including separate resolver and arbiter accounts. The exercise demonstrates the dispute process. Independent arbitration remains untested.

## How Orbit works

**Trading and exits.** Every order has a stake and a minimum acceptable payout if the prediction wins. Take Back releases eligible funds by reducing the position’s potential payout. Reinvest moves those funds into a second market on the same contract in one transaction. A trader can also sell part of a position to a funded exit vault at its current bid.

**Liquidity and risk.** The contract adjusts fees and trade limits as the market changes and the deadline approaches. A share of fees goes to opening liquidity providers. The first vault funder chooses a capital floor that constrains exit bids. A sale can fail when the vault cannot cover it. The [economic report](docs/v4-economics.md) measures this trade-off across six scenarios and provides the commands to reproduce the tests.

**Resolution.** Reviewed markets publish their source, rules, resolver, arbiter and challenge period. An unchallenged proposal can be finalized after that period. A disputed result requires a ruling. An invalid result or missed resolution deadline enables refunds. [Price rounds](rounds/README.md) use a separate oracle-based process.

**Social forecasting.** Traders can follow wallets, join communities and compare forecasting records. The v5 app stores wallet-signed social posts in PostgreSQL. A verified attachment links the author to a specific Stellar purchase. The opinion has its own timestamp, and the author may have changed the position since then. Opening a trade from a post produces a new quote for the reader to review and sign. [Social architecture and scoring](docs/social.md)

## How to run

Use **Node.js 24.5 or newer** and npm. The default local setup needs no environment variables, keys or background workers.

```sh
git clone https://github.com/rishu4436/orbit-pmm.git
cd orbit-pmm
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/) and select **How it works** for the captioned walkthrough and seven linked transactions. Try the [local simulator](http://localhost:3000/#v4) without a wallet.

To trade, choose **Connect wallet → Temporary wallet**. Stellar Friendbot funds a tab-scoped Testnet account. Pick an open market, enter a stake, check the minimum payout and confirm. Open **Your payout → Payout receipt** to inspect the result. Freighter on Testnet and compatible device passkeys are also supported.

The web app loads the [public archive](chain/snapshot.json) and then reads Stellar RPC. Vite runs the social API with a local PGlite database. Leave `DATABASE_URL` unset for local use. Hosted deployments use a server-only `DATABASE_URL` and the [PostgreSQL schema](server/schema.sql). The [hosting guide](docs/social.md) covers Neon and permissions.

### Verify the implementation

New markets use the [v4 Soroban contract](https://stellar.expert/explorer/testnet/contract/CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2) on **Stellar Testnet**. The v5 interface also reads earlier markets on their original contracts.

```text
CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2
```

| Command | What it checks |
| --- | --- |
| `npm run verify:demo` | Reads the three v4 markets and checks transactions still available through Stellar RPC. No signing or funding. |
| `npm test` | Pricing, receipt replay, market lifecycle, social actions and worker logic. |
| `npm run build` | Type checks the project and builds the web client and API. |
| `npm run test:ui` | Checks the running site on port 3000 with Chromium. Set `ORBIT_URL` or `CHROME_PATH` to override the defaults. |
| `npm run check:v4` | Runs Rust contract and economic tests, builds the Wasm, exercises it in a local Soroban host and checks the app. See [Rust setup](docs/v4-economics.md). |

[Contract source](contract-v4/src) · [Pricing](contract-v4/src/pricing.rs) · [Receipt replay](src/replay.ts) · [Continuous integration](.github/workflows/economics.yml) · [Android setup](mobile/README.md) · [APK checksum](https://orbitpmm.vercel.app/Orbit-PMM-v5.apk.sha256)

## Pilot status

Orbit uses native test XLM only. Hosted automation is paused. Anyone can submit a qualifying limit fill, but a pending order needs someone to trigger it. Reviewed markets need manual resolution. A Testnet reset or expired RPC history may limit verification. The contracts have not undergone an independent security audit.

The [walkthrough](https://orbitpmm.vercel.app/demo.mp4) combines recorded v2 trades with the v5 interface, v4 Testnet receipts and a labeled local simulation. [English captions](public/demo.vtt)

[MIT License](LICENSE)
