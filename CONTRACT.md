# Orbit PMM v4 · Stellar Testnet

All prices i128 14 decimals Reflector, amounts i128 stroops (1 XLM = 10^7), timestamps u64 Unix seconds, ids u32 starting at 1. Argument order below. Addresses are Address type. All writes naming user require their auth except claim, collect, execute, which anyone may trigger to pay the named owner. All amounts positive, max reserve 10 million test XLM. No transfers are required for read functions.

See [build instructions, tested examples and accounting](contract/README.md). The [v3 deployment](chain/v3.json) supports the shared calls and the additional methods below. The [v2 deployment](chain/deployment.json) supports only the shared calls. Both deployments use independent market IDs.

## V4 additions

The [v4 deployment](chain/v4.json) keeps the v3 methods. Its [pricing and risk controls](docs/v4-economics.md) override the earlier fixed pricing rules. All new rates are in basis points. The first vault deposit selects the protected fraction, defaulting to 7500 through `fund_vault`.

```text
terms(id:u32, user:Address, yes:bool) -> Terms
quote_for(id:u32, user:Address, yes:bool, amount:i128) -> Entry
exit_offer(id:u32, user:Address, bps:u32) -> Offer
fund_protected(id:u32, user:Address, amount:i128, floor_bps:u32)
```

Use `terms.closes_at` as the last permitted order expiry. Trading ends before resolution can begin. The contract recalculates fees, liquidity and wallet limits when an order fills. The [Rust definitions](contract-v4/src/pricing.rs) specify return fields.

## V3 additions

### Reviewed binary and linked markets

```text
create_reviewed(resolver:Address, questions:Vec<String>, source:String, rules:String,
                arbiter:Address, window:u64, opens:u64, closes:u64, deadline:u64) -> u32
review(id:u32) -> Option<Review>
propose(id:u32, choice:u32, evidence:String)
dispute(id:u32, user:Address, reason:String)
adjudicate(id:u32, choice:u32, reason:String)
finalize(id:u32)
```

- The resolver signs creation. Supply 1–6 distinct questions of 1–180 bytes each, a 1–256 byte source, 1–512 byte rules and a distinct arbiter. The schedule follows `create`. The review window must be at least 60 seconds and shorter than the time between close and deadline.
- Creation returns the first ID. Consecutive questions have consecutive IDs, separate balances and common resolution. Seed each ID independently. The review calls accept any ID in the group. Direct `resolve` rejects all reviewed markets.
- The resolver may propose once at or after closing if the full challenge window ends strictly before the deadline. Evidence and reasons each require 1–512 bytes. The proposal stores `until = now + window`. Before that instant a third address may dispute once. The arbiter can sign a ruling after a dispute. Without a dispute, anyone may call `finalize` at or after `until`. Both paths require a transaction before the deadline.
- A choice of 0 makes every outcome invalid. For a single question, 1 means YES and 2 means NO. For multiple questions, choice 1 through the group size selects the sole YES market by position. All remaining legs resolve NO in the same transaction.
- Invalid results and unresolved timeouts return remaining deposit and liquidity bases through `claim`, including the acquired basis held by the vault through `collect`. Call `execute` to return a pledge to its original funder. Invalid results permit these operations immediately.

Persistent `Group(id)` stores the first ID for each member, including the first. `Review(first)` stores the following map.

```text
Review {first:u32, count:u32, source:String, rules:String, arbiter:Address,
        window:u64, choice:u32, evidence:String, until:u64,
        challenger:Option<Address>, objection:String, ruling:String}
```

`until = 0` means there is no proposal. After adjudication, `choice` contains the arbiter's decision. The original choice remains in the proposal event. Topics `(review, first, user)` carry `{action:Symbol, choice:u32}` with action `propose`, `dispute` or `ruling`. Each final result also emits `resolve` or `invalid` in the corresponding market's activity.

### Escrowed buy orders

```text
place_order(id:u32, user:Address, yes:bool, amount:i128, min_face:i128, expires:u64) -> u32
order_count(id:u32) -> u32
order(id:u32, num:u32) -> Option<Order>
fill_order(id:u32, num:u32) -> i128
cancel_order(id:u32, num:u32) -> i128
Order {user:Address, yes:bool, amount:i128, min_face:i128, expires:u64, status:u32}
```

During trading the buyer authorizes a positive stake with a positive minimum conditional payout and `now < expires <= closes`. The contract escrows the stake outside the pool and returns a per-market number starting at 1. `Orders(id)` stores the count and `Order(id,num)` stores each order. Status 0 means open, 1 filled and 2 refunded. Expiry alone leaves escrow in place until cancellation.

Anyone may fill before expiry if the full order meets its minimum. A successful fill returns the incremental winning payout and emits a normal `buy` activity. The buyer can cancel before expiry. At or after expiry any caller can cancel, returning the stake to the buyer. Topics `(order,id,user)` carry `{num:u32,status:u32}` on every change.

### Partial vault sales

```text
partial_quote(id:u32, user:Address, bps:u32) -> i128
sell_part(id:u32, user:Address, bps:u32, minimum:i128) -> i128
```

For 1–10,000 basis points, the quote returns the exact bid or 0 if unavailable. Sale requires the owner's signature and a positive bid meeting the minimum. On each trader leg, the vault takes `floor(held_units × bps / 10000)`. Subtract the corresponding floored fraction of the remaining deposit and initial payout basis. LP and vault shares stay with the seller. A partial sale emits activity `partial` with `amount` equal to the bid in stroops and `face` equal to **raw basis points**. A 10,000-point sale emits only the existing `cashout` activity.

### Intervals and discussion

```text
create_interval(asset:Symbol, opens:u64, seconds:u64) -> u32
interval_id(asset:Symbol, opens:u64, seconds:u64) -> u32
comment(id:u32, user:Address, text:String)
```

Intervals accept XLM or BTC and 300, 900, 3,600 or 86,400 seconds. Opening time must be a future multiple of the interval. The 900-second calls use the same key as `create_round` and `round_id`. Other durations use `Interval(asset,opens,seconds)`. All use the same Reflector checks and a deadline 1,800 seconds after close. Start the round before it closes. Lookup returns 0 for a missing round.

Comments require the author's signature and 1–280 bytes of text. Topics `(comment,id,user)` carry `{text:String}`. Text is public event data with no separate persistent comment entry.

Additional error codes are 24 `InvalidChoice`, 25 `InvalidText`, 26 `OrderClosed` and 27 `ReviewClosed`.

## Shared v2 and v3 calls

- __constructor(token:Address,oracle:Address) native test XLM SAC & Reflector exchanges Testnet
- count()->u32
- create(resolver:Address,question:String,opens:u64,closes:u64,deadline:u64)->u32 manual, resolver auth, question 1..180 bytes, now < opens < closes < deadline <= now + 90 days.
- create_round(asset:Symbol,opens:u64)->u32 asset XLM/BTC, future 900s boundary. Must seed before opens. closes=opens+900,deadline=closes+1800.
- round_id(asset:Symbol,opens:u64)->u32 or 0
- start_round(id:u32)->i128 permissionless opening price, t to t+300 exact boundary Reflector
- settle(id:u32)->i128 permissionless closing price same rule, YES if close >= open else NO
- resolve(id:u32,yes:bool) manual markets created through `create` only, signed by resolver
- market(id:u32)->Market
- position(id:u32,user:Address)->Position
- seed(id:u32,user:Address,amount:i128) amount before opens
- quote(id:u32,yes:bool,amount:i128)->i128 incremental conditional payout at current price
- buy(id:u32,user:Address,yes:bool,amount:i128,min_face:i128)->i128
- claim(id:u32,user:Address)->i128 pays after resolution or deadline timeout
- preview(id:u32,user:Address,amount:i128)->Release for Take Back. If amount==0, try full remaining deposit. Non-executable quotes return eligible=false.
- take_back(id:u32,user:Address,amount:i128,max_cost:i128)->i128 receives exactly amount, hedge cost is internal, guard it with max_cost based on preview.cost.
- reuse(id:u32,user:Address,amount:i128,max_cost:i128,dest:u32,yes:bool,stake:i128,min_face:i128)->i128 new face. Take back amount, stake <= amount in dest, pay difference into wallet. dest==id for switch.
- switch_side(id:u32,user:Address,amount:i128,max_cost:i128,yes:bool,min_face:i128)->i128 same as reuse with dest=id,stake=amount,yes is desired side
- fund_vault(id:u32,user:Address,amount:i128) before first cashout and before close, at underwriter risk.
- cash_quote(id:u32,user:Address)->i128 vault bid for ALL trader holdings. 0 if no bid or insufficient vault.
- cashout(id:u32,user:Address,minimum:i128)->i128 full discounted sale excluding LP shares
- collect(id:u32,user:Address)->i128 redeem vault share after result or timeout
- action(id:u32,user:Address)->Option<Action>
- pledge(id:u32,user:Address,yes:bool,recipient:Address,amount:i128) single escrow per user before close
- execute(id:u32,user:Address)->i128 permissionless release to recipient if pledged outcome wins else return to funder incl timeout
- Activity event topics ('activity',id:u32,user:Address), data map {action:Symbol,yes:bool,amount:i128,face:i128,reserve:i128,yes_face:i128,no_face:i128}

## Shapes

- Market {token,resolver:Address,question:String,public:bool,opens,closes,deadline:u64,result:u32 (0 pending,1 YES,2 NO,3 invalid in v3, timeout inferred result==0 and now>=deadline),asset:Symbol (MANUAL,XLM,BTC),open_price,close_price,seeded,reserve,paid,yes_face,no_face,yes_units,no_units,vault,vault_total:i128}. reserve excludes vault and escrow. vault is cash left after sales and before any underwriter redemptions. vault_total is total capital underwritten.
- Position {yes_face,no_face,if_yes,if_no,deposited,seeded,paid,initial_yes,initial_no,vault:i128,claimed:bool}. deposited excludes LP. if_yes,if_no include LP. initial_* is basis remaining after transfers and releases. paid = claimed amount.
- Release {eligible:bool,amount,cost,yes_face,no_face,refund:i128}. yes_face/no_face are predicted remaining trader amounts. refund excludes LP. cash recovered amount, total payout rights consumed amount + cost.
- Action {recipient:Address,yes:bool,amount:i128,executed:bool}
