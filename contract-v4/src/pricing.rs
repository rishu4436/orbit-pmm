// V4 prices in stroops and basis points. The LP fee balance is already in
// reserve. Exclude it from both risk legs so it cannot be issued twice.
use super::*;

pub(super) const BP: i128 = 10_000;
pub(super) fn cutoff(m: &Market) -> u64 {
    m.closes - min(60, (m.closes - m.opens) / 20)
}

pub(super) fn odds(m: &Market) -> i128 {
    let a = risk(m, true);
    let b = risk(m, false);
    if a + b == 0 {
        BP / 2
    } else {
        b * BP / (a + b)
    }
}
fn late(m: &Market, now: u64) -> i128 {
    let window = ((m.closes - m.opens) / 4).clamp(1, 3600);
    BP * i128::from(window.saturating_sub(m.closes.saturating_sub(now))) / i128::from(window)
}
// Shock memory fades over 15 minutes. Tiny follow-up trades cannot reset it.
fn shock(m: &Market, now: u64) -> i128 {
    m.shock * i128::from(900u64.saturating_sub(now.saturating_sub(m.updated))) / 900
}

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub fee_bps: u32,
    pub max_order: i128,
    pub wallet_limit: i128,
    pub closes_at: u64,
    pub shock_bps: u32,
    pub late_bps: u32,
}

pub(super) fn terms(m: &Market, now: u64, yes: bool, held: i128) -> Terms {
    let move_bps = shock(m, now);
    let end = late(m, now);
    let imbalance = (2 * odds(m) - BP).abs();
    let fee = 300 + imbalance * 400 / BP + min(300, move_bps / 4) + end * 800 / BP;
    // Fixed seed anchor prevents traders growing their own limits with deposits.
    let scale = BP - end * 7 / 10 - min(1500, move_bps / 2);
    let wallet_limit = m.seeded * scale / BP;
    let depth = min(m.seeded, risk(m, yes));
    let max_order = if now >= cutoff(m) {
        0
    } else {
        min(
            CAP - m.reserve,
            min((wallet_limit - held).max(0), depth * scale / (2 * BP)),
        )
    };
    Terms {
        fee_bps: fee as u32,
        max_order,
        wallet_limit,
        closes_at: cutoff(m),
        shock_bps: move_bps as u32,
        late_bps: end as u32,
    }
}

pub(super) fn observe(m: &mut Market, prior: i128, now: u64) {
    m.shock = shock(m, now).max((odds(m) - prior).abs());
    m.updated = now;
}

#[contracttype]
#[derive(Clone)]
pub struct Offer {
    pub discount_bps: u32,
    pub price: i128,
    pub covered: i128,
    pub required: i128,
}

// Value only claims that the vault would hold after the sale. Include the
// refundable basis as a third outcome. Inventory relief earns a tighter bid.
pub(super) fn offer(m: &Market, v: &Holding, sold: &Holding, now: u64) -> Offer {
    let old = position(m, v);
    let mut next = v.clone();
    next.y += sold.y;
    next.n += sold.n;
    next.deposited += sold.deposited;
    let held = position(m, &next);
    let directional = |p: &Position| (p.yes_face - p.no_face).abs();
    let skew = directional(&held);
    let premium = if skew > directional(&old) {
        min(2500, skew * 2500 / m.vault_total.max(1))
    } else {
        0
    };
    let discount = 800 + premium + min(700, shock(m, now) / 2) + late(m, now) * 2000 / BP;
    let p = position(m, sold);
    let a = risk(m, true);
    let b = risk(m, false);
    let mark = (p.yes_face * b + p.no_face * a) / (a + b).max(1);
    let price = min(mark, p.deposited) * (BP - discount) / BP;
    let required = ceil(m.vault_total * i128::from(m.floor_bps), BP);
    let covered = m.vault + min(next.deposited, min(held.if_yes, held.if_no));
    let allowed = now < cutoff(m) && price <= m.vault && covered - price >= required;
    Offer {
        discount_bps: discount as u32,
        price: if allowed { price } else { 0 },
        covered,
        required,
    }
}

#[contracttype]
#[derive(Clone)]
pub struct Entry {
    pub terms: Terms,
    pub fee: i128,
    pub credit: i128,
    pub payout: i128,
}

#[contractimpl]
impl Orbit {
    pub fn quote_for(
        env: Env,
        id: u32,
        user: Address,
        yes: bool,
        amount: i128,
    ) -> Result<Entry, Error> {
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        let now = env.ledger().timestamp();
        let mut h = get(&env, &account(id, &user));
        let terms = terms(&m, now, yes, h.deposited);
        let payout = purchase(&mut m, &mut h, yes, amount, now)?;
        Ok(Entry {
            terms,
            fee: m.last_fee,
            credit: m.last_credit,
            payout,
        })
    }

    pub fn terms(env: Env, id: u32, user: Address, yes: bool) -> Result<Terms, Error> {
        let m = market(&env, id)?;
        Ok(terms(
            &m,
            env.ledger().timestamp(),
            yes,
            get(&env, &account(id, &user)).deposited,
        ))
    }
    pub fn exit_offer(env: Env, id: u32, user: Address, bps: u32) -> Result<Offer, Error> {
        let m = market(&env, id)?;
        trading(&env, &m)?;
        let h = get(&env, &account(id, &user));
        let sold = advanced::fraction(&h, bps)?;
        Ok(offer(
            &m,
            &get(&env, &Key::Vault(id)),
            &sold,
            env.ledger().timestamp(),
        ))
    }
}
