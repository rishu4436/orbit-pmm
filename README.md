# Orbit PMM

**[Open the live dApp](https://orbitpmm.vercel.app/) · [Watch the 85-second walkthrough](https://orbitpmm.vercel.app/demo.mp4) · [Trace the featured payout](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6)**

Orbit is a Stellar Testnet prediction market. Choose Yes or No, see the minimum payout for a correct prediction, and track the credits from later trades. A later buyer on your side cannot dilute that minimum. A voluntary release, switch or sale changes what you hold.

[Inspect the v2 contract](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY) · [Read the contract guide](contract/README.md) · [Testnet results](VALIDATION.md) · [Verify the transactions](chain/README.md)

![Orbit markets](docs/markets.webp)

## See the payout change

A 20 XLM No purchase in the walkthrough earned a conditional payout of 37.5497458 XLM. A different wallet bought 40 XLM of Yes, raising the first payout to 37.7466480. A 100 XLM purchase on the same side left that payout unchanged. Each row of the [receipt](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6) links to the corresponding Stellar transaction.

The app runs on Vercel. A private Railway service operates the two automated jobs. Ordinary visitors can explore the app and receipts without signing in. The [submission summary](SUBMISSION.md) links to the contract and test evidence.

## Run locally

With Node 24.5 or newer, run these commands in this folder.

```sh
npm ci
npm run dev
```

Open [localhost on port 3000](http://localhost:3000). The app reads both deployed contracts and uses native test XLM. The initial snapshot contains pilot transactions from demo wallets. It loads before the live ledger reads finish. The footer displays sync status. The numbers on market cards represent indicative pool odds. An executable quote depends on order size.

## Try the app

1. Choose **Connect wallet → Temporary wallet** to get a new tab-scoped account funded through Friendbot. Freighter on Testnet and device passkeys with WebAuthn PRF are also supported.
2. Select a v2 market. Review your prediction, the winning amount and the signed minimum. After confirmation, open **Your payout → Payout receipt**. Each change links to a Stellar transaction. The replay checks totals against the ledger. It leaves out LP ownership and does not publish a breakdown when history is incomplete.
3. Take Back is available for amounts covered by the position after any internal hedge. To try it directly, buy both outcomes in the same market and release a small portion of the matched claims. The preview shows both residual payouts and the remaining timeout refund.
4. **Reinvest** routes some or all of a release into another open v2 market. The difference goes back to your wallet. **Switch sides** invests the released amount in a chosen side of the current market. Both steps succeed or the transaction reverts.
5. **Cash out** sells all prediction holdings to the exit vault at its bid. A sale requires enough vault liquidity. Choose **Fund exit vault** before its first purchase to underwrite sales. Vault proceeds depend on the positions it buys.
6. **Treasury pledge** escrows a payment to a Stellar account for a selected outcome. If the opposite result wins or the market times out, the funds return to the funder when executed.
7. Under **Create market**, enter a binary question and allow time for liquidity deposits before opening. Your wallet resolves the result after trading closes. A missed resolution deadline enables refunds. A share link can preselect either outcome for a friend.
8. The **15 min** tab shows current and upcoming XLM and BTC rounds. Switch the chart between pool odds and the past hour of Reflector prices. Preview a possible credit under **How could my payout grow?** The slider models a single subsequent opposing trade at the displayed quote.
9. **Portfolio** lists claimable positions first. Select the amount and review the payout on the market page. Follow the settlement link to the transaction or open the payout receipt for the trade history.

The original five v1 markets are under **Filter → Pilot**. Their balances and instructions remain separate. New contracts use independent liquidity pools.

[Market screen](docs/market.webp) · [Mobile layout](docs/mobile.webp) · [Payout receipt](docs/receipt.webp)

## Automated rounds

The published pilot runs both jobs independently of the website. To operate your own deployment, use `PORT=3100 npm run worker` to run both jobs, or use separate terminals for `npm run rounds` and `npm run escrow`. Each worker uses its own Friendbot-funded account. The website works independently of these background processes. The workers need to run for automatic submissions. Eligible users can also trigger the contract actions through the interface.

The deployed v2 contract reads Reflector prices, accepts only the exact expected timestamps, and resolves a tie as Yes. It allows a five-minute window for each observation. Missing data leaves the pool refundable at its deadline. [Round scheduling and verification](rounds/README.md)

## Architecture

```mermaid
flowchart LR
  Web[React client] -->|quoted action| Wallet[Freighter, passkey or temporary wallet]
  Wallet -->|signed transaction| RPC[Stellar Testnet RPC]
  Web -->|state and event replay| RPC
  RPC --> V1[Original pilot]
  RPC --> V2[Orbit v2]
  V2 --> Token[Native XLM asset contract]
  V2 --> Prices[Reflector oracle]
  Round[Round worker] --> RPC
  Pledge[Escrow worker] --> RPC
```

## Checks and packaging

- `npm test` runs the frontend math, receipt replay, market lifecycle and scheduling tests.
- `npm run build` type checks the frontend and scripts and generates a static production build in `dist/`. Use `npm run preview` to serve it.
- `npm run test:ui` runs the browser suite against a running instance on port 3000. Set `ORBIT_URL` and `CHROME_PATH` to use a different URL or Chromium binary. Playwright's bundled Chromium works after `npx playwright install chromium`.
- `npm run verify` compares the deployed modules with the recorded digest and checks Testnet transaction receipts, settlement, refunds and oracle observations while RPC records are retained.
- `npm run snapshot` updates the public market and receipt archive. [Rebuild and test the Rust module](contract/README.md) and [reseed an independent pilot](chain/README.md) after a network reset.
- See [the contract API](CONTRACT.md), [browser transactions](tests/browser-receipts.json) and [walkthrough transactions](chain/walkthrough.json).

The frontend and jobs are restricted to Stellar Testnet. The pilot has no real-money mode.

## License

The project source is available under the [MIT License](LICENSE). Third-party packages, fonts and brand marks retain their respective licenses and ownership.
