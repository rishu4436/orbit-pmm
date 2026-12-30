# Orbit v4 pricing and stress results

V4 is a separate Soroban contract staged for Stellar Testnet. The public app still uses v3. Existing balances, orders and settlements stay on their original contracts. The blank [v4 manifest](../chain/v4.json) disables v4 creation and worker selection until a deployment is configured.

## Try the simulator

Run `npm ci` and `npm run dev` with Node 24, then open [Test a trade](http://localhost:3000/#v4). The simulator uses local integer pricing, requires no wallet and submits no transactions. The surrounding app can still fetch public Testnet data. For a standalone offline copy run `npm run simulator:v4` and open `release/orbit-v4.html`.

In an even market with 200 XLM of opening capital, a 20 XLM Yes purchase costs 0.6 XLM in fees and starts with a winning claim of 35.6479061 XLM. With an 80 XLM vault at the default 75% floor, the whole position can be sold immediately for 15.298 XLM. Raise protection to 90% and the largest immediate sale drops to 48.66% for 7.999704 XLM. This example is checked in [Soroban](../contract-v4/src/tests.rs) and [TypeScript](../tests/v4.test.ts). A 100% floor can leave the vault unable to make any initial bid.

## Economic results

The [main suite](../contract-v4/src/economics.rs) runs 512 markets per scenario with the same random seeds as the [v3 baseline](economics.md). Each one-hour market has 16 traders, 200 XLM of opening capital and a separate 80 XLM vault with a 75% floor. There are 393,216 scheduled decisions across 3,072 markets. The cutoff excludes the last two decision slots per market. Rejections affect subsequent inventory and actions, so executed trades differ between versions.

| Scenario | v3 mean LP | v4 mean LP | v4 mean vault | v4 worst vault | v4 fee / turnover | v4 buys filled / requested | v4 sales filled / requested |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Random sides | +4.25% | +30.02% | +29.39% | −24.04% | 6.19% | 49,895 / 50,847 | 4,769 / 8,245 |
| Buyers correct 65% of the time | −10.04% | +18.71% | +29.72% | −21.86% | 6.49% | 49,696 / 50,855 | 4,714 / 8,239 |
| Late information | −33.59% | −3.82% | +29.12% | −24.49% | 6.03% | 48,059 / 50,852 | 4,807 / 8,244 |
| Every buy backs the winner | −44.62% | −25.05% | +13.02% | +4.83% | 6.42% | 21,792 / 51,549 | 2,323 / 7,804 |
| Rush to exit | +4.21% | +18.03% | +30.37% | −24.96% | 5.53% | 31,419 / 31,420 | 4,462 / 30,626 |
| Selective selling | +4.33% | +32.90% | −24.19% | −24.99% | 6.21% | 55,295 / 56,998 | 2,400 / 2,400 |

Returns are simulated settlement profits divided by initial capital before network costs. LP means the opening liquidity provider. Fee / turnover is the gross entry fee divided by accepted stake. V3 charged 5%. LP returns reflect fee income, reduced payouts to buyers and fewer accepted trades. These measurements cannot establish demand, future returns or mainnet safety.

- In the one-sided case, opening LPs lost in all 512 markets and 57.7% of buy requests failed. In the late case they lost in 463. In the rush only 14.6% of requested sales cleared. A declined sale leaves the trader holding the position.
- Under selective selling the vault lost in all 512 runs. Its mean loss fell from 81.06% in v3 to 24.19% in v4. These sellers only request an exit if the available bid exceeds their known eventual payout. A refused quote never becomes a request in that scenario.
- Stakes range from 1 to 20 XLM. Ordinary flows attempt sales on 15% of draws and Take Back on 10% when the trader has a position. The late flow backs the winner in the last quarter. During the rush, holders request exits throughout the second half. Attempts may repeat.
- A further 384 markets exercise rush and selective selling at 50%, 61.23%, 75%, 90%, 99.99% and 100% floors. The tests check the configured aggregate floor after state changes and at settlement. Client tests with multiple providers reconcile actual local token movements for Yes, No and timeout with residuals of 4, 4 and 1 stroops respectively.

## Rules enforced by the contract

[Pricing](../contract-v4/src/pricing.rs), [settlement](../contract-v4/src/lib.rs) and [orders](../contract-v4/src/advanced.rs) use integer stroops and basis points. One XLM is 10,000,000 stroops. One percentage point is 100 basis points.

1. **Trading fees.** The base is 3%. Imbalance adds up to 4 percentage points, recent changes in the pool's implied odds add up to 3, and time pressure adds up to 8. The combined formula is bounded by 18% before rounding. Fees round up to whole stroops. The volatility proxy is the larger of the last absolute odds change and the remaining shock, which decays linearly for 900 seconds between observations. It does not measure external asset volatility.
2. **Exit quotes.** Start with the smaller of the sold position's odds-weighted value and refundable basis. Apply an 8% discount plus up to 25 points if the vault's absolute Yes/No exposure grows, up to 7 for shock and up to 20 for time. A trade that reduces inventory imbalance avoids the inventory surcharge. The vault can bid zero. Partial sales use whole basis points.
3. **Vault loss limit.** The first funder fixes a floor from 50% to 100% using `fund_protected`. The default `fund_vault` selects 75%. Further deposits must match the floor and stop after the first purchase by the vault. Every sale must leave enough cash plus the minimum of vault Yes claims, No claims and refundable basis to cover the floor, rounded up. The floor applies to the vault as a whole before individual payout rounding. It does not protect opening LP capital.
4. **Opening liquidity rewards.** A quarter of the fee, rounded down, goes to existing opposing claims if any. The balance stays in reserve for opening LPs and is excluded from future pricing capacity. A decided market pays this through the normal pro-rata LP residual. Refunds return remaining gross basis and seed. Internal Take Back hedges use the spread without booking additional LP revenue.
5. **Position limits.** Each side's risk capacity is reserve less LP fees, half the seed rounded down and that side's outstanding claims. An entry can use up to half the smaller of seed and side capacity, scaled down for time and shock. The same scale reduces the wallet's seed-based deposited-basis limit. Existing holdings remain intact. The market reserve cap is 10 million XLM. A purchase must offer a winning payout above stake. Orders are checked at placement and again at fill. A pending order has separate escrow and cannot reserve a future quote. The same purchase rules apply to switches and reinvestment. Wallet limits cannot prevent one person using many wallets.
6. **Closing protections.** Pressure rises over the final quarter of a market, capped at one hour. Trading stops for the final 5% of the duration rounded down to whole seconds, capped at 60 seconds. Minimum duration is 20 seconds. Orders expire by the cutoff. Cancellation, settlement and claims remain available under their usual rules.
7. **Regression checks.** The suite requires nonnegative risk, nondecreasing risk product, conserved balances and units, protected existing claims, bounded rounding and sufficient refunds. Scenario-specific limits cover mean LP loss, executed buys, traded volume and successful exits. Each scenario must stay within a 7% volume-weighted gross fee and an average 60 XLM LP fee allocation per market. These are regression thresholds for the fixed simulations, separate from live contract rules.

## Run and verify

Use Node 24, Rust 1.101.0, rustfmt and the wasm32v1-none target. From the repository root run the following commands.

```sh
npm ci
rustup toolchain install 1.101.0 --profile minimal --component rustfmt --target wasm32v1-none
export RUSTUP_TOOLCHAIN=1.101.0
npm run stress:v4
npm run check:v4
```

The [release check](../scripts/check-v4.sh) runs native tests, builds release Wasm, reruns client tests with that Wasm in the local Soroban host, runs TypeScript tests and builds the app. The high-volume simulations always use the native pricing functions. No signing key or worker is needed. The [GitHub Actions workflow](../.github/workflows/economics.yml) runs the check on pushes and pull requests once published. For browser tests, serve the build with `npm run preview` and run `npm run test:ui` with Chromium available.

The separate `npm run deploy:v4` command creates public Stellar Testnet transactions. It reruns the entire gate before contacting Friendbot or signing and verifies the deployed Wasm and receipts. It writes to the ignored `release/v4/` directory and refuses to overwrite existing receipts. Use `npm run verify:v4` to recheck that directory. Promotion requires copying the verified v4 manifest and receipts to `chain/`, running the checks again and releasing the app separately. The worker can target the new contract with `ORBIT_WORKER_VERSION=4` only after promotion. These steps do not migrate v3 markets. The GitHub workflow has no deployment or worker startup step.
