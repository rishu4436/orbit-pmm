extern crate std;
use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};

const X: i128 = 10_000_000;

#[contract]
struct TestFeed;
#[contractimpl]
impl TestFeed {
    pub fn price(_e: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let stale = matches!(asset,Asset::Other(a) if a==symbol_short!("BTC"));
        Some(PriceData {
            timestamp: if stale { timestamp - 300 } else { timestamp },
            price: if timestamp == 900 {
                25_000_000_000_000
            } else {
                27_000_000_000_000
            },
        })
    }
}
struct World {
    e: Env,
    orbit: Address,
    token: Address,
    alice: Address,
    bob: Address,
    lp: Address,
}
impl World {
    fn new() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_timestamp(1);
        let alice = Address::generate(&e);
        let bob = Address::generate(&e);
        let lp = Address::generate(&e);
        let token = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        let mint = token::StellarAssetClient::new(&e, &token);
        for addr in [&alice, &bob, &lp] {
            mint.mint(addr, &(10_000 * X))
        }
        let oracle = e.register(TestFeed, ());
        let orbit = if let Some(path) = std::env::var_os("ORBIT_TEST_WASM") {
            let bytes = std::fs::read(path).expect("read ORBIT_TEST_WASM");
            e.register(bytes.as_slice(), (&token, &oracle))
        } else {
            e.register(Orbit, (&token, &oracle))
        };
        Self {
            e,
            orbit,
            token,
            alice,
            bob,
            lp,
        }
    }
    fn c(&self) -> OrbitClient<'_> {
        OrbitClient::new(&self.e, &self.orbit)
    }
    fn market(&self) -> u32 {
        let c = self.c();
        let id = c.create(
            &self.lp,
            &String::from_str(&self.e, "Will XLM close above $0.25?"),
            &100,
            &500,
            &800,
        );
        c.seed(&id, &self.lp, &(200 * X));
        id
    }
    fn balance(&self, u: &Address) -> i128 {
        token::Client::new(&self.e, &self.token).balance(u)
    }
    fn trade(&self, id: u32) {
        self.e.ledger().set_timestamp(100);
        let c = self.c();
        let first = c.buy(&id, &self.alice, &false, &(20 * X), &0);
        assert_eq!(first, 359_663_865);
        c.buy(&id, &self.bob, &true, &(40 * X), &0);
        let raised = c.position(&id, &self.alice).no_face;
        assert_eq!(raised, 364_954_347);
        c.buy(&id, &self.bob, &false, &(100 * X), &0);
        assert!(c.position(&id, &self.alice).no_face >= raised);
    }
}

#[test]
fn protect_and_take_back_then_claim_remaining() {
    let w = World::new();
    let id = w.market();
    let c = w.c();
    w.trade(id);
    let q = c.preview(&id, &w.alice, &0);
    assert!(q.eligible);
    std::println!(
        "Take Back: hedge={} yes={} no={} refund={}",
        q.cost,
        q.yes_face,
        q.no_face,
        q.refund
    );
    assert_eq!((q.cost, q.yes_face, q.no_face), (75_383_123, 3, 90_025_887));
    assert_eq!(q.amount, 20 * X);
    assert!(q.cost > 0 && q.no_face > 0 && q.no_face < 16 * X);
    assert_eq!(q.refund, 0);
    let bob = c.position(&id, &w.bob);
    assert!(c
        .try_take_back(&id, &w.alice, &q.amount, &(q.cost - 1))
        .is_err());
    let old = w.balance(&w.alice);
    assert_eq!(c.take_back(&id, &w.alice, &q.amount, &q.cost), 20 * X);
    assert_eq!(w.balance(&w.alice), old + 20 * X);
    let updated = c.position(&id, &w.alice);
    assert_eq!(updated.no_face, q.no_face);
    assert_eq!(updated.yes_face, q.yes_face);
    assert_eq!(updated.deposited, 0);
    assert!(!c.preview(&id, &w.alice, &1).eligible);
    assert!(c.try_take_back(&id, &w.alice, &1, &CAP).is_err());
    assert!(c.position(&id, &w.bob).no_face >= bob.no_face);
    assert!(c.position(&id, &w.bob).yes_face >= bob.yes_face);
    w.e.ledger().set_timestamp(500);
    c.resolve(&id, &false);
    assert_eq!(c.claim(&id, &w.alice), q.no_face);
    assert!(c.try_claim(&id, &w.alice).is_err());
    c.claim(&id, &w.lp);
    c.claim(&id, &w.bob);
    assert!(w.balance(&w.orbit) <= 1);
}

#[test]
fn partial_release_with_matched_positions_and_timeout() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    w.e.ledger().set_timestamp(100);
    for yes in [false, true] {
        c.buy(&id, &w.alice, &yes, &(20 * X), &0);
    }
    let q = c.preview(&id, &w.alice, &(10 * X));
    assert!(q.eligible && q.cost == 0);
    c.take_back(&id, &w.alice, &q.amount, &0);
    let h = c.position(&id, &w.alice);
    assert_eq!(h.deposited, 30 * X);
    w.e.ledger().set_timestamp(800);
    assert!(c.try_resolve(&id, &false).is_err());
    assert_eq!(c.claim(&id, &w.alice), 30 * X);
    assert_eq!(c.claim(&id, &w.lp), 200 * X);
    assert_eq!(w.balance(&w.orbit), 0);
}

#[test]
fn reuse_is_atomic_and_unused_amount_returns() {
    let w = World::new();
    let c = w.c();
    let (a, b) = (w.market(), w.market());
    w.trade(a);
    let q = c.preview(&a, &w.alice, &0);
    let min_face = c.quote(&b, &true, &(15 * X));
    let before = w.balance(&w.alice);
    let reserve = c.market(&a).reserve;
    assert!(c
        .try_reuse(
            &a,
            &w.alice,
            &q.amount,
            &q.cost,
            &b,
            &true,
            &(15 * X),
            &(min_face + 1)
        )
        .is_err());
    assert_eq!(c.market(&a).reserve, reserve);
    assert_eq!(w.balance(&w.alice), before);
    assert_eq!(c.position(&b, &w.alice).deposited, 0);
    c.reuse(
        &a,
        &w.alice,
        &q.amount,
        &q.cost,
        &b,
        &true,
        &(15 * X),
        &min_face,
    );
    assert_eq!(w.balance(&w.alice), before + 5 * X);
    assert_eq!(c.position(&a, &w.alice).deposited, 0);
    assert_eq!(c.position(&b, &w.alice).deposited, 15 * X);
    assert_eq!(c.position(&b, &w.alice).yes_face, min_face);
    assert_eq!(
        c.market(&a).reserve + c.market(&b).reserve,
        w.balance(&w.orbit)
    );
}
#[test]
fn switch_reinvests_on_selected_side() {
    let w = World::new();
    let c = w.c();
    let a = w.market();
    w.trade(a);
    let q = c.preview(&a, &w.alice, &0);
    let before = w.balance(&w.alice);
    let face = c.switch_side(&a, &w.alice, &q.amount, &q.cost, &true, &1);
    assert_eq!(w.balance(&w.alice), before);
    assert!(c.position(&a, &w.alice).yes_face >= face);
    assert_eq!(c.position(&a, &w.alice).deposited, 20 * X);
}

#[test]
fn vault_acquires_claims_and_escrow_transfers_only_its_own_deposit() {
    let w = World::new();
    let c = w.c();
    let a = w.market();
    c.fund_vault(&a, &w.lp, &(70 * X));
    c.fund_vault(&a, &w.bob, &(30 * X));
    c.pledge(&a, &w.alice, &false, &w.bob, &(4 * X));
    assert!(c.try_pledge(&a, &w.alice, &false, &w.bob, &1).is_err());
    w.trade(a);
    let bid = c.cash_quote(&a, &w.alice);
    assert!(bid > 0 && bid <= 18 * X);
    let before = w.balance(&w.alice);
    assert!(c.try_cashout(&a, &w.alice, &(bid + 1)).is_err());
    assert_eq!(c.cashout(&a, &w.alice, &bid), bid);
    assert_eq!(w.balance(&w.alice), before + bid);
    assert_eq!(c.position(&a, &w.alice).no_face, 0);
    assert!(c.try_fund_vault(&a, &w.bob, &X).is_err());
    assert!(c.try_execute(&a, &w.alice).is_err());
    w.e.ledger().set_timestamp(550);
    c.resolve(&a, &false);
    let paid_to = w.balance(&w.bob);
    c.execute(&a, &w.alice);
    assert_eq!(w.balance(&w.bob), paid_to + 4 * X);
    assert!(c.try_execute(&a, &w.alice).is_err());
    let x = c.collect(&a, &w.lp);
    let y = c.collect(&a, &w.bob);
    assert!(x + y > 100 * X);
    assert!(c.try_collect(&a, &w.lp).is_err());
    c.claim(&a, &w.bob);
    c.claim(&a, &w.lp);
    assert!(w.balance(&w.orbit) <= 3);
}
#[test]
fn escrow_and_vault_timeout() {
    let w = World::new();
    let c = w.c();
    let a = w.market();
    c.fund_vault(&a, &w.lp, &(100 * X));
    c.pledge(&a, &w.alice, &false, &w.bob, &(4 * X));
    w.trade(a);
    let bid = c.cashout(&a, &w.alice, &1);
    w.e.ledger().set_timestamp(800);
    let before = w.balance(&w.alice);
    c.execute(&a, &w.alice);
    assert_eq!(w.balance(&w.alice), before + 4 * X);
    assert_eq!(c.collect(&a, &w.lp), 120 * X - bid);
    assert_eq!(c.claim(&a, &w.bob), 140 * X);
    assert_eq!(c.claim(&a, &w.lp), 200 * X);
    assert_eq!(w.balance(&w.orbit), 0);
}
#[test]
fn fifteen_minute_rounds_pin_exact_oracle_points() {
    let w = World::new();
    let c = w.c();
    let id = c.create_round(&symbol_short!("XLM"), &900);
    let bad = c.create_round(&symbol_short!("BTC"), &900);
    assert_eq!(c.round_id(&symbol_short!("XLM"), &900), id);
    assert!(c.try_create_round(&symbol_short!("XLM"), &900).is_err());
    for i in [id, bad] {
        c.seed(&i, &w.lp, &(100 * X));
    }
    assert!(c.try_start_round(&id).is_err());
    w.e.ledger().set_timestamp(910);
    assert!(c.try_buy(&id, &w.alice, &false, &X, &0).is_err());
    assert!(c.try_start_round(&bad).is_err());
    assert_eq!(c.start_round(&id), 25_000_000_000_000);
    c.buy(&id, &w.alice, &true, &X, &1);
    w.e.ledger().set_timestamp(1800);
    assert!(c.try_resolve(&id, &false).is_err());
    assert_eq!(c.settle(&id), 27_000_000_000_000);
    assert_eq!(c.market(&id).result, 1);
    assert!(c.claim(&id, &w.alice) > X);
    w.e.ledger().set_timestamp(3600);
    assert_eq!(c.claim(&bad, &w.lp), 100 * X);
}

#[test]
fn every_order_preserves_payouts_collateral_and_refund_capacity() {
    // Deterministic generated histories, with 12 holders per market.
    // Model the transaction boundary by applying a state only upon success.
    let w = World::new();
    let c = w.c();
    let id = w.market();
    let template = c.market(&id);
    let mut seed: u64 = 1147;
    let mut draw = |n: u64| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 16) % n
    };
    let mut releases = 0;
    for _ in 0..256 {
        let mut m = template.clone();
        m.seeded = 2 + (draw(500_000_000_000) as i128);
        m.reserve = m.seeded;
        let mut users: [Holding; 12] = Default::default();
        for _ in 0..512 {
            let who = draw(12) as usize;
            let old = m.clone();
            let mut next = old.clone();
            let mut p = users[who].clone();
            let amt = 1 + (draw(2_000_000_000) as i128);
            let releasing = draw(3) == 0 && p.deposited > 0;
            if releasing {
                let take = if draw(2) == 0 {
                    min(amt, p.deposited)
                } else {
                    p.deposited
                };
                if release(&mut next, &mut p, take).is_err() {
                    continue;
                }
                releases += 1;
                assert_eq!(next.reserve, old.reserve - take);
                assert_eq!(p.deposited, users[who].deposited - take);
            } else {
                let yes = draw(2) == 0;
                if purchase(&mut next, &mut p, yes, amt).is_err() {
                    continue;
                }
                assert_eq!(next.reserve, old.reserve + amt);
            }
            assert!(risk(&next, true) * risk(&next, false) >= risk(&old, true) * risk(&old, false));
            // Aggregate all positions, opening capital and both possible settlements.
            let mut yes = 0;
            let mut no = 0;
            let mut refund = 0;
            let mut y_units = 0;
            let mut n_units = 0;
            for (i, h) in users.iter().enumerate() {
                let after = if i == who { &p } else { h };
                let pos = position(&next, after);
                if i != who || !releasing {
                    let before = position(&old, h);
                    assert!(pos.yes_face >= before.yes_face && pos.no_face >= before.no_face);
                }
                assert!(after.deposited >= 0);
                yes += pos.yes_face;
                no += pos.no_face;
                refund += pos.deposited;
                y_units += after.y;
                n_units += after.n;
            }
            assert_eq!((next.yes_units, next.no_units), (y_units, n_units));
            assert_eq!(next.reserve, next.seeded + refund);
            assert!((0..12).contains(&(next.yes_face - yes)));
            assert!((0..12).contains(&(next.no_face - no)));
            for face in [next.yes_face, next.no_face] {
                assert!(next.reserve - face >= next.seeded / 2);
            }
            m = next;
            users[who] = p;
        }
    }
    std::println!("Successful releases: {}", releases);
    assert!(releases > 5_000);
}
#[test]
fn timing_and_payout_limits() {
    let w = World::new();
    let c = w.c();
    assert!(c
        .try_create(&w.lp, &String::from_str(&w.e, "Invalid"), &0, &1, &1)
        .is_err());
    let a = w.market();
    let b = c.create(&w.lp, &String::from_str(&w.e, "Empty"), &100, &500, &800);
    assert!(c.try_seed(&a, &w.lp, &CAP).is_err());
    assert!(c.try_seed(&a, &w.lp, &0).is_err());
    assert!(c.try_buy(&a, &w.alice, &true, &X, &1).is_err());
    w.e.ledger().set_timestamp(100);
    assert!(c.try_seed(&a, &w.lp, &1).is_err());
    assert!(c.try_quote(&b, &true, &X).is_err());
    let expected = c.quote(&a, &false, &X);
    assert!(c
        .try_buy(&a, &w.alice, &false, &X, &(expected + 1))
        .is_err());
    c.buy(&a, &w.alice, &false, &X, &expected);
    assert!(c.try_claim(&a, &w.alice).is_err());
    assert!(c.try_resolve(&a, &true).is_err());
    w.e.ledger().set_timestamp(500);
    c.resolve(&a, &true);
    assert!(c.try_resolve(&a, &false).is_err());
    assert!(c.try_claim(&a, &w.alice).is_err());
    assert_eq!(c.claim(&a, &w.lp), 201 * X);
}
