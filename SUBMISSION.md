# Orbit PMM

## DoraHacks Build description

**Orbit is a prediction market on Stellar where early traders can lock in a minimum payout if they win, trace every change to a transaction and put eligible funds back to work before settlement.**

[Open Orbit](https://orbitpmm.vercel.app/) · [Watch the narrated walkthrough](https://orbitpmm.vercel.app/demo.mp4) · [View the source](https://github.com/rishu4436/orbit-pmm) · [Download for Android](https://orbitpmm.vercel.app/Orbit-PMM-v5.apk)

### What happens when more traders agree with you?

In a shared pool, late buyers on the winning side can shrink an early trader’s share. Orbit’s Soroban contract preserves the existing winning claim when more people buy that side. When someone buys the other side, part of the trading fee can increase the claim. A losing prediction can still pay zero.

[Open the Bitcoin receipt](https://orbitpmm.vercel.app/#market/4/1/receipt/GDL4OE3ZN52T7III3QTM37A2CFLUXYNLQYLLR3RN2Z7PXJJZ7IJAZ2PK) without a wallet. A trader put 20 test XLM on Yes for a conditional payout of 35.6479061 XLM. A 30 XLM No purchase raised it to 36.0889061 XLM. A later 15 XLM Yes purchase left that amount unchanged. The receipt links each change to Stellar Testnet, and [market activity](https://orbitpmm.vercel.app/#market/4/1) shows all three trades.

### What if you need the funds sooner?

**Take Back** lets traders give up part of a potential payout to free up funds and reinvest in another market in one transaction. They can also sell part of a position to a vault when liquidity allows. Liquidity providers earn a share of trading fees. The first vault funder chooses a capital floor that limits how much the vault can spend on exits.

In a [settled v4 market](https://orbitpmm.vercel.app/#market/4/3), another wallet [filled the trader’s 20 XLM limit order](https://stellar.expert/explorer/testnet/tx/9ecf747a30da73891f722ec44de1848c199898ab9dc93d93ec342e1420fec3d4). The trader [sold 25% for 4.243 XLM](https://stellar.expert/explorer/testnet/tx/c131b9305716a099c41af242bf70a6f03dd85252339d0844d31e06dfad953e25). After a challenge, the arbiter [confirmed the contract creation ledger](https://stellar.expert/explorer/testnet/tx/37696dd991359532c2af070b7ced7a6b7866b4f5bfaef6c35debddf36dc2d17f) and the trader [claimed 26.7359295 XLM](https://stellar.expert/explorer/testnet/tx/f29cd197e7a68bca2a785f504354b8f5954d2f5044237099c8c6d819a88c5db3) on the remaining position.

### How can you check a prediction?

In the v5 app, traders can sign a post with their wallet and attach a matching trade. In the [Bitcoin discussion](https://orbitpmm.vercel.app/#feed/post/a3fa4515dac84075ab762441b8f423ec), compare the forecast with the reply, inspect the author’s trade and open a fresh quote. Following a trader never authorizes a purchase.

The [v4 Soroban contract](https://stellar.expert/explorer/testnet/contract/CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2) holds native test XLM and enforces order conditions, exits and settlement. The repository includes [transaction records](https://github.com/rishu4436/orbit-pmm/blob/main/chain/demo-v4.json), [economic tests](https://github.com/rishu4436/orbit-pmm/blob/main/docs/v4-economics.md) and [run instructions](https://github.com/rishu4436/orbit-pmm#how-to-run).

This Testnet pilot uses labeled demo accounts. One operator controls the demonstration wallets, including the resolver and arbiter. The settlement exercise uses a known historical result. Hosted workers are paused, so participants submit eligible fills and settlement actions manually.

---

## Submission checklist — keep separate from the Build description

- [ ] Confirm team details, eligibility, prior work and any required disclosures against the [Full Orbit rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules).
- [ ] Enter the public GitHub repository and live app links. Check the Bitcoin receipt, discussion and settled market while signed out.
- [ ] Use Stellar Testnet contract `CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2`. Run `npm run verify:demo` after `npm ci` to check the recorded transactions while they remain available from Testnet RPC.
- [ ] For the optional video field, use a public YouTube or Vimeo URL. The website MP4 is a direct playback link. Leave the video field blank until a qualifying hosted link is available.
- [ ] Review the final Build on [DoraHacks](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) and save the submission confirmation.
