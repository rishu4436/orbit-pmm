# Orbit v3 economic stress test

**The simulated pools covered claims in both outcomes and retained enough to refund deposits on timeout. Liquidity providers still lost money under informed trading.** The exit vault was particularly exposed when traders could tell which positions would lose.

Run `npm run stress` from the repository root with the [Rust toolchain](../contract/README.md). This is an offline test. The [scenario code](../contract/src/economics.rs) uses the contract's integer purchase, release, bid and position functions. It models vault transfers in memory, with separate client tests for actual token movements in the local Soroban host. The experimental policy runs only in tests. No change to the published contract is required to reproduce the results.

## V3 results

Each row summarizes 512 simulated markets with 200 test XLM of opening liquidity and a separate 80 test XLM exit vault. Returns are settlement profit or loss divided by initial capital, before network costs. Combined returns weight the two sources of capital by 200 and 80. The opening liquidity and vault can belong to different people.

| Order flow | Mean opening LP return | Mean vault return | Worst vault return | Mean combined return | Successful sales / requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Random sides | +4.25% | +17.95% | −78.46% | +8.16% | 4,438 / 8,390 |
| 65% chance of buying the winner | −10.04% | +26.17% | −43.23% | +0.30% | 4,418 / 8,387 |
| Late information | −33.59% | +17.34% | −78.55% | −19.04% | 4,465 / 8,388 |
| Every buy backs the winner | −44.62% | +34.65% | +17.38% | −21.97% | 4,162 / 8,310 |
| Rush to exit | +4.21% | +20.51% | −84.64% | +8.86% | 4,071 / 31,722 |
| Selective selling with perfect information | +4.33% | −81.06% | −99.90% | −20.07% | 4,460 / 4,460 |

The opening LP lost money in 431 of 512 markets when buyers picked the winner with 65% probability, and in every run with late or exclusively correct buys. The formula reserves half the opening capital, rounded down to whole stroops, for the opening LPs as a group. The vault has no such floor. Its 10% discount can be insufficient when sellers know more about an outcome than the current pool price reflects.

Only 12.8% of requested sales went through in the rush scenario. A failed sale leaves the position with its owner. Multiple attempts can come from the same trader. The v3 cash-out form can now calculate the largest fraction the current vault could buy and request an exact quote for it. The simulation measures the originally requested sizes and does not retry smaller fractions automatically.

## Experimental vault loss limit

For comparison, each market runs again with the same random seed. A sale is declined if the vault would retain less than 60 of its original 80 test XLM under any of Yes, No or refund. The check adds the remaining cash to the smallest of the acquired Yes claims, No claims and refundable basis. It uses no knowledge of the future outcome. This is a 25% aggregate loss budget before provider-level rounding. **V3 does not enforce this limit.**

| Flow | Mean vault return with limit | Worst with limit | Sales completed | Requests blocked by limit |
| --- | ---: | ---: | ---: | ---: |
| Random sides | +18.77% | −24.56% | 4,453 | 367 |
| 65% chance of buying the winner | +19.16% | −24.47% | 4,370 | 523 |
| Late information | +18.19% | −24.55% | 4,488 | 364 |
| Every buy backs the winner | +10.26% | +2.59% | 1,791 | 6,349 |
| Rush to exit | +19.55% | −24.90% | 4,266 | 324 |
| Selective selling | −23.68% | −25.00% | 1,970 | 28,310 |

Declined sales change later positions and requests. The counts can include repeated attempts and differ between policies. Under selective selling the limit reduced average losses, but the vault still lost in all 512 runs. With exclusively correct buys, mean combined returns fell from −21.97% to −28.92% because the vault passed up profitable positions. A risk limit alone does not establish sustainable pricing.

## How the scenarios work

- Each policy covers 3,072 markets and 393,216 decision steps. Each market uses 16 simulated traders, 128 steps, and a deterministic seed from 1147 through 1658. A step can be an unsuccessful action. The model draws the winning side before trading and selects a random trader each step.
- Buys range from 1 to 20 test XLM. The standard mix assigns a 15% chance of requesting a sale and a 10% chance of attempting Take Back when the trader has a deposit. Other steps buy. Normal sale requests are for 25%, 50% or 100% of the position.
- Random buyers choose either side with equal probability. In the late information scenario all buys in the final 32 steps choose the winner. In the rush scenario holders attempt to sell on every turn in the second half. In the selective scenario traders request a full sale whenever a funded bid exceeds the eventual payout, otherwise they can buy or take back. Perfect information deliberately tests an extreme.
- After state transitions the test reconciles both sets of units, the cash balance, refund basis, backing for both outcomes, the pricing invariant and conditional payouts for other traders. The maximum gap between a side's aggregate face value and summed rounded claims was 14 stroops. One stroop is 0.0000001 XLM.
- A separate cap test covers one-stroop purchases, odd seed amounts and the 10 million XLM reserve boundary. The custody test mixes 12 escrowed fills, vault sales, an unfillable order, refunds, two liquidity providers, two vault providers and repeat claims. Yes, No and timeout left 4, 4 and 2 stroops respectively. Wallets plus contract exactly matched minted funds.
- To exercise the custody test against the compiled v3 Wasm, follow the [contract build instructions](../contract/README.md). The scenario loop and cap test always run native Rust. The model omits transaction latency, fee competition, capital costs, oracle failures and strategic behavior outside the specified rules. Results describe the chosen inputs. They provide neither an audit nor a forecast of real returns.
