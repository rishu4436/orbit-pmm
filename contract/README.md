# Orbit v3 on Soroban

The [v3 Testnet contract](https://stellar.expert/explorer/testnet/contract/CDS3MN7LZ7K2FVOJPZJNV7YWRMGP4ELTGVJSA7OPHN2FICSSGSN36WBV) uses native test XLM and Reflector. Each deployment has its own pools, accounts and event history. The [v2 pilot](https://stellar.expert/explorer/testnet/contract/CAFQYV344HMRXWXBTH43HSRWJH4ALHIQOP6HAQG5LOG3KS7TYNWFOXIY) and v1 remain separate. Use the contract ID and market number together to identify a market. See the [API reference](../CONTRACT.md) for argument types, storage keys and events.

## Build and verify

From this directory, use Rust 1.101.0, the project lockfile and Soroban SDK 25.3.2.

```sh
rustup target add wasm32v1-none
cargo build --locked --target wasm32v1-none --target-dir target/v3 --release
sha256sum target/v3/wasm32v1-none/release/orbit_pmm.wasm
cargo test --locked
ORBIT_TEST_WASM=target/v3/wasm32v1-none/release/orbit_pmm.wasm cargo test --locked
```

The [v3 module](../chain/v3.json) is 74,329 bytes. Its SHA-256 is `5a2a78287f1c05380d72ba240be6c1dc650eba9d5e515a7e24e2c9ef05e95c0e`. See the [upload](https://stellar.expert/explorer/testnet/tx/a1e43f568d84edb098ceaefd354a74604046631428101da61da5d8dd50e413d1), [deployment](https://stellar.expert/explorer/testnet/tx/72dbfa2918b1eb0e7cceda39cb08953293b8f18c94ad770b26afb8568e536c5a) and [public receipts](../chain/v3-receipts.json). To reproduce v2, use the [v2 source](https://github.com/rishu4436/orbit-pmm/tree/5d2b202da6db23dde326c821325b0bf2add1ea94/contract) and compare against [its original digest](../chain/deployment.json).

The second test command registers the compiled module in the local Soroban host. The generated arithmetic test uses the native pricing functions in both runs. Fixtures use an SDK token, mocked authorizations and an oracle with deterministic timestamps.

After `npm ci`, run this read-only check from the repository root. It compares the live module with its recorded digest and any local v3 build. It also checks both transactions and constructor arguments while Testnet RPC retains them.

```sh
node --use-env-proxy --import tsx chain/deploy-v3.ts --verify
```

To create an independent **Stellar Testnet** deployment, run `node --use-env-proxy --import tsx chain/deploy-v3.ts --deploy .local/new-v3` after building v3. This uses a fresh in-memory Friendbot account, uploads the module and creates an empty instance. It writes only the public manifest and receipts to the requested directory. Use a new directory for each deployment. Market creation and seeding are separate steps.

## Demo markets and evidence

The [fixture record](../chain/demo-v3.json) lists questions, primary sources, settlement rules, wallet receipt links and Stellar Testnet transactions. These trades use purpose-built demonstration wallets and free test XLM. Markets 1–7 cover Node.js releases, Premier League scores, US executive orders, the Oscars and BTC prices. Markets 4–6 form a single three-way group. Each real-world question has a one-day objection period after a resolver proposes a result.

Market 8 uses the v3 deployment transaction as evidence of a known outcome. The resolver and arbiter use separate signing accounts under the same demo operator. Follow the completed example on Stellar Testnet.

1. The [order fill](https://stellar.expert/explorer/testnet/tx/be546362f6efb394fa2b6e0a79854763cd8541830953b580d6b6c2ea6a72b389) gave the buyer a potential payout of 35.9663865 test XLM. The buyer cancelled a second order and [sold a quarter of the position](https://stellar.expert/explorer/testnet/tx/75055f099a8c507da4670c55e4c69ccb931f46b50be87e3430cc000e42c52ce5) for 4.5 test XLM.
2. Another account [challenged the proposal](https://stellar.expert/explorer/testnet/tx/0eb0b0d29a19896dce29853b8a81a003048a2a712bb4b383b4be6674c0f12caa). The arbiter [ruled YES](https://stellar.expert/explorer/testnet/tx/f1510523ed8df4ae43ec0ea5c3215ff310f6b0ac0f102982b31fc2f3615416aa).
3. The buyer [received 26.9747898 test XLM](https://stellar.expert/explorer/testnet/tx/7d2b8523f26be2d02e474688f3e3437643a539128c3af8d01a8294fb7b545121) for the remaining position. The [separate outcome pledge](https://stellar.expert/explorer/testnet/tx/172aa90be8cde702b9472ae9bcc2bea6ed3833ac1b74ee3681e6fef462bfe65e) transferred 3 test XLM to its named recipient.

From the repository root run `node --use-env-proxy --import tsx chain/demo-v3.ts --verify`. It reads the markets, order states, review decision, positions, escrow and retained transaction receipts. The public record includes original transaction hashes even after RPC history expires. A Testnet reset can remove the deployment and its data.

For a **separate** set of fixtures, choose a fresh directory outside the website root. Review the dates, questions, rules, comments and sources in `chain/demo-v3.ts` before creating markets. These examples were designed for December 2026 and early 2027. The script rejects schedules outside the contract's time limits.

```sh
export ORBIT_V3_FIXTURE="$HOME/orbit-testnet-fixture"
node --use-env-proxy --import tsx chain/deploy-v3.ts --deploy "$ORBIT_V3_FIXTURE"
node --use-env-proxy --import tsx chain/demo-v3.ts --seed
node --use-env-proxy --import tsx chain/demo-v3.ts --extend
node --use-env-proxy --import tsx chain/demo-v3.ts --verify
unset ORBIT_V3_FIXTURE
```

The seed script keeps the two role accounts in a private `.local` directory outside the project. It uses a dedicated sibling scratch directory for the original demonstration and the selected fixture directory for independent runs. Only the public addresses and receipts belong in the project. The other fixture accounts last only for the run. Keep the role files private and available until the last market settles. The optional extension transaction pays Testnet storage rent for the instance, module and fixture records.

After a result is available, check the source and the rules on the relevant market. The operator can run the same script with `--propose ID CHOICE "evidence"` to submit the result. If challenged, the arbiter can use `--adjudicate ID CHOICE "reason"`. After the window closes, an uncontested proposal requires `--finalize ID`. The choice codes and deadlines are in the [API reference](../CONTRACT.md). These commands submit transactions, while `--verify` only reads.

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
- Ordinary manual markets use the designated resolver's signature. For reviewed markets, the creator commits to a source, rules, a challenge window and a separate arbiter address. The contract verifies addresses, deadlines and signatures. Participants must judge the quality of the evidence and the independence of the people behind the addresses.
- Scheduled BTC and XLM rounds read 14-decimal Reflector test prices at exact boundaries. V3 supports 5-minute, 15-minute, hourly and daily rounds. Anyone can submit an opening or closing observation for up to 300 seconds after the boundary. Opening must occur before trading closes. A stale timestamp fails. A tie resolves YES. A missed opening or closing observation results in refunds when the deadline arrives, 30 minutes after close. A worker or participant must submit these calls.

## V3 trade and review flows

**Partial sale.** Selling 2,500 basis points transfers a quarter of each trader leg and the corresponding deposit basis to the exit vault. Each transferred component rounds down independently. The vault prices the exact transferred slice. A sale requires sufficient vault funds and a bid that meets the seller's signed minimum. Opening liquidity and vault shares stay with the seller.

**Limit order.** The buyer escrows a fixed stake and specifies a minimum payout on the selected outcome. Escrow stays outside the pool until a caller fills the entire order at a qualifying quote. The order owner can cancel early. At expiry anyone may trigger a refund to the original account. Both operations require a transaction, and a qualifying quote alone does not guarantee execution.

**Reviewed outcomes.** Use one question for a binary market or two to six questions to express mutually exclusive outcomes. Each linked market needs its own liquidity and has independent prices. The resolver submits evidence after trading closes. Anyone other than the resolver or arbiter can raise the first objection during the review window. Once challenged, only the arbiter can decide the result. For uncontested proposals, anyone can finalize after the window. A single call sets all linked results together. A valid group has exactly one YES market. An invalid result immediately enables refunds on all legs. Reaching the deadline without a final decision also enables refunds. In both cases, outcome pledges go back to their funders.

**Discussion.** A signed comment publishes its text, market ID and author address in a public event. Access to older comments depends on event retention or a separate archive.

## Regression scope

The 19 tests cover full and partial release, unrelated payout protection, minimums, atomic reuse rollback, switching, full and partial vault sales, timeouts, escrow, order fills and cancellation, review deadlines, disputed and invalid outcomes, comments and price intervals. A deterministic accounting run uses 256 market histories with 12 holders and 512 steps each. The 131,072 steps include 21,429 successful releases. It checks the collateral, unit supplies, unrelated payout floors, opening reserve floor and remaining refund totals after every accepted operation. These checks cover the tested arithmetic and lifecycle, without establishing profitability, production readiness or real-world oracle accuracy.
