# Orbit v2 on Soroban

The [Testnet pilot](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY) uses native test XLM. The constructor binds one collateral token and one Reflector contract. [ABI and storage fields](../CONTRACT.md) describe every call. This deployment has its own pools, accounts and activity history, separate from v1.

## Build and verify

From this directory, use Rust 1.101.0, the project lockfile and Soroban SDK 25.3.2.

```sh
rustup target add wasm32v1-none
cargo build --locked --target wasm32v1-none --release
sha256sum target/wasm32v1-none/release/orbit_pmm.wasm
cargo test --locked
ORBIT_TEST_WASM=target/wasm32v1-none/release/orbit_pmm.wasm cargo test --locked
```

The deployed module's SHA-256 is `210870902d772c3ab339ed1012ec282ba0fd7acc719c688307a74aa8e5db7d72`. The second test command registers that module in the local Soroban host for the contract calls. The generated arithmetic test uses the native pricing functions in both runs. Fixtures use an SDK token, mocked authorizations and an oracle with deterministic timestamps. Testnet interactions and signatures have separate receipts in [chain](../chain/).

## A reproducible Take Back trade

The test `protect_and_take_back_then_claim_remaining` opens a market with 200 test XLM of paired liquidity.

| Event | Early trader's payout if NO wins |
|---|---:|
| Alice buys 20 NO | 35.9663865 |
| Bob buys 40 YES | 36.4954347 |
| Bob buys 100 NO | 36.4954347 |
| Alice recovers 20 immediately | 9.0025887 |

In this example the internal hedge costs 7.5383123, taken out of the paired claims. Alice receives 20 test XLM now and retains 9.0025887 if NO wins or 0.0000003 if YES wins. Her timeout refund is zero because she recovered her entire deposit. The small YES amount comes from integer rounding. A transaction changes the quote, so callers check eligibility and specify their maximum hedge cost before signing.

## Pool accounting

Each outcome has a total face amount F and a supply U of claim units. A trader with u units has a conditional payout of floor(u × F / U). An opening liquidity provider owns the same proportion of residual collateral under either outcome.

For collateral C, opening seed S and faces Y and N, the two pricing reserves are C − floor(S / 2) − Y and C − floor(S / 2) − N. The contract requires each reserve to stay nonnegative. An opening provider can lose up to approximately half their principal depending on the outcome. Integer prorating can also leave dust.

For a buy of x on a side with reserve A and opposing reserve B, the contract takes the following steps.

1. Set the reward budget to floor(x / 20) and net input n to x minus that budget.
2. Add x + floor(A × n / (B + n)) in conditional claims. Issue units rounded down to protect previous holders. The displayed minimum is based on the issued units.
3. Allocate the reward budget proportionally between the opposing traders' existing face value and half the opening seed. The liquidity providers keep any amount left after that credit.
4. Add x to collateral and to the buyer's timeout basis. On resolution, the winning side and opening providers divide that collateral. If the deadline passes unresolved, each depositor can claim their remaining basis.

Take Back matches YES and NO claims. The same amount owed in either outcome can be removed without reducing backing for other claims. If a trader has too few units on one leg, the contract quotes an internal purchase to make up that gap. It retires the requested amount plus the hedge cost from **both** legs, rounding burned units up. This deletes future reward rights on the retired units. Recovery cannot exceed the remaining deposit. A failed quote changes nothing.

Reuse sends part or all of the recovered cash into a destination market, subject to a signed minimum payout. Any remainder goes to the wallet. Switching uses the same route within one market. It requires a releasable amount and may leave residual exposure on the original side. A failed destination order reverts the release.

## Vault, escrow and resolution

- A separate vault bids 90% of the smaller of the trader's remaining deposit and their current pool-weighted claim value. It offers zero if the vault lacks enough cash. A sale transfers both legs and their timeout rights to the vault. A seller's opening liquidity stays separate. The vault stops accepting deposits after its first sale. Its backers bear the acquired positions' risk and can lose their entire contribution. After settlement or timeout they collect their share of the unused cash and acquired claim proceeds.
- An outcome pledge escrows a fixed transfer apart from the pool. Anyone can trigger execution after the result. The named recipient receives it on a match. Otherwise the original funder receives it, including on timeout. Each funder can set one pledge per market.
- Manual markets use the designated resolver's signature. The contract makes no independent determination of the truth of free-form questions.
- Scheduled BTC and XLM rounds read 14-decimal Reflector test prices at exact 15-minute boundaries. Anyone may call the start and settlement functions during the 300 seconds following each boundary. A stale timestamp fails. A tie resolves YES. A missed opening or closing observation results in refunds when the deadline arrives, 30 minutes after close. A keeper or participant must submit these calls.

## Regression scope

Nine tests cover full and partial release, unrelated payout protection, minimums, atomic reuse rollback, switching, vault settlement, timeouts, escrow and oracle freshness. A deterministic accounting run uses 256 market histories with 12 holders and 512 steps each. The 131,072 steps include 21,429 successful releases. It checks the collateral, unit supplies, unrelated payout floors, opening reserve floor and remaining refund totals after every accepted operation. These checks cover the tested arithmetic and lifecycle, without establishing profitability, production readiness or real-world oracle accuracy.
