//! Orbit PMM. Each side is a pool of conditional claims. Issuance rounds
//! down and retirement rounds up, protecting *other* holders' payout floors.
#![no_std]
use core::cmp::min;
use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    symbol_short, token, Address, Env, String, Symbol,
};

const CAP: i128 = 100_000_000_000_000; // 10 million test XLM
const SHARE: i128 = 10_000_000;

#[contracttype]
#[derive(Clone)]
pub struct Market {
    pub token: Address,
    pub resolver: Address,
    pub question: String,
    pub public: bool,
    pub opens: u64,
    pub closes: u64,
    pub deadline: u64,
    pub result: u32,
    pub asset: Symbol,
    pub open_price: i128,
    pub close_price: i128,
    pub seeded: i128,
    pub reserve: i128,
    pub paid: i128,
    pub yes_face: i128,
    pub no_face: i128,
    pub yes_units: i128,
    pub no_units: i128,
    pub vault: i128,
    pub vault_total: i128,
}
#[contracttype]
#[derive(Clone, Default)]
struct Holding {
    y: i128,
    n: i128,
    initial_yes: i128,
    initial_no: i128,
    deposited: i128,
    seeded: i128,
    paid: i128,
    vault: i128,
    claimed: bool,
}
#[contracttype]
#[derive(Clone)]
pub struct Position {
    pub yes_face: i128,
    pub no_face: i128,
    pub if_yes: i128,
    pub if_no: i128,
    pub deposited: i128,
    pub seeded: i128,
    pub paid: i128,
    pub initial_yes: i128,
    pub initial_no: i128,
    pub vault: i128,
    pub claimed: bool,
}
#[contracttype]
#[derive(Clone)]
pub struct Release {
    pub eligible: bool,
    pub amount: i128,
    pub cost: i128,
    pub yes_face: i128,
    pub no_face: i128,
    pub refund: i128,
}
#[contracttype]
#[derive(Clone)]
pub struct Action {
    pub recipient: Address,
    pub yes: bool,
    pub amount: i128,
    pub executed: bool,
}
#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Count,
    Market(u32),
    Account(u32, Address),
    Vault(u32),
    Action(u32, Address),
    Round(Symbol, u64),
}

#[contractevent(topics=["activity"])]
pub struct Activity {
    #[topic]
    pub id: u32,
    #[topic]
    pub user: Address,
    pub action: Symbol,
    pub yes: bool,
    pub amount: i128,
    pub face: i128,
    pub reserve: i128,
    pub yes_face: i128,
    pub no_face: i128,
}
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    Missing = 1,
    InvalidSchedule = 2,
    InvalidQuestion = 3,
    InvalidAsset = 4,
    SeedClosed = 5,
    NotTrading = 6,
    Unseeded = 7,
    InvalidAmount = 8,
    MarketCap = 9,
    Slippage = 10,
    NotResolvable = 11,
    NotFinal = 12,
    AlreadyClaimed = 13,
    NoPayout = 14,
    Insolvent = 15,
    TooSmall = 16,
    Ineligible = 17,
    NoBid = 18,
    VaultClosed = 19,
    AlreadyPledged = 20,
    StalePrice = 21,
    AlreadyCreated = 22,
    InvalidAddress = 23,
}

#[contracttype]
#[derive(Clone)]
pub enum Asset {
    Other(Symbol),
    Stellar(Address),
}
#[contracttype]
#[derive(Clone)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}
#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
}

#[contract]
pub struct Orbit;
fn config(e: &Env) -> (Address, Address) {
    e.storage().instance().get(&Key::Config).unwrap()
}
fn market(e: &Env, id: u32) -> Result<Market, Error> {
    e.storage()
        .persistent()
        .get(&Key::Market(id))
        .ok_or(Error::Missing)
}
fn account(id: u32, u: &Address) -> Key {
    Key::Account(id, u.clone())
}
fn get(e: &Env, k: &Key) -> Holding {
    e.storage().persistent().get(k).unwrap_or_default()
}
fn put(e: &Env, k: &Key, h: &Holding) {
    e.storage().persistent().set(k, h)
}
fn save(e: &Env, id: u32, m: &Market) -> Result<(), Error> {
    if m.yes_face + m.seeded / 2 > m.reserve
        || m.no_face + m.seeded / 2 > m.reserve
        || m.paid > m.reserve
        || m.vault < 0
    {
        return Err(Error::Insolvent);
    }
    e.storage().persistent().set(&Key::Market(id), m);
    Ok(())
}
fn activity(e: &Env, id: u32, user: &Address, action: Symbol, yes: bool, amount: i128, face: i128) {
    let m = market(e, id).unwrap();
    Activity {
        id,
        user: user.clone(),
        action,
        yes,
        amount,
        face,
        reserve: m.reserve,
        yes_face: m.yes_face,
        no_face: m.no_face,
    }
    .publish(e);
}
fn valid(amount: i128) -> Result<(), Error> {
    if !(1..=CAP).contains(&amount) {
        return Err(Error::InvalidAmount);
    }
    Ok(())
}
fn pay(e: &Env, m: &Market, user: &Address, amt: i128, inbound: bool) -> Result<(), Error> {
    if amt <= 0 || (inbound && amt > CAP) {
        return Err(Error::InvalidAmount);
    }
    let vault = e.current_contract_address();
    if user == &vault {
        return Err(Error::InvalidAddress);
    }
    let (from, to) = if inbound {
        (user, &vault)
    } else {
        (&vault, user)
    };
    token::Client::new(e, &m.token).transfer(from, to, &amt);
    Ok(())
}
fn manual(m: &Market) -> bool {
    m.asset == symbol_short!("MANUAL")
}
fn trading(e: &Env, m: &Market) -> Result<(), Error> {
    let now = e.ledger().timestamp();
    if now < m.opens || now >= m.closes || (!manual(m) && m.open_price == 0) {
        return Err(Error::NotTrading);
    }
    if m.seeded < 2 {
        return Err(Error::Unseeded);
    }
    Ok(())
}
fn value(held: i128, face: i128, units: i128) -> i128 {
    if units == 0 {
        0
    } else {
        held * face / units
    }
}
fn position(m: &Market, p: &Holding) -> Position {
    let y = value(p.y, m.yes_face, m.yes_units);
    let n = value(p.n, m.no_face, m.no_units);
    Position {
        yes_face: y,
        no_face: n,
        if_yes: y + value(p.seeded, m.reserve - m.yes_face, m.seeded),
        if_no: n + value(p.seeded, m.reserve - m.no_face, m.seeded),
        deposited: p.deposited,
        seeded: p.seeded,
        paid: p.paid,
        initial_yes: p.initial_yes,
        initial_no: p.initial_no,
        vault: p.vault,
        claimed: p.claimed,
    }
}
fn payout(e: &Env, m: &Market, p: &Holding) -> Result<i128, Error> {
    let pos = position(m, p);
    match m.result {
        1 => Ok(pos.if_yes),
        2 => Ok(pos.if_no),
        _ if e.ledger().timestamp() >= m.deadline => Ok(p.deposited + p.seeded),
        _ => Err(Error::NotFinal),
    }
}
fn risk(m: &Market, yes: bool) -> i128 {
    m.reserve - m.seeded / 2 - if yes { m.yes_face } else { m.no_face }
}

// Reserve half the opening capital in each outcome. The other half is
// available to price orders. Existing positions share 5% of opposing flow
// with the opening liquidity, weighted by pre-order conditional value.
fn purchase(m: &mut Market, p: &mut Holding, yes: bool, amount: i128) -> Result<i128, Error> {
    valid(amount)?;
    if m.reserve + amount > CAP {
        return Err(Error::MarketCap);
    }
    let a = risk(m, yes);
    let b = risk(m, !yes);
    let fee = amount / 20;
    let net = amount - fee;
    let face = amount + a * net / (b + net);
    let (total, units, opp, held, initial) = if yes {
        (
            &mut m.yes_face,
            &mut m.yes_units,
            &mut m.no_face,
            &mut p.y,
            &mut p.initial_yes,
        )
    } else {
        (
            &mut m.no_face,
            &mut m.no_units,
            &mut m.yes_face,
            &mut p.n,
            &mut p.initial_no,
        )
    };
    let minted = if *total == 0 {
        face * SHARE
    } else {
        face * *units / *total
    };
    if minted == 0 {
        return Err(Error::TooSmall);
    }
    *opp += fee * *opp / (*opp + m.seeded / 2);
    *total += face;
    *units += minted;
    *held += minted;
    let floor = value(minted, *total, *units);
    if floor == 0 {
        return Err(Error::TooSmall);
    }
    *initial += floor;
    m.reserve += amount;
    p.deposited += amount;
    Ok(floor)
}
fn ceil(a: i128, b: i128) -> i128 {
    (a + b - 1) / b
}
fn retire(
    total: &mut i128,
    units: &mut i128,
    held: &mut i128,
    basis: &mut i128,
    amount: i128,
) -> Result<(), Error> {
    if *total <= 0 || *held <= 0 {
        return Err(Error::Ineligible);
    }
    let burn = ceil(amount * *units, *total);
    if burn > *held {
        return Err(Error::Ineligible);
    }
    *basis = *basis * (*held - burn) / *held;
    *held -= burn;
    *units -= burn;
    *total -= amount;
    if *units == 0 {
        *total = 0
    }
    Ok(())
}
// Cover any shortfall on the smaller leg by an internal purchase. Only the
// gain over that purchase's cost can fund the shortfall. Retire both legs,
// including the internally financed hedge, before paying a single stroop.
fn release(m: &mut Market, p: &mut Holding, amount: i128) -> Result<i128, Error> {
    valid(amount)?;
    if amount > p.deposited {
        return Err(Error::Ineligible);
    }
    let pos = position(m, p);
    let short = pos.yes_face < pos.no_face;
    let mut gap = amount - min(pos.yes_face, pos.no_face);
    let mut cost = 0;
    if gap > 0 {
        if (if short { m.yes_face } else { m.no_face }) > 0 {
            gap += 2;
        }
        let a = risk(m, short);
        let b = risk(m, !short);
        if a <= gap {
            return Err(Error::Ineligible);
        }
        let need = ceil(gap * b, a - gap);
        if need > CAP {
            return Err(Error::Ineligible);
        }
        cost = ceil(need * 20, 19);
        purchase(m, p, short, cost)?;
    }
    let remove = amount + cost;
    retire(
        &mut m.yes_face,
        &mut m.yes_units,
        &mut p.y,
        &mut p.initial_yes,
        remove,
    )?;
    retire(
        &mut m.no_face,
        &mut m.no_units,
        &mut p.n,
        &mut p.initial_no,
        remove,
    )?;
    p.deposited -= remove;
    m.reserve -= remove;
    Ok(cost)
}
fn bid(m: &Market, h: &Holding) -> i128 {
    let p = position(m, h);
    let a = risk(m, true);
    let b = risk(m, false);
    if a + b == 0 {
        return 0;
    }
    let mark = (p.yes_face * b + p.no_face * a) / (a + b);
    let price = min(mark, p.deposited) * 9 / 10;
    if price > m.vault {
        0
    } else {
        price
    }
}
fn add_market(
    e: &Env,
    resolver: Address,
    question: String,
    asset: Symbol,
    opens: u64,
    closes: u64,
    deadline: u64,
) -> Result<u32, Error> {
    let now = e.ledger().timestamp();
    if !(now < opens && opens < closes && closes < deadline && deadline <= now + 90 * 86400) {
        return Err(Error::InvalidSchedule);
    }
    if !(1..=180).contains(&question.len()) {
        return Err(Error::InvalidQuestion);
    }
    let id = Orbit::count(e.clone()) + 1;
    let m = Market {
        resolver: resolver.clone(),
        question,
        public: asset == symbol_short!("MANUAL"),
        token: config(e).0,
        opens,
        closes,
        deadline,
        result: 0,
        asset,
        open_price: 0,
        close_price: 0,
        seeded: 0,
        reserve: 0,
        paid: 0,
        yes_face: 0,
        no_face: 0,
        yes_units: 0,
        no_units: 0,
        vault: 0,
        vault_total: 0,
    };
    e.storage().instance().set(&Key::Count, &id);
    save(e, id, &m)?;
    activity(e, id, &resolver, symbol_short!("create"), false, 0, 0);
    Ok(id)
}
fn read_price(e: &Env, m: &Market, t: u64) -> Result<i128, Error> {
    let now = e.ledger().timestamp();
    if manual(m) || now < t || now > t + 300 {
        return Err(Error::StalePrice);
    }
    let data = OracleClient::new(e, &m.resolver)
        .price(&Asset::Other(m.asset.clone()), &t)
        .ok_or(Error::StalePrice)?;
    if data.timestamp != t || data.price <= 0 {
        return Err(Error::StalePrice);
    }
    Ok(data.price)
}

#[contractimpl]
impl Orbit {
    pub fn __constructor(env: Env, token: Address, oracle: Address) {
        env.storage().instance().set(&Key::Config, &(token, oracle))
    }
    pub fn count(env: Env) -> u32 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }
    pub fn create(
        env: Env,
        resolver: Address,
        question: String,
        opens: u64,
        closes: u64,
        deadline: u64,
    ) -> Result<u32, Error> {
        resolver.require_auth();
        add_market(
            &env,
            resolver,
            question,
            symbol_short!("MANUAL"),
            opens,
            closes,
            deadline,
        )
    }
    pub fn create_round(env: Env, asset: Symbol, opens: u64) -> Result<u32, Error> {
        if opens % 900 != 0 || opens > env.ledger().timestamp() + 90 * 86400 {
            return Err(Error::InvalidSchedule);
        }
        let q = if asset == symbol_short!("XLM") {
            "Will XLM finish at or above its opening price?"
        } else if asset == symbol_short!("BTC") {
            "Will BTC finish at or above its opening price?"
        } else {
            return Err(Error::InvalidAsset);
        };
        let key = Key::Round(asset.clone(), opens);
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyCreated);
        }
        let id = add_market(
            &env,
            config(&env).1,
            String::from_str(&env, q),
            asset,
            opens,
            opens + 900,
            opens + 2700,
        )?;
        env.storage().persistent().set(&key, &id);
        Ok(id)
    }
    pub fn round_id(env: Env, asset: Symbol, opens: u64) -> u32 {
        env.storage()
            .persistent()
            .get(&Key::Round(asset, opens))
            .unwrap_or(0)
    }
    pub fn start_round(env: Env, id: u32) -> Result<i128, Error> {
        let mut m = market(&env, id)?;
        if m.open_price != 0 {
            return Err(Error::AlreadyCreated);
        }
        m.open_price = read_price(&env, &m, m.opens)?;
        save(&env, id, &m)?;
        activity(
            &env,
            id,
            &m.resolver,
            symbol_short!("start"),
            false,
            0,
            m.open_price,
        );
        Ok(m.open_price)
    }
    pub fn settle(env: Env, id: u32) -> Result<i128, Error> {
        let mut m = market(&env, id)?;
        if m.open_price == 0 || m.result != 0 {
            return Err(Error::NotResolvable);
        }
        m.close_price = read_price(&env, &m, m.closes)?;
        let yes = m.close_price >= m.open_price;
        m.result = if yes { 1 } else { 2 };
        save(&env, id, &m)?;
        activity(
            &env,
            id,
            &m.resolver,
            symbol_short!("settle"),
            yes,
            0,
            m.close_price,
        );
        Ok(m.close_price)
    }
    pub fn resolve(env: Env, id: u32, yes: bool) -> Result<(), Error> {
        let mut m = market(&env, id)?;
        let now = env.ledger().timestamp();
        if !manual(&m) || now < m.closes || now >= m.deadline || m.result != 0 {
            return Err(Error::NotResolvable);
        }
        m.resolver.require_auth();
        m.result = if yes { 1 } else { 2 };
        save(&env, id, &m)?;
        activity(&env, id, &m.resolver, symbol_short!("resolve"), yes, 0, 0);
        Ok(())
    }
    pub fn market(env: Env, id: u32) -> Result<Market, Error> {
        market(&env, id)
    }
    pub fn position(env: Env, id: u32, user: Address) -> Result<Position, Error> {
        Ok(position(
            &market(&env, id)?,
            &get(&env, &account(id, &user)),
        ))
    }
    pub fn seed(env: Env, id: u32, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        let mut m = market(&env, id)?;
        if env.ledger().timestamp() >= m.opens {
            return Err(Error::SeedClosed);
        }
        valid(amount)?;
        if m.reserve + amount > CAP {
            return Err(Error::MarketCap);
        }
        let key = account(id, &user);
        let mut p = get(&env, &key);
        p.seeded += amount;
        m.seeded += amount;
        m.reserve += amount;
        pay(&env, &m, &user, amount, true)?;
        put(&env, &key, &p);
        save(&env, id, &m)?;
        activity(&env, id, &user, symbol_short!("seed"), false, amount, 0);
        Ok(())
    }
    pub fn quote(env: Env, id: u32, yes: bool, amount: i128) -> Result<i128, Error> {
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        purchase(&mut m, &mut Holding::default(), yes, amount)
    }
    pub fn buy(
        env: Env,
        id: u32,
        user: Address,
        yes: bool,
        amount: i128,
        min_face: i128,
    ) -> Result<i128, Error> {
        user.require_auth();
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        let key = account(id, &user);
        let mut p = get(&env, &key);
        let face = purchase(&mut m, &mut p, yes, amount)?;
        if face < min_face {
            return Err(Error::Slippage);
        }
        pay(&env, &m, &user, amount, true)?;
        put(&env, &key, &p);
        save(&env, id, &m)?;
        activity(&env, id, &user, symbol_short!("buy"), yes, amount, face);
        Ok(face)
    }
    pub fn claim(env: Env, id: u32, user: Address) -> Result<i128, Error> {
        let mut m = market(&env, id)?;
        let key = account(id, &user);
        let mut p = get(&env, &key);
        if p.claimed {
            return Err(Error::AlreadyClaimed);
        }
        let amt = payout(&env, &m, &p)?;
        if amt == 0 {
            return Err(Error::NoPayout);
        }
        m.paid += amt;
        p.claimed = true;
        p.paid = amt;
        put(&env, &key, &p);
        save(&env, id, &m)?;
        pay(&env, &m, &user, amt, false)?;
        activity(
            &env,
            id,
            &user,
            symbol_short!("claim"),
            m.result == 1,
            amt,
            0,
        );
        Ok(amt)
    }
    pub fn preview(env: Env, id: u32, user: Address, amount: i128) -> Result<Release, Error> {
        let mut m = market(&env, id)?;
        let mut p = get(&env, &account(id, &user));
        let a = if amount == 0 { p.deposited } else { amount };
        let old = position(&m, &p);
        match trading(&env, &m).and_then(|_| release(&mut m, &mut p, a)) {
            Ok(cost) => {
                let pos = position(&m, &p);
                Ok(Release {
                    eligible: true,
                    cost,
                    amount: a,
                    yes_face: pos.yes_face,
                    no_face: pos.no_face,
                    refund: p.deposited,
                })
            }
            Err(_) => Ok(Release {
                eligible: false,
                cost: 0,
                amount: a,
                yes_face: old.yes_face,
                no_face: old.no_face,
                refund: old.deposited,
            }),
        }
    }
    pub fn take_back(
        env: Env,
        id: u32,
        user: Address,
        amount: i128,
        max_cost: i128,
    ) -> Result<i128, Error> {
        user.require_auth();
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        let key = account(id, &user);
        let mut p = get(&env, &key);
        let cost = release(&mut m, &mut p, amount)?;
        if cost > max_cost {
            return Err(Error::Slippage);
        }
        put(&env, &key, &p);
        save(&env, id, &m)?;
        pay(&env, &m, &user, amount, false)?;
        activity(
            &env,
            id,
            &user,
            symbol_short!("take_back"),
            false,
            amount,
            cost,
        );
        Ok(amount)
    }
    pub fn reuse(
        env: Env,
        id: u32,
        user: Address,
        amount: i128,
        max_cost: i128,
        dest: u32,
        yes: bool,
        stake: i128,
        min_face: i128,
    ) -> Result<i128, Error> {
        user.require_auth();
        route(
            &env, id, &user, amount, max_cost, dest, yes, stake, min_face,
        )
    }
    pub fn switch_side(
        env: Env,
        id: u32,
        user: Address,
        amount: i128,
        max_cost: i128,
        yes: bool,
        min_face: i128,
    ) -> Result<i128, Error> {
        user.require_auth();
        route(&env, id, &user, amount, max_cost, id, yes, amount, min_face)
    }
    pub fn fund_vault(env: Env, id: u32, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        let mut m = market(&env, id)?;
        valid(amount)?;
        if m.vault < m.vault_total || env.ledger().timestamp() >= m.closes {
            return Err(Error::VaultClosed);
        }
        if m.vault_total + amount > CAP {
            return Err(Error::MarketCap);
        }
        let key = account(id, &user);
        let mut p = get(&env, &key);
        p.vault += amount;
        m.vault += amount;
        m.vault_total += amount;
        pay(&env, &m, &user, amount, true)?;
        put(&env, &key, &p);
        save(&env, id, &m)?;
        activity(&env, id, &user, symbol_short!("fund"), false, amount, 0);
        Ok(())
    }
    pub fn cash_quote(env: Env, id: u32, user: Address) -> Result<i128, Error> {
        let m = market(&env, id)?;
        if trading(&env, &m).is_err() {
            return Ok(0);
        }
        Ok(bid(&m, &get(&env, &account(id, &user))))
    }
    pub fn cashout(env: Env, id: u32, user: Address, minimum: i128) -> Result<i128, Error> {
        user.require_auth();
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        let key = account(id, &user);
        let mut p = get(&env, &key);
        let price = bid(&m, &p);
        if price == 0 {
            return Err(Error::NoBid);
        }
        if price < minimum {
            return Err(Error::Slippage);
        }
        let vk = Key::Vault(id);
        let mut v = get(&env, &vk);
        v.y += p.y;
        v.n += p.n;
        v.deposited += p.deposited;
        p.deposited = 0;
        p.y = 0;
        p.n = 0;
        p.initial_yes = 0;
        p.initial_no = 0;
        m.vault -= price;
        put(&env, &key, &p);
        put(&env, &vk, &v);
        save(&env, id, &m)?;
        pay(&env, &m, &user, price, false)?;
        activity(&env, id, &user, symbol_short!("cashout"), false, price, 0);
        Ok(price)
    }
    pub fn collect(env: Env, id: u32, user: Address) -> Result<i128, Error> {
        let mut m = market(&env, id)?;
        let key = account(id, &user);
        let mut p = get(&env, &key);
        if p.vault == 0 {
            return Err(Error::NoPayout);
        }
        let v = get(&env, &Key::Vault(id));
        let gain = value(p.vault, payout(&env, &m, &v)?, m.vault_total);
        let principal = value(p.vault, m.vault, m.vault_total);
        m.paid += gain;
        p.vault = 0;
        let amt = principal + gain;
        put(&env, &key, &p);
        save(&env, id, &m)?;
        if amt > 0 {
            pay(&env, &m, &user, amt, false)?
        }
        activity(
            &env,
            id,
            &user,
            symbol_short!("collect"),
            m.result == 1,
            amt,
            0,
        );
        Ok(amt)
    }
    pub fn action(env: Env, id: u32, user: Address) -> Option<Action> {
        env.storage().persistent().get(&Key::Action(id, user))
    }
    pub fn pledge(
        env: Env,
        id: u32,
        user: Address,
        yes: bool,
        recipient: Address,
        amount: i128,
    ) -> Result<(), Error> {
        user.require_auth();
        let m = market(&env, id)?;
        if env.ledger().timestamp() >= m.closes {
            return Err(Error::NotTrading);
        }
        if recipient == env.current_contract_address() {
            return Err(Error::InvalidAddress);
        }
        let key = Key::Action(id, user.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyPledged);
        }
        pay(&env, &m, &user, amount, true)?;
        env.storage().persistent().set(
            &key,
            &Action {
                yes,
                amount,
                recipient,
                executed: false,
            },
        );
        activity(&env, id, &user, symbol_short!("pledge"), yes, amount, 0);
        Ok(())
    }
    pub fn execute(env: Env, id: u32, user: Address) -> Result<i128, Error> {
        let m = market(&env, id)?;
        let key = Key::Action(id, user.clone());
        let mut a: Action = env.storage().persistent().get(&key).ok_or(Error::Missing)?;
        if a.executed {
            return Err(Error::AlreadyClaimed);
        }
        if m.result == 0 && env.ledger().timestamp() < m.deadline {
            return Err(Error::NotFinal);
        }
        let target = if m.result != 0 && (m.result == 1) == a.yes {
            &a.recipient
        } else {
            &user
        };
        a.executed = true;
        env.storage().persistent().set(&key, &a);
        pay(&env, &m, target, a.amount, false)?;
        activity(
            &env,
            id,
            &user,
            symbol_short!("execute"),
            a.yes,
            a.amount,
            0,
        );
        Ok(a.amount)
    }
}

fn route(
    e: &Env,
    id: u32,
    user: &Address,
    amount: i128,
    max_cost: i128,
    dest: u32,
    yes: bool,
    stake: i128,
    min_face: i128,
) -> Result<i128, Error> {
    if stake > amount {
        return Err(Error::InvalidAmount);
    }
    let mut m = market(e, id)?;
    trading(e, &m)?;
    let key = account(id, user);
    let mut p = get(e, &key);
    let cost = release(&mut m, &mut p, amount)?;
    if cost > max_cost {
        return Err(Error::Slippage);
    }
    put(e, &key, &p);
    save(e, id, &m)?;
    activity(e, id, user, symbol_short!("take_back"), false, amount, cost);
    let mut next = market(e, dest)?;
    trading(e, &next)?;
    let k2 = account(dest, user);
    let mut h = get(e, &k2);
    let face = purchase(&mut next, &mut h, yes, stake)?;
    if face < min_face {
        return Err(Error::Slippage);
    }
    put(e, &k2, &h);
    save(e, dest, &next)?;
    if amount > stake {
        pay(e, &m, user, amount - stake, false)?
    }
    activity(
        e,
        dest,
        user,
        if dest == id {
            symbol_short!("switch")
        } else {
            symbol_short!("reuse")
        },
        yes,
        stake,
        face,
    );
    Ok(face)
}

#[cfg(test)]
mod tests;
