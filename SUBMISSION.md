# Orbit PMM · Stellar Hacks Full Orbit

[Live app](https://orbitpmm.vercel.app/) · [Video](https://orbitpmm.vercel.app/demo.mp4) · [Source](https://github.com/rishu4436/orbit-pmm) · [Run locally](README.md#run-locally) · [Test results](VALIDATION.md)

## Protected payouts on Stellar

**Orbit PMM lets prediction traders see what a correct call would pay, trace every change on Stellar and reuse part of a position before settlement.**

In a shared prediction pool, a late rush of buyers can shrink the payout for early participants. Orbit locks in a minimum payout for a correct prediction. Later trades on the same side leave that amount intact. Trades on the other side can increase it. Each payout receipt shows what changed and links to the relevant transaction.

In our Stellar Testnet walkthrough, a [20 XLM No purchase](https://stellar.expert/explorer/testnet/tx/f7564d81421faa603ef1bcfcb0a50860bdebebf72d9a53a8c8afbe0fff585849) quoted 37.5497458 XLM if No won. A [40 XLM Yes trade](https://stellar.expert/explorer/testnet/tx/c7f9f737f005d6906517d70aefccda79f814ecdbda5717207b6e775b0eb5015d) raised that payout to 37.7466480 XLM. A [100 XLM No trade](https://stellar.expert/explorer/testnet/tx/46090d32b11b7ebf47ab20869e9704b21778ea90667484adb4061211abc8e002) left it unchanged.

With **Take Back**, traders can release eligible XLM in exchange for some of their payout rights. The preview shows what remains under either outcome. A trader can [reinvest in another market](https://stellar.expert/explorer/testnet/tx/de3328f0cf01585d9b580e31947316fbccd6fa360d250c1c57cc1524293f023c) in the same Soroban transaction.

The [v2 contract](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY) reads Reflector prices for 15-minute XLM and BTC rounds. A [settled XLM round](https://stellar.expert/explorer/testnet/tx/fd81364b93222ff0fc3cff170a9bc6d62c7b23e859c60136a6ad330e8f929762) triggered eligibility for a [wallet payout](https://stellar.expert/explorer/testnet/tx/df1373d540bda41cebe3de7dc62f1d1098742a6642006eb31ccda6bd33f8d4d2) and a [conditional treasury payment](https://stellar.expert/explorer/testnet/tx/013083243a74a50f58536cd09cb19cff799867542de3a520a632739d0c9e0391). Custom markets rely on a designated resolver. If resolution misses its deadline, participants can request refunds.

**Try it** with **Connect wallet → Temporary wallet**. Select an open v2 market, review the minimum winning payout, submit a prediction and open **Your payout → Payout receipt**. This pilot uses free test XLM and demonstration wallets. A losing prediction can pay zero.

## Public deployment evidence

[Verified hosted round](VALIDATION.md#public-deployment-test) · [Wallet receipt after settlement](https://orbitpmm.vercel.app/#market/2/10/receipt/GAJ5DIE2VD5ZIJLIJU5X4SAP3TJMCXVD7F6OFANHAPWZ5NZVA7WWMD2Z)

At the 15:45 UTC close, the hosted service settled both markets and opened their successors. A browser wallet claimed 7.5446897 test XLM. The pledge was conditional on No, so the service returned the 1 test XLM to the funder when Yes won.

## Implementation and scope

- **Network** — Stellar Testnet, native test XLM.
- **Soroban v2 contract** — `CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY`
- **Oracle** — [Reflector exchanges feed](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63).
- **Proof** — [Open the featured trader’s receipt](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6) and follow the underlying transactions without connecting a wallet.
- **Stack** — Rust and Soroban, React, TypeScript, Stellar SDK and WebAuthn. The app is served by Vercel. Railway runs the round and escrow jobs separately from the frontend.

The earlier v1 pilot is accessible through the Pilot filter. V2 uses an independent contract and liquidity pools. V2 adds early withdrawal, position routing, a funded exit vault, payout replay, passkeys, conditional treasury payments and automatic price rounds. The demo activity uses test wallets. The repository includes contract source, tests, receipts, screenshots and a captioned walkthrough. AI-assisted development included code, testing, documentation and landing artwork.
