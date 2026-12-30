# Orbit PMM · Stellar Hacks Full Orbit

[Live app](https://orbitpmm.vercel.app/) · [V2 walkthrough](https://orbitpmm.vercel.app/demo.mp4) · [Source](https://github.com/rishu4436/orbit-pmm) · [Run locally](README.md#how-to-run) · [Test results](VALIDATION.md)

## Protected payouts on Stellar

**Orbit PMM lets prediction traders see what a correct call would pay, trace every change on Stellar and reuse part of a position before settlement.**

In a shared prediction pool, a late rush of buyers can shrink the payout for early participants. Orbit locks in a minimum payout for a correct prediction. Later trades on the same side leave that amount intact. Trades on the other side can increase it. Each payout receipt shows what changed and links to the relevant transaction.

In our Stellar Testnet walkthrough, a [20 XLM No purchase](https://stellar.expert/explorer/testnet/tx/f7564d81421faa603ef1bcfcb0a50860bdebebf72d9a53a8c8afbe0fff585849) quoted 37.5497458 XLM if No won. A [40 XLM Yes trade](https://stellar.expert/explorer/testnet/tx/c7f9f737f005d6906517d70aefccda79f814ecdbda5717207b6e775b0eb5015d) raised that payout to 37.7466480 XLM. A [100 XLM No trade](https://stellar.expert/explorer/testnet/tx/46090d32b11b7ebf47ab20869e9704b21778ea90667484adb4061211abc8e002) left it unchanged.

With **Take Back**, traders can release eligible XLM in exchange for some of their payout rights. The preview shows what remains under either outcome. A trader can [reinvest in another market](https://stellar.expert/explorer/testnet/tx/de3328f0cf01585d9b580e31947316fbccd6fa360d250c1c57cc1524293f023c) in the same Soroban transaction.

The [v2 contract](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY) reads Reflector prices for 15-minute XLM and BTC rounds. A [settled XLM round](https://stellar.expert/explorer/testnet/tx/fd81364b93222ff0fc3cff170a9bc6d62c7b23e859c60136a6ad330e8f929762) triggered eligibility for a [wallet payout](https://stellar.expert/explorer/testnet/tx/df1373d540bda41cebe3de7dc62f1d1098742a6642006eb31ccda6bd33f8d4d2) and a [conditional treasury payment](https://stellar.expert/explorer/testnet/tx/013083243a74a50f58536cd09cb19cff799867542de3a520a632739d0c9e0391). Legacy custom markets rely on a designated resolver. If resolution misses its deadline, participants can request refunds.

**Try it** with **Connect wallet → Temporary wallet**. Select an open v3 market, review the minimum winning payout, submit a prediction and open **Your payout → Payout receipt**. This pilot uses free test XLM and demonstration wallets. A losing prediction can pay zero.

## Verify v4 without a wallet

The [v4 contract](https://stellar.expert/explorer/testnet/contract/CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2) is `CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2`. Stellar Testnet confirmed the [Wasm upload](https://stellar.expert/explorer/testnet/tx/8fc64f4825fe9d6f87d5b99c28ae7ce277075bcc2c3ca503cde62c553f211dea) at ledger 6518102 and [contract creation](https://stellar.expert/explorer/testnet/tx/ec83847422598a593705fc6e41f5331b1b218464ed4187e6d4d2694e6c23342d) at 6518103. [Deployment receipts](chain/v4-receipts.json)

New markets use v4. The app still reads v1–v3 markets on their original contracts. [Try the v4 simulator](https://orbitpmm.vercel.app/#v4) without a wallet to see how fees, order size and available exits vary with market conditions. The simulator uses hypothetical trades. Hosted automation is paused. See the [economic stress tests](docs/v4-economics.md) for the trade-offs between protection and execution.

## Verify v3 without a wallet

1. Open the [live app](https://orbitpmm.vercel.app/). Choose **Compare pools** and select each of the three recorded trades. The mint line comes from actual Orbit payouts on Stellar Testnet. The dashed line models a fee-free pari-mutuel pool with the same purchases and an even split of initial liquidity. Either method can pay more depending on the trades.
2. Open **How it works** for a seven-step replay of a v3 market. Each step links to a Testnet transaction. The embedded video covers the earlier v2 interface.
3. Inspect the [settled market](https://orbitpmm.vercel.app/#market/3/8). A trader [filled a 20 XLM order](https://stellar.expert/explorer/testnet/tx/be546362f6efb394fa2b6e0a79854763cd8541830953b580d6b6c2ea6a72b389) and [sold 25% for 4.5 XLM](https://stellar.expert/explorer/testnet/tx/75055f099a8c507da4670c55e4c69ccb931f46b50be87e3430cc000e42c52ce5). Another wallet [challenged the proposed result](https://stellar.expert/explorer/testnet/tx/0eb0b0d29a19896dce29853b8a81a003048a2a712bb4b383b4be6674c0f12caa). The [ruling](https://stellar.expert/explorer/testnet/tx/f1510523ed8df4ae43ec0ea5c3215ff310f6b0ac0f102982b31fc2f3615416aa) distinguished the contract upload from its creation. The trader [claimed 26.9747898 XLM](https://stellar.expert/explorer/testnet/tx/7d2b8523f26be2d02e474688f3e3437643a539128c3af8d01a8294fb7b545121). A separate pledge [released 3 XLM](https://stellar.expert/explorer/testnet/tx/172aa90be8cde702b9472ae9bcc2bea6ed3833ac1b74ee3681e6fef462bfe65e) to its recipient.
4. Compare the [trader’s receipt](https://orbitpmm.vercel.app/#market/3/8/receipt/GDBCYQMYHSJTXM654IXHBGWB363S74WVQNWSUKDIK426ZMSC7AGNX6QK) with the [public profile](https://orbitpmm.vercel.app/#traders/GDBCYQMYHSJTXM654IXHBGWB363S74WVQNWSUKDIK426ZMSC7AGNX6QK). The prediction earned 4.5 + 26.9747898 − 20 = **11.4747898 test XLM** before fees. Pledge transfers, liquidity and vault funding are excluded.
5. Explore the [linked Best Picture markets](https://orbitpmm.vercel.app/#market/3/4), [limit orders](https://orbitpmm.vercel.app/#market/3/1/orders) and [leaderboard](https://orbitpmm.vercel.app/#traders). The app reads recorded events on first load, then refreshes from the network.

The public [Soroban v3](https://stellar.expert/explorer/testnet/contract/CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV) address is `CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV`. [Deployment](chain/v3-receipts.json) · [Market transactions](chain/demo-v3.json) · [Browser order and cancellation](tests/v3-browser-receipts.json) · [Contract methods](CONTRACT.md)

## V2 deployment evidence

[Verified hosted round](VALIDATION.md#public-deployment-test) · [Wallet receipt after settlement](https://orbitpmm.vercel.app/#market/2/10/receipt/GAJ5DIE2VD5ZIJLIJU5X4SAP3TJMCXVD7F6OFANHAPWZ5NZVA7WWMD2Z)

At the 15:45 UTC close, the hosted service settled both markets and opened their successors. A browser wallet claimed 7.5446897 test XLM. The pledge was conditional on No, so the service returned the 1 test XLM to the funder when Yes won.

## Implementation and scope

- **Network** — Stellar Testnet, native test XLM.
- **Soroban v2 contract** — `CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY`
- **Oracle** — [Reflector exchanges feed](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63).
- **Proof** — [Open the featured trader’s receipt](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6) and follow the underlying transactions without connecting a wallet.
- **Stack** — Rust and Soroban, React, TypeScript, Stellar SDK and WebAuthn. The app is served by Vercel. The hosted round and escrow jobs are paused. Trading, claims, participant-triggered settlement and the walkthrough work independently.

V3 adds reviewed questions, disputes, void refunds, linked outcomes, escrowed limit orders, partial vault sales, public discussion, alerts and trader history. The pilot uses separate resolver and arbiter accounts controlled by one demo operator. Limit fills require a transaction and browser alerts depend on an open app.

The earlier v1 pilot is accessible through the Pilot filter. V2 uses an independent contract and liquidity pools. V2 adds early withdrawal, position routing, a funded exit vault, payout replay, passkeys, conditional treasury payments and automatic price rounds. The demo activity uses test wallets. The repository includes contract source, tests, receipts, screenshots and a captioned walkthrough. AI-assisted development included code, testing, documentation and landing artwork.
