# Orbit v5 social features

V5 is an application update. Trades, payouts, claims, dispute handling and limit orders still use the existing Stellar Testnet contracts. Social actions are signed messages. They never authorize a trade or require a keeper.

## Try it locally

Use Node.js 24.5 or newer. Run `npm ci` and `npm run dev` and visit [Feed](http://localhost:3000/#feed). The archive supplies real Testnet trades, including trades by demonstration wallets. The app adds newer trades when Stellar RPC is available. There are no prewritten social posts or simulated community members.

1. Browse **Latest** and expand a trade’s proof. The receipt and transaction links lead to the market accounting and Stellar Explorer. The stake divided by the initial winning payout gives the displayed entry cost. Displayed percentages on the trade buttons are current indicative odds.
2. Connect a wallet, open **Profile** and choose a username, avatar, bio and optional HTTPS link. The leaderboard search accepts handles and addresses. Previous handles stay reserved to the same wallet.
3. Open **Feed**, select an open market and publish a Yes or No prediction with your reasoning. You can attach a matching fill if one is available. A verified fill identifies a specific purchase by that wallet in that market on that side. The text has its own publication time. The position may have been sold, switched or hedged since the purchase.
4. Open a second browser profile with another wallet. Follow the author, join a topic, reply, like or repost. **Following** includes trades and reposts. **Joined** includes markets in the categories you selected. The bell shows social updates and market alerts. The app refreshes the social feed on focus and every 15 seconds while visible.
5. Select **Predict Yes** or **Predict No** to open your own ticket. Choose your stake, review a fresh quote and sign separately. Orbit never copies trades automatically. Share links open the prediction directly. Save a PNG or use the native share sheet where available. X and Telegram open a draft with the link. Attaching a saved image on those sites is manual.

## Scoring

Trading accuracy, realized P&L and volume use reconciled v2–v4 trading histories. Only one-sided holdings at settlement count toward accuracy. Category records and streaks use the same settled predictions. Consistency measures the share of scored UTC weeks with more wins than losses. Specialist badges require five or more scored calls in the category and at least 70% accuracy.

The weekly challenge is a separate, free forecasting game with no prizes. Enter before posting. The first signed forecast after joining on each eligible market counts. The market must still accept predictions and close by the end of that UTC week. Weeks start Monday at midnight. Correct calls earn one point, incorrect calls lose one point and voids score zero. Pending results can update previous standings. Likes, stake size and reposts do not change the score.

## Storage and hosting

- Vite development and preview serve `/api/social` with embedded PostgreSQL through PGlite in `.local/orbit-social` by default. Use a single process per data directory. Set `ORBIT_SOCIAL_STORE=memory://` for disposable local data. An exported `DATABASE_URL` takes precedence and connects to a shared database, so leave it unset for local testing.
- A hosted installation needs the full project including [api/social.mjs](../api/social.mjs) and a server-only `DATABASE_URL` for a TLS-enabled PostgreSQL instance. A pooled Neon connection is suitable. Never expose this variable with a VITE prefix. Run [schema.sql](../server/schema.sql) once as the database owner. The hosted app needs SELECT and INSERT on orbit_social_v5 and USAGE on its sequence. The local embedded store initializes itself. The web build uses `npm run build` and outputs `dist/`. Serving only that directory omits the social API. No Railway service is required.
- The API checks the request origin, signature, wallet, timestamp and unique action ID before accepting a write. The server assigns its timestamp. It checks matching fills against the project archive or a successful transaction and contract events from Stellar RPC. Requests have size and per-wallet frequency limits. Social data is public and append-only, including earlier profile versions and unfollows. Signatures are checked on receipt. The database operator controls the social record. Social posts are separate from on-chain market comments.
- Guest follows stay in browser storage. Signed follows are public. Inbox read status, bookmarks and alert rules stay on the device. Social notifications are in-app only. No background push worker runs.
- This is a Testnet pilot. The client reads the action history in pages of 300 and then requests changes by cursor. At larger scale it will need server-side filtering, moderation and stronger spam controls. Proof display depends on available market and event history. A reset or an expired RPC record without an archive copy can remove a fill from view. The platform does not verify a person's identity or independently audit their claims.

## Local checks

Run `npm test` for the signature, database, proof, scoring and reputation checks alongside the existing test suite. Run `npm run build` then `npm run test:social` for the two-wallet Playwright scenario. It uses a private in-memory database, an archived market clock, ephemeral test wallets and blocked external browser traffic. It downloads a PNG locally and checks the preselected trade ticket without submitting a transaction. Run `npm run test:ui` against the running app to test the rest of the interface. Set `CHROME_PATH` if necessary.
