# Orbit PMM v5

**[Open the live dApp](https://orbitpmm.vercel.app/) · [Watch the v2 walkthrough](https://orbitpmm.vercel.app/demo.mp4) · [Trace the featured payout](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6)**

Orbit is a Stellar Testnet prediction market. Choose Yes or No, see the minimum payout for a correct prediction, and track the credits from later trades. A later buyer on your side cannot dilute that minimum. A voluntary release, switch or sale changes what you hold.

[Inspect the v2 contract](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY) · [Read the contract guide](contract/README.md) · [Testnet results](VALIDATION.md) · [Verify the transactions](chain/README.md)

![Orbit markets](docs/markets.webp)

## V5 social features

[Open the v5 feed](https://orbitpmm.vercel.app/#feed) · [Download Android 5.1.0 (signed APK, 7 MB)](https://orbitpmm.vercel.app/Orbit-PMM-v5.apk) · [SHA-256](https://orbitpmm.vercel.app/Orbit-PMM-v5.apk.sha256) · [Android install and build instructions](mobile/README.md)

V5 adds a trader feed, wallet-signed predictions, public profiles, follows, discussions, shareable prediction cards, topic communities and a weekly forecasting challenge. A trade attachment links to Stellar proof. Opinion posts have their own timestamps. The social app uses the existing contracts.

Run `npm ci` and `npm run dev` to [open the local feed](http://localhost:3000/#feed). Vite starts the social API with a local database. The [social guide](docs/social.md) covers scoring, public data, testing and hosting with PostgreSQL.

## V4 on Stellar Testnet

The [v4 contract](https://stellar.expert/explorer/testnet/contract/CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2) is `CB75BWQ356D3REVECKJCOORRFAM2QBWI34O7SWQ3GJWMXZOWJR5CPPO2`. Stellar Testnet confirmed the [Wasm upload](https://stellar.expert/explorer/testnet/tx/8fc64f4825fe9d6f87d5b99c28ae7ce277075bcc2c3ca503cde62c553f211dea) at ledger 6518102 and [contract creation](https://stellar.expert/explorer/testnet/tx/ec83847422598a593705fc6e41f5331b1b218464ed4187e6d4d2694e6c23342d) at 6518103. [Deployment receipts](chain/v4-receipts.json)

New markets use v4. The app still reads v1–v3 markets on their original contracts. [Try the v4 simulator](https://orbitpmm.vercel.app/#v4) without a wallet to see how fees, order size and available exits vary with market conditions. The simulator uses hypothetical trades. Hosted automation is paused.

V4 adds variable entry fees, inventory-based exit quotes, configurable vault protection, fee sharing for opening LPs, size limits and a trading cutoff. The [stress report and release instructions](docs/v4-economics.md) explain the results and remaining losses. Run `npm run verify:v4` to compare the on-chain module with the published digest and check the deployment transactions while RPC retains them.

After `npm ci`, run `npm run dev` and open the [v4 simulator](http://localhost:3000/#v4). It works without a wallet. Use `npm run stress:v4` for economic scenarios or `npm run check:v4` for the full local release check.

## Verify v3 without a wallet

1. Open the [live app](https://orbitpmm.vercel.app/). Choose **Compare pools** and select each of the three recorded trades. The mint line comes from actual Orbit payouts on Stellar Testnet. The dashed line models a fee-free pari-mutuel pool with the same purchases and an even split of initial liquidity. Either method can pay more depending on the trades.
2. Open **How it works** for a seven-step replay of a v3 market. Each step links to a Testnet transaction. The embedded video covers the earlier v2 interface.
3. Inspect the [settled market](https://orbitpmm.vercel.app/#market/3/8). A trader [filled a 20 XLM order](https://stellar.expert/explorer/testnet/tx/be546362f6efb394fa2b6e0a79854763cd8541830953b580d6b6c2ea6a72b389) and [sold 25% for 4.5 XLM](https://stellar.expert/explorer/testnet/tx/75055f099a8c507da4670c55e4c69ccb931f46b50be87e3430cc000e42c52ce5). Another wallet [challenged the proposed result](https://stellar.expert/explorer/testnet/tx/0eb0b0d29a19896dce29853b8a81a003048a2a712bb4b383b4be6674c0f12caa). The [ruling](https://stellar.expert/explorer/testnet/tx/f1510523ed8df4ae43ec0ea5c3215ff310f6b0ac0f102982b31fc2f3615416aa) distinguished the contract upload from its creation. The trader [claimed 26.9747898 XLM](https://stellar.expert/explorer/testnet/tx/7d2b8523f26be2d02e474688f3e3437643a539128c3af8d01a8294fb7b545121). A separate pledge [released 3 XLM](https://stellar.expert/explorer/testnet/tx/172aa90be8cde702b9472ae9bcc2bea6ed3833ac1b74ee3681e6fef462bfe65e) to its recipient.
4. Compare the [trader’s receipt](https://orbitpmm.vercel.app/#market/3/8/receipt/GDBCYQMYHSJTXM654IXHBGWB363S74WVQNWSUKDIK426ZMSC7AGNX6QK) with the [public profile](https://orbitpmm.vercel.app/#traders/GDBCYQMYHSJTXM654IXHBGWB363S74WVQNWSUKDIK426ZMSC7AGNX6QK). The prediction earned 4.5 + 26.9747898 − 20 = **11.4747898 test XLM** before fees. Pledge transfers, liquidity and vault funding are excluded.
5. Explore the [linked Best Picture markets](https://orbitpmm.vercel.app/#market/3/4), [limit orders](https://orbitpmm.vercel.app/#market/3/1/orders) and [leaderboard](https://orbitpmm.vercel.app/#traders). The app reads recorded events on first load, then refreshes from the network.

The public [Soroban v3](https://stellar.expert/explorer/testnet/contract/CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV) address is `CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV`. [Deployment](chain/v3-receipts.json) · [Market transactions](chain/demo-v3.json) · [Browser order and cancellation](tests/v3-browser-receipts.json) · [Contract methods](CONTRACT.md)

## See the payout change

A 20 XLM No purchase in the walkthrough earned a conditional payout of 37.5497458 XLM. A different wallet bought 40 XLM of Yes, raising the first payout to 37.7466480. A 100 XLM purchase on the same side left that payout unchanged. Each row of the [receipt](https://orbitpmm.vercel.app/#market/2/2/receipt/GABMTH3IQK4XKMJCFXHCIKW7JOCB67LLW5RKZSPK63G72HL63RTOIGN6) links to the corresponding Stellar transaction.

The app runs on Vercel. The separately hosted background jobs are paused. Ordinary visitors can explore the app and receipts without signing in. The [submission summary](SUBMISSION.md) links to the contract and test evidence.

## What runs today

Orbit is a Stellar Testnet pilot with test XLM, demonstration wallets and real contract executions. The application is for prediction traders, market creators and liquidity providers. It has no mainnet or real-money mode.

- **Trading.** Quotes, minimum payouts, Take Back, reinvestment and switching remain available on compatible markets. V3 and v4 support partial and full vault sales subject to liquidity. An escrowed limit order specifies a minimum winning payout for a fixed stake. Anyone can submit a qualifying fill. The owner can cancel early and anyone can return an expired stake to its owner. The optional [order worker](rounds/README.md#v3-limit-orders) can sponsor fills and expired refunds. Hosted automation is paused.
- **Resolution.** Reviewed questions store a source, rules, resolver, separate arbiter and challenge window. Any eligible account can object. An arbiter can rule on a dispute, or anyone can finalize an unchallenged proposal after the window. An invalid result or missed deadline enables refunds. The sample markets use separate role keys controlled by the same demo operator. Future events need manual review.
- **Linked outcomes.** A group uses two to six separately funded binary markets. One decision selects a single Yes winner across the group or voids all legs. Odds from different pools can add up to more or less than 100%.
- **Discovery.** Trending ranks 24-hour filled volume with double weight for the latest hour. Public profiles, rankings and realized returns use reconciled v2, v3 and v4 records. Accuracy excludes hedged and void positions. The browser saves guest follows, bookmarks and alert rules locally. V5 wallet follows are public. Alerts check updated Yes odds and settlement status while the app is running. Optional notifications depend on browser permissions and background refresh. Public comments on v3 and v4 are Stellar contract events.
- **Automation.** The hosted round and treasury workers are paused. Manual trading, order fills, claims, escrow release and the recorded walkthrough remain available. BTC and XLM rounds support 5 minutes, 15 minutes, 1 hour and 1 day. When hosted jobs are off, a participant must submit price observations within each five-minute window. A missed window makes the remaining deposits refundable 30 minutes after close. [Worker commands](rounds/README.md)
- **History.** The browser uses the public archive and Stellar RPC retention. A network reset can remove on-chain data. Missing trade history can prevent a receipt or ranking from reconciling. The launch snapshot includes seeded demonstration trades.

## How to run

Use Node.js 24.5 or newer and npm. No environment variables, private keys or worker process are required to browse or launch the website.

Run these commands from a terminal.

```sh
git clone https://github.com/rishu4436/orbit-pmm.git
cd orbit-pmm
npm ci
npm run dev
```

Open [localhost on port 3000](http://localhost:3000). The app reads all four deployed contract versions and uses native test XLM. The initial snapshot contains pilot transactions from demo wallets. It loads before the live ledger reads finish. The footer displays sync status. The numbers on market cards represent indicative pool odds. An executable quote depends on order size.

## Try the app

1. Choose **Connect wallet → Temporary wallet** to get a new tab-scoped account funded through Friendbot. Freighter on Testnet and device passkeys with WebAuthn PRF are also supported.
2. Select an open v3 or v4 market. Review your prediction, the winning amount and the signed minimum. After confirmation, open **Your payout → Payout receipt**. Each change links to a Stellar transaction. The replay checks totals against the ledger. It leaves out LP ownership and does not publish a breakdown when history is incomplete.
3. Take Back is available for amounts covered by the position after any internal hedge. To try it directly, buy both outcomes in the same market and release a small portion of the matched claims. The preview shows both residual payouts and the remaining timeout refund.
4. **Reinvest** routes some or all of a release into another open market on the same deployment. The difference goes back to your wallet. **Switch sides** invests the released amount in a chosen side of the current market. Both steps succeed or the transaction reverts.
5. **Cash out** sells a selected fraction on v3 or v4, or all holdings on v2 to the exit vault at its bid. A sale requires enough vault liquidity. Choose **Fund exit vault** before its first purchase to underwrite sales. Vault proceeds depend on the positions it buys.
6. **Treasury pledge** escrows a payment to a Stellar account for a selected outcome. If the opposite result wins or the market times out, the funds return to the funder when executed.
7. Under **Create market**, choose Yes / No, Multi-outcome or Price round. For a reviewed market, add the evidence source, decision rules, arbiter account and challenge window. Allow time to seed each leg before trading opens. A share link can preselect either outcome for a friend.
8. The **Rounds** tab filters current and historical XLM and BTC markets by duration. Switch the chart between pool odds and the past hour of Reflector prices. Preview a possible credit under **How could my payout grow?** The slider models a single subsequent opposing trade at the displayed quote.
9. **Portfolio** lists claimable positions first. Select the amount and review the payout on the market page. Follow the settlement link to the transaction or open the payout receipt for the trade history.

The original five v1 markets are under **Filter → Pilot**. Their balances and instructions remain separate. New contracts use independent liquidity pools.

[Market screen](docs/market.webp) · [Mobile layout](docs/mobile.webp) · [Payout receipt](docs/receipt.webp) · [Reviewed result](docs/review.webp)

## Limit orders and economic tests

Run `ORBIT_WORKER_VERSION=4 npm run orders:check` for a read-only scan of v4 orders. The standalone order command defaults to v3. `npm run orders` starts the standalone Testnet worker for fills and expired refunds. It needs no trader keys. Execution depends on a running worker or a participant submitting a transaction.

Run `npm run stress` for six repeatable scenarios using the Rust pricing functions. [Read the results and assumptions](docs/economics.md), including the difference between fully backed claims and provider losses.

## Automated rounds

The website runs independently of the optional background jobs. To operate your own deployment, use `ORBIT_WORKER_VERSION=4 ORBIT_ROUND_SECONDS=900 PORT=3100 npm run worker` for v4 rounds, escrow and limit orders, or follow the [separate process instructions](rounds/README.md). The default worker targets the v2 pilot. Each worker uses its own Friendbot-funded account. Workers must stay running to submit transactions automatically. Eligible users can also trigger the contract actions through the interface.

The deployed v2, v3 and v4 price markets read Reflector prices, accept only the exact expected timestamps and resolve a tie as Yes. Each allows a five-minute window for each observation. Missing data leaves the pool refundable at its deadline. [Round scheduling and verification](rounds/README.md)

## Architecture

```mermaid
flowchart LR
  Web[React client] -->|quoted action| Wallet[Freighter, passkey or temporary wallet]
  Wallet -->|signed transaction| RPC[Stellar Testnet RPC]
  Web -->|state and event replay| RPC
  RPC --> V1[Original pilot]
  RPC --> V3[Orbit v3 reviewed markets and orders]
  RPC --> V4[Orbit v4 adaptive pricing and risk controls]
  V4 --> Token
  V4 --> Prices
  V3 --> Token
  V3 --> Prices
  RPC --> V2[Orbit v2]
  V2 --> Token[Native XLM asset contract]
  V2 --> Prices[Reflector oracle]
  Round[Round worker] --> RPC
  Pledge[Escrow worker] --> RPC
  Orders[Order worker] --> RPC
```

## Checks and packaging

- `npm test` runs the frontend math, receipt replay, market lifecycle and scheduling tests.
- `npm run build` type checks the frontend and scripts and generates a static production build in `dist/`. Use `npm run preview` to serve it with the local social API. Hosted social features need the server function and a server-only `DATABASE_URL`.
- `npm run test:social` runs the two-wallet browser scenario after a build.
- `npm run test:ui` runs the browser suite against a running instance on port 3000. Set `ORBIT_URL` and `CHROME_PATH` to use a different URL or Chromium binary. Playwright's bundled Chromium works after `npx playwright install chromium`.
- `npm run verify` compares the deployed modules with the recorded digest and checks Testnet transaction receipts, settlement, refunds and oracle observations while RPC records are retained. Use `npm run verify:v3` for the v3 module, markets and test wallet transactions only. Both checks are read-only.
- `npm run snapshot` updates the public market and receipt archive. [Rebuild and test the Rust module](contract/README.md) and [reseed an independent pilot](chain/README.md) after a network reset.
- See [the contract API](CONTRACT.md), [browser transactions](tests/browser-receipts.json) and [walkthrough transactions](chain/walkthrough.json).

The frontend and jobs are restricted to Stellar Testnet. The pilot has no real-money mode.

## License

The project source is available under the [MIT License](LICENSE). Third-party packages, fonts and brand marks retain their respective licenses and ownership.
