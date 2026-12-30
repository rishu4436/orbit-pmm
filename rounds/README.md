# Orbit Testnet rounds

Run from the project root after `npm ci` with Node 24.5+. The default worker uses the v2 Testnet deployment in `chain/deployment.json` and 15-minute rounds.

```sh
npm run rounds:check
npm run rounds
```

The first command checks XLM and BTC prices, historical lookups, timestamps, precision, cadence and network without sending transactions. The second runs a separate worker. Keep it running independently of the website. Stop it with Ctrl+C. Each worker generates its own temporary Testnet account in memory and funds it through Friendbot.

## V4 workers

Use `ORBIT_WORKER_VERSION=4` for the [v4 contract](../chain/v4.json). V4 uses the same intervals and worker commands documented below. The public jobs are paused.

## V3 intervals

Set `ORBIT_WORKER_VERSION=3` to target `chain/v3.json`. Set `ORBIT_ROUND_SECONDS` to `300`, `900` (default), `3600` or `86400` for five-minute, quarter-hour, hourly or daily rounds. The worker rejects unsupported combinations at startup. V2 accepts only `900`.

For example, to check the feed and run five-minute XLM and BTC markets on v3:

```sh
ORBIT_WORKER_VERSION=3 ORBIT_ROUND_SECONDS=300 npm run rounds:check
ORBIT_WORKER_VERSION=3 ORBIT_ROUND_SECONDS=300 npm run rounds
```

Each keeper handles one duration. Run a separate `npm run rounds` process per additional duration. Use one escrow process per contract, regardless of duration. The combined `npm run worker` also reads both variables and runs one keeper plus escrow. Its status reports the version and duration. To retain v2 automation while testing v3, leave the v2 process running.

## Round lifecycle

1. The worker looks up each upcoming UTC boundary by asset, timestamp and duration, creates missing rounds and adds 100 test XLM to each empty pool it creates. A new worker starting 90 seconds or less before a boundary provisions the following boundary.
2. At each boundary the worker calls `settle` on the prior round and `start_round` on the new one. Both are permissionless. The contract fetches prices itself from [Reflector's Testnet exchanges feed](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63). USD prices have 14 decimals. A closing price equal to or above the opening price pays YES.
3. Only positive observations stamped exactly at the boundary qualify. The worker retries during the first five minutes. Without a valid opening, trading stays disabled. Without both prices, the round stays unresolved and each participant can claim a refund 30 minutes after close.
4. The worker claims its own LP proceeds after settlement or timeout. A restart discovers existing rounds on-chain. The previous ephemeral LP account cannot be reused after the process exits. Each successful on-chain action prints a JSON receipt with its transaction hash, arguments, return value and ledger.

Run `node --import tsx --test rounds/test.ts rounds/service.test.ts` for offline scheduling, freshness, addressing and lifecycle tests. One pass of the live worker is available through `node --use-env-proxy --import tsx rounds/keeper.ts --once`. This can create and seed markets but will exit before later settlement.

## Verify the pilot

```sh
node --use-env-proxy --import tsx rounds/verify.ts
```

This read-only check verifies the [round transactions](pilot.json) and queries XLM #6 and BTC #7 on Testnet. It compares both opening and closing prices with Reflector’s historical observations, checks the declared outcomes, and verifies the XLM [wallet payout and escrow transfer](browser-round.json) against the native asset events. Receipt lookups depend on RPC retention and the Testnet reset schedule.

## Conditional payments

Run `npm run escrow` separately to sponsor settlement of outcome pledges on Testnet. The default worker watches v2. For v3 use `ORBIT_WORKER_VERSION=3 npm run escrow`. The worker scans public events from the selected deployment ledger, checks the on-chain outcome and deadline, and submits the permissionless `execute` call. The signed pledge fixes the amount and recipient. The worker never receives either party’s key. It uses an ephemeral Testnet account for transaction fees. If the service stops, a user can still release their escrow from the market screen. Restarting discovers pledges still in RPC event history.


## V3 limit orders

The [order worker](orders.ts) defaults to the v3 Testnet contract pinned in `chain/v3.json`. Set `ORBIT_WORKER_VERSION=4` to scan v4. Each process targets a single version.

| Command | Effect |
| --- | --- |
| `npm run orders:check` | Inspect one page and simulate calls. No funding, signing or submission. |
| `npm run orders` | Repeat with a ten-second delay after each pass. Stop with Ctrl+C. |
| `node --use-env-proxy --import tsx rounds/orders.ts --once` | Execute a single bounded pass, including eligible transactions. |
| `ORBIT_WORKER_VERSION=3 PORT=3100 npm run worker` | Run orders, price rounds and pledge execution together. The default v2 service omits orders. |

Live modes pay fees from a separate temporary Friendbot account created on demand. Each pass verifies the network and ledger time, reads up to 90 market counters and 90 persistent order records, simulates up to 12 open orders and attempts up to three writes in sequence. The worker cycles through markets and order numbers, including closed markets for refunds. It relies on available ledger entries and does not restore archived storage. Restarting resets scanning and counters.

The contract checks the stored minimum, expiry and open status at execution. Before expiry the only permitted worker action is `fill_order`. At and after expiry it calls `cancel_order`, which returns the full escrow to the original owner. A lost submission response pauses further writes until the transaction is found or its time bound passes. Manual actions remain available. A short-lived quote or order can be missed between scans, especially under load. There is no price-time priority guarantee.

The combined service exposes last-pass counts, cumulative confirmed fills and refunds, the last receipt and any pending transaction hash under `orders` in `/status`. The scheduled job health is under `jobs.orders`. Run a single order worker per contract. Additional interval workers can run `npm run rounds` separately.

## Hosted automation

The public pilot workers are paused. The following instructions document the running configuration.

The public frontend is static. A separate, single-replica Railway Function can run [service.ts](service.ts) with sleep disabled, automatic restart and a private HTTP health probe. It does not accept commands over HTTP. The process reports a heartbeat to the service logs every three minutes. A new process rechecks network identity, recent events, and upcoming rounds on the ledger.

To reproduce the deployment, run `npm ci` and `npm run worker:bundle`. Use the contents of `release/worker.ts` as a Railway Function with Bun, one replica, a restart policy of `ON_FAILURE` with up to ten restarts, and health check path `/health`. The bundle pins the SDK version from the lockfile. No account secret, volume, public domain or cron schedule is needed. For a local instance use `PORT=3100 npm run worker`. The read-only probes `/health`, `/ready` and `/status` report liveness, all job states and the last scanned ledger.

Only the successful round creator seeds a new pool automatically. An interruption between creation and funding can leave a round unseeded. Anyone can supply liquidity before opening. The service retries network and funding failures, with a shorter retry period during each oracle window. The public Testnet, Friendbot and the hosting account must remain available. RPC retention limits recovery of old pledges after extended downtime. Testnet resets require redeployment as described in the [operator guide](../chain/README.md).

The current service uses Railway’s trial allowance. Railway [limits automatic restarts on the trial](https://docs.railway.com/deployments/restart-policy#plan-limitations). Its [trial terms](https://docs.railway.com/pricing/free-plan) stop services when the grant is exhausted or after 30 days. The workspace owner can choose a continuing plan in [Railway Plans](https://railway.com/workspace/plans) and redeploy if needed. This affects automated actions. The public frontend is independently hosted.
