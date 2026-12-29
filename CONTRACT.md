# Orbit PMM v2 · Soroban testnet

All prices i128 14 decimals Reflector, amounts i128 stroops (1 XLM = 10^7), timestamps u64 Unix seconds, ids u32 starting at 1. Argument order below. Addresses are Address type. All writes naming user require their auth except claim, collect, execute, which anyone may trigger to pay the named owner. All amounts positive, max reserve 10 million test XLM. No transfers are required for read functions.

See [build instructions, tested examples and accounting](contract/README.md).

## Contract

- __constructor(token:Address,oracle:Address) native test XLM SAC & Reflector exchanges Testnet
- count()->u32
- create(resolver:Address,question:String,opens:u64,closes:u64,deadline:u64)->u32 manual, resolver auth, question 1..180 bytes, now < opens < closes < deadline <= now + 90 days.
- create_round(asset:Symbol,opens:u64)->u32 asset XLM/BTC, future 900s boundary. Must seed before opens. closes=opens+900,deadline=closes+1800.
- round_id(asset:Symbol,opens:u64)->u32 or 0
- start_round(id:u32)->i128 permissionless opening price, t to t+300 exact boundary Reflector
- settle(id:u32)->i128 permissionless closing price same rule, YES if close >= open else NO
- resolve(id:u32,yes:bool) manual only signed by resolver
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

- Market {token,resolver:Address,question:String,public:bool,opens,closes,deadline:u64,result:u32 (0 pending,1 YES,2 NO; timeout inferred result==0 and now>=deadline),asset:Symbol (MANUAL,XLM,BTC),open_price,close_price,seeded,reserve,paid,yes_face,no_face,yes_units,no_units,vault,vault_total:i128}. reserve excludes vault and escrow. vault is cash left after sales and before any underwriter redemptions. vault_total is total capital underwritten.
- Position {yes_face,no_face,if_yes,if_no,deposited,seeded,paid,initial_yes,initial_no,vault:i128,claimed:bool}. deposited excludes LP. if_yes,if_no include LP. initial_* is basis remaining after transfers and releases. paid = claimed amount.
- Release {eligible:bool,amount,cost,yes_face,no_face,refund:i128}. yes_face/no_face are predicted remaining trader amounts. refund excludes LP. cash recovered amount, total payout rights consumed amount + cost.
- Action {recipient:Address,yes:bool,amount:i128,executed:bool}
