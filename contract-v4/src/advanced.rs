//! Reviewed markets, orders and vault sales for Orbit v4.
use super::*;
use soroban_sdk::Vec;

#[contracttype]
#[derive(Clone)]
pub struct Review {
    pub first: u32,
    pub count: u32,
    pub source: String,
    pub rules: String,
    pub arbiter: Address,
    pub window: u64,
    pub choice: u32,
    pub evidence: String,
    pub until: u64,
    pub challenger: Option<Address>,
    pub objection: String,
    pub ruling: String,
}

#[contracttype]
#[derive(Clone)]
pub struct Order {
    pub user: Address,
    pub yes: bool,
    pub amount: i128,
    pub min_face: i128,
    pub expires: u64,
    pub status: u32,
}

#[contractevent(topics = ["order"])]
pub struct OrderEvent {
    #[topic]
    pub id: u32,
    #[topic]
    pub user: Address,
    pub num: u32,
    pub status: u32,
}

#[contractevent(topics = ["review"])]
pub struct ReviewEvent {
    #[topic]
    pub id: u32,
    #[topic]
    pub user: Address,
    pub action: Symbol,
    pub choice: u32,
}

#[contractevent(topics = ["comment"])]
pub struct Comment {
    #[topic]
    pub id: u32,
    #[topic]
    pub user: Address,
    pub text: String,
}

fn text(value: &String, max: u32) -> Result<(), Error> {
    if value.len() == 0 || value.len() > max {
        return Err(Error::InvalidText);
    }
    let mut data = [0u8; 512];
    let slice = &mut data[..value.len() as usize];
    value.copy_into_slice(slice);
    if !slice.iter().any(|b| *b > b' ') {
        return Err(Error::InvalidText);
    }
    Ok(())
}

fn record(e: &Env, r: &Review, user: Address, action: Symbol) {
    e.storage().persistent().set(&Key::Review(r.first), r);
    ReviewEvent {
        id: r.first,
        user,
        action,
        choice: r.choice,
    }
    .publish(e);
}

fn pending(e: &Env, id: u32) -> Result<(Review, Market, u64), Error> {
    let r = Orbit::review(e.clone(), id).ok_or(Error::Missing)?;
    let m = market(e, r.first)?;
    let now = e.ledger().timestamp();
    if now < m.closes || now >= m.deadline || m.result != 0 {
        return Err(Error::ReviewClosed);
    }
    Ok((r, m, now))
}

fn valid_choice(r: &Review, choice: u32) -> Result<(), Error> {
    if choice > r.count.max(2) {
        return Err(Error::InvalidChoice);
    }
    Ok(())
}

// One action finalizes the entire group. A choice of zero voids every market.
// Single binary choices are 1=YES, 2=NO. Otherwise choice is a 1-based leg.
fn finish(e: &Env, r: &Review, signer: &Address) -> Result<(), Error> {
    for i in 0..r.count {
        let id = r.first + i;
        let mut m = market(e, id)?;
        if m.result != 0 {
            return Err(Error::ReviewClosed);
        }
        m.result = if r.choice == 0 {
            3
        } else if r.choice == i + 1 {
            1
        } else {
            2
        };
        save(e, id, &m)?;
        let action = if m.result == 3 {
            symbol_short!("invalid")
        } else {
            symbol_short!("resolve")
        };
        activity(e, id, signer, action, m.result == 1, 0, 0);
    }
    Ok(())
}

fn interval_key(asset: Symbol, opens: u64, seconds: u64) -> Key {
    if seconds == 900 {
        Key::Round(asset, opens)
    } else {
        Key::Interval(asset, opens, seconds)
    }
}

fn open_order(e: &Env, id: u32, num: u32) -> Result<Order, Error> {
    let o = Orbit::order(e.clone(), id, num).ok_or(Error::Missing)?;
    if o.status != 0 {
        return Err(Error::OrderClosed);
    }
    Ok(o)
}

fn store_order(e: &Env, id: u32, num: u32, o: Order) {
    e.storage().persistent().set(&Key::Order(id, num), &o);
    OrderEvent {
        id,
        user: o.user,
        num,
        status: o.status,
    }
    .publish(e);
}

pub(super) fn fraction(p: &Holding, bps: u32) -> Result<Holding, Error> {
    if !(1..=10_000).contains(&bps) {
        return Err(Error::InvalidAmount);
    }
    let part = |x: i128| x * i128::from(bps) / 10_000;
    Ok(Holding {
        y: part(p.y),
        n: part(p.n),
        deposited: part(p.deposited),
        initial_yes: part(p.initial_yes),
        initial_no: part(p.initial_no),
        ..Holding::default()
    })
}

#[contractimpl]
impl Orbit {
    pub fn create_reviewed(
        env: Env,
        resolver: Address,
        questions: Vec<String>,
        source: String,
        rules: String,
        arbiter: Address,
        window: u64,
        opens: u64,
        closes: u64,
        deadline: u64,
    ) -> Result<u32, Error> {
        let count = questions.len();
        if !(1..=6).contains(&count) {
            return Err(Error::InvalidQuestion);
        }
        if resolver == arbiter
            || resolver == env.current_contract_address()
            || arbiter == env.current_contract_address()
        {
            return Err(Error::InvalidAddress);
        }
        if window < 60 || window >= deadline.saturating_sub(closes) {
            return Err(Error::InvalidSchedule);
        }
        text(&source, 256)?;
        text(&rules, 512)?;
        resolver.require_auth();
        let first = Self::count(env.clone()) + 1;
        for i in 0..count {
            let q = questions.get_unchecked(i);
            text(&q, 180)?;
            for j in 0..i {
                if q == questions.get_unchecked(j) {
                    return Err(Error::InvalidQuestion);
                }
            }
            let id = add_market(
                &env,
                resolver.clone(),
                q,
                symbol_short!("MANUAL"),
                opens,
                closes,
                deadline,
            )?;
            env.storage().persistent().set(&Key::Group(id), &first);
        }
        let empty = String::from_str(&env, "");
        let review = Review {
            first,
            count,
            source,
            rules,
            arbiter,
            window,
            choice: 0,
            evidence: empty.clone(),
            until: 0,
            challenger: None,
            objection: empty.clone(),
            ruling: empty,
        };
        env.storage().persistent().set(&Key::Review(first), &review);
        Ok(first)
    }

    pub fn review(env: Env, id: u32) -> Option<Review> {
        let first = env.storage().persistent().get(&Key::Group(id))?;
        env.storage().persistent().get(&Key::Review(first))
    }

    pub fn propose(env: Env, id: u32, choice: u32, evidence: String) -> Result<(), Error> {
        let (mut r, m, now) = pending(&env, id)?;
        if r.until != 0 || r.window >= m.deadline - now {
            return Err(Error::ReviewClosed);
        }
        valid_choice(&r, choice)?;
        text(&evidence, 512)?;
        m.resolver.require_auth();
        r.until = now + r.window;
        r.choice = choice;
        r.evidence = evidence;
        record(&env, &r, m.resolver, symbol_short!("propose"));
        Ok(())
    }

    pub fn dispute(env: Env, id: u32, user: Address, reason: String) -> Result<(), Error> {
        let (mut r, m, now) = pending(&env, id)?;
        if r.challenger.is_some() || now >= r.until {
            return Err(Error::ReviewClosed);
        }
        if user == r.arbiter || user == m.resolver {
            return Err(Error::InvalidAddress);
        }
        text(&reason, 512)?;
        user.require_auth();
        r.challenger = Some(user.clone());
        r.objection = reason;
        record(&env, &r, user, symbol_short!("dispute"));
        Ok(())
    }

    pub fn adjudicate(env: Env, id: u32, choice: u32, reason: String) -> Result<(), Error> {
        let (mut r, _, _) = pending(&env, id)?;
        if r.challenger.is_none() {
            return Err(Error::ReviewClosed);
        }
        valid_choice(&r, choice)?;
        text(&reason, 512)?;
        r.arbiter.require_auth();
        r.choice = choice;
        r.ruling = reason;
        record(&env, &r, r.arbiter.clone(), symbol_short!("ruling"));
        finish(&env, &r, &r.arbiter)
    }

    pub fn finalize(env: Env, id: u32) -> Result<(), Error> {
        let (r, m, now) = pending(&env, id)?;
        if r.until == 0 || now < r.until || r.challenger.is_some() {
            return Err(Error::ReviewClosed);
        }
        finish(&env, &r, &m.resolver)
    }

    pub fn create_interval(
        env: Env,
        asset: Symbol,
        opens: u64,
        seconds: u64,
    ) -> Result<u32, Error> {
        if !matches!(seconds, 300 | 900 | 3600 | 86400)
            || opens % seconds != 0
            || opens > env.ledger().timestamp() + 90 * 86400
        {
            return Err(Error::InvalidSchedule);
        }
        let question = if asset == symbol_short!("XLM") {
            "Will XLM finish at or above its opening price?"
        } else if asset == symbol_short!("BTC") {
            "Will BTC finish at or above its opening price?"
        } else {
            return Err(Error::InvalidAsset);
        };
        let key = interval_key(asset.clone(), opens, seconds);
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyCreated);
        }
        let closes = opens + seconds;
        let id = add_market(
            &env,
            config(&env).1,
            String::from_str(&env, question),
            asset,
            opens,
            closes,
            closes + 1800,
        )?;
        env.storage().persistent().set(&key, &id);
        Ok(id)
    }

    pub fn interval_id(env: Env, asset: Symbol, opens: u64, seconds: u64) -> u32 {
        env.storage()
            .persistent()
            .get(&interval_key(asset, opens, seconds))
            .unwrap_or(0)
    }

    pub fn comment(env: Env, id: u32, user: Address, text: String) -> Result<(), Error> {
        market(&env, id)?;
        self::text(&text, 280)?;
        user.require_auth();
        Comment { id, user, text }.publish(&env);
        Ok(())
    }

    pub fn place_order(
        env: Env,
        id: u32,
        user: Address,
        yes: bool,
        amount: i128,
        min_face: i128,
        expires: u64,
    ) -> Result<u32, Error> {
        let m = market(&env, id)?;
        trading(&env, &m)?;
        valid(amount)?;
        valid(min_face)?;
        if amount
            > terms(
                &m,
                env.ledger().timestamp(),
                yes,
                get(&env, &account(id, &user)).deposited,
            )
            .max_order
        {
            return Err(Error::Limit);
        }
        if expires <= env.ledger().timestamp() || expires > cutoff(&m) {
            return Err(Error::InvalidSchedule);
        }
        user.require_auth();
        pay(&env, &m, &user, amount, true)?;
        let num = Self::order_count(env.clone(), id) + 1;
        env.storage().persistent().set(&Key::Orders(id), &num);
        store_order(
            &env,
            id,
            num,
            Order {
                user,
                yes,
                amount,
                min_face,
                expires,
                status: 0,
            },
        );
        Ok(num)
    }

    pub fn order_count(env: Env, id: u32) -> u32 {
        env.storage()
            .persistent()
            .get(&Key::Orders(id))
            .unwrap_or(0)
    }

    pub fn order(env: Env, id: u32, num: u32) -> Option<Order> {
        env.storage().persistent().get(&Key::Order(id, num))
    }

    // The owner paid into separate escrow when placing the order. Execution
    // consumes that escrow only after the signed minimum has been satisfied.
    pub fn fill_order(env: Env, id: u32, num: u32) -> Result<i128, Error> {
        let mut o = open_order(&env, id, num)?;
        if env.ledger().timestamp() >= o.expires {
            return Err(Error::OrderClosed);
        }
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        let key = account(id, &o.user);
        let mut p = get(&env, &key);
        let face = purchase(&mut m, &mut p, o.yes, o.amount, env.ledger().timestamp())?;
        if face < o.min_face {
            return Err(Error::Slippage);
        }
        put(&env, &key, &p);
        save(&env, id, &m)?;
        activity(
            &env,
            id,
            &o.user,
            symbol_short!("buy"),
            o.yes,
            o.amount,
            face,
        );
        o.status = 1;
        store_order(&env, id, num, o);
        Ok(face)
    }

    pub fn cancel_order(env: Env, id: u32, num: u32) -> Result<i128, Error> {
        let mut o = open_order(&env, id, num)?;
        if env.ledger().timestamp() < o.expires {
            o.user.require_auth();
        }
        let amount = o.amount;
        o.status = 2;
        let owner = o.user.clone();
        store_order(&env, id, num, o);
        pay(&env, &market(&env, id)?, &owner, amount, false)?;
        Ok(amount)
    }

    pub fn partial_quote(env: Env, id: u32, user: Address, bps: u32) -> Result<i128, Error> {
        let m = market(&env, id)?;
        if trading(&env, &m).is_err() {
            return Ok(0);
        }
        Ok(offer(
            &m,
            &get(&env, &Key::Vault(id)),
            &fraction(&get(&env, &account(id, &user)), bps)?,
            env.ledger().timestamp(),
        )
        .price)
    }

    pub fn sell_part(
        env: Env,
        id: u32,
        user: Address,
        bps: u32,
        minimum: i128,
    ) -> Result<i128, Error> {
        user.require_auth();
        let mut m = market(&env, id)?;
        trading(&env, &m)?;
        let key = account(id, &user);
        let mut p = get(&env, &key);
        let sold = fraction(&p, bps)?;
        let vk = Key::Vault(id);
        let mut v = get(&env, &vk);
        let price = offer(&m, &v, &sold, env.ledger().timestamp()).price;
        if price == 0 {
            return Err(Error::NoBid);
        }
        if price < minimum {
            return Err(Error::Slippage);
        }
        p.y -= sold.y;
        p.n -= sold.n;
        p.initial_yes -= sold.initial_yes;
        p.initial_no -= sold.initial_no;
        p.deposited -= sold.deposited;
        v.y += sold.y;
        v.n += sold.n;
        v.deposited += sold.deposited;
        m.vault -= price;
        put(&env, &key, &p);
        put(&env, &vk, &v);
        save(&env, id, &m)?;
        pay(&env, &m, &user, price, false)?;
        let (action, face) = if bps == 10_000 {
            (symbol_short!("cashout"), 0)
        } else {
            (symbol_short!("partial"), i128::from(bps))
        };
        activity(&env, id, &user, action, false, price, face);
        Ok(price)
    }
}
