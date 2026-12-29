# Orbit 15-minute rounds

Run from the project root after `npm ci` with Node 24.5+ and a deployed Testnet contract in `chain/deployment.json`.

```sh
npm run rounds:check
npm run rounds
```

The first command checks XLM and BTC prices, historical lookups, timestamps, precision, cadence and network without sending transactions. The second runs a separate worker. Keep it running independently of the website. Stop it with Ctrl+C. Each worker generates its own temporary Testnet account in memory and funds it through Friendbot.

## Round lifecycle

1. The worker looks up each upcoming UTC quarter-hour by asset and timestamp, creates missing rounds and adds 100 test XLM to each empty pool it creates. A new worker starting less than 90 seconds before a boundary provisions the following boundary.
2. At each boundary the worker calls `settle` on the prior round and `start_round` on the new one. Both are permissionless. The contract fetches prices itself from [Reflector's Testnet exchanges feed](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63). USD prices have 14 decimals. A closing price equal to or above the opening price pays YES.
3. Only positive observations stamped exactly at the boundary qualify. The worker retries during the first five minutes. Without a valid opening, trading stays disabled. Without both prices, the round stays unresolved and each participant can claim a refund 30 minutes after close.
4. The worker claims its own LP proceeds after settlement or timeout. A restart discovers existing rounds on-chain. The previous ephemeral LP account cannot be reused after the process exits. Each successful on-chain action prints a JSON receipt with its transaction hash, arguments, return value and ledger.

Run `node --import tsx --test rounds/test.ts` for offline scheduling, freshness and lifecycle tests. One pass of the live worker is available through `node --use-env-proxy --import tsx rounds/keeper.ts --once`. This can create and seed markets but will exit before later settlement.

## Verify the pilot

```sh
node --use-env-proxy --import tsx rounds/verify.ts
```

This read-only check verifies the [round transactions](pilot.json) and queries XLM #6 and BTC #7 on Testnet. It compares both opening and closing prices with Reflector’s historical observations, checks the declared outcomes, and verifies the XLM [wallet payout and escrow transfer](browser-round.json) against the native asset events. Receipt lookups depend on RPC retention and the Testnet reset schedule.

## Conditional payments

Run `npm run escrow` separately to sponsor settlement of outcome pledges on Testnet. This worker watches the v2 contract's public events, checks the on-chain outcome and deadline, and submits the permissionless `execute` call. The signed pledge fixes the amount and recipient. The worker never receives either party’s key. It uses an ephemeral Testnet account for transaction fees. If the service stops, a user can still release their escrow from the market screen. Restarting discovers pledges still in RPC event history.


## Hosted automation

The public frontend is static. A separate, single-replica Railway Function runs [service.ts](service.ts) with sleep disabled, automatic restart and a private HTTP health probe. It does not accept commands over HTTP. The process reports a heartbeat to the service logs every three minutes. A new process rechecks network identity, recent events, and upcoming rounds on the ledger.

To reproduce the deployment, run `npm ci` and `npm run worker:bundle`. Use the contents of `release/worker.ts` as a Railway Function with Bun, one replica, a restart policy of `ON_FAILURE` with up to ten restarts, and health check path `/health`. The bundle pins the SDK version from the lockfile. No account secret, volume, public domain or cron schedule is needed. For a local instance use `PORT=3100 npm run worker`. The read-only probes `/health`, `/ready` and `/status` report liveness, both job states and the last scanned ledger.

Only the successful round creator seeds a new pool automatically. An interruption between creation and funding can leave a round unseeded. Anyone can supply liquidity before opening. The service retries network and funding failures, with a shorter retry period during each oracle window. The public Testnet, Friendbot and the hosting account must remain available. RPC retention limits recovery of old pledges after extended downtime. Testnet resets require redeployment as described in the [operator guide](../chain/README.md).

The current service uses Railway’s trial allowance. Railway [limits automatic restarts on the trial](https://docs.railway.com/deployments/restart-policy#plan-limitations). Its [trial terms](https://docs.railway.com/pricing/free-plan) stop services when the grant is exhausted or after 30 days. The workspace owner can choose a continuing plan in [Railway Plans](https://railway.com/workspace/plans) and redeploy if needed. This affects automated actions. The public frontend is independently hosted.
