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
        assert_eq!(
            first,
            194_000_000 + 100 * X * 194_000_000 / (100 * X + 194_000_000)
        );
        c.buy(&id, &self.bob, &true, &(40 * X), &0);
        let raised = c.position(&id, &self.alice).no_face;
        assert!(raised > first);
        for _ in 0..4 {
            c.buy(&id, &self.bob, &false, &(25 * X), &0);
        }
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
    assert!(q.yes_face <= 5);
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
                if release(&mut next, &mut p, take, 100).is_err() {
                    continue;
                }
                releases += 1;
                assert_eq!(next.reserve, old.reserve - take);
                assert_eq!(p.deposited, users[who].deposited - take);
            } else {
                let yes = draw(2) == 0;
                if purchase(&mut next, &mut p, yes, amt, 100).is_err() {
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

impl World {
    fn text(&self, s: &str) -> String {
        String::from_str(&self.e, s)
    }

    fn reviewed(&self, questions: &[&str]) -> u32 {
        let mut labels = soroban_sdk::Vec::new(&self.e);
        for q in questions {
            labels.push_back(self.text(q));
        }
        let c = self.c();
        let first = c.create_reviewed(
            &self.lp,
            &labels,
            &self.text("Official scorecard"),
            &self.text("Use final results"),
            &self.bob,
            &60,
            &100,
            &500,
            &800,
        );
        for id in first..first + labels.len() {
            c.seed(&id, &self.lp, &(200 * X));
        }
        first
    }
}

#[test]
fn reviewed_binary_requires_evidence_and_full_objection_window() {
    let w = World::new();
    let c = w.c();
    let legacy = w.market();
    assert!(c.review(&legacy).is_none());
    let id = w.reviewed(&["Did the home team win?"]);
    let proof = w.text("Final score 1–2");
    assert!(c.try_propose(&id, &2, &proof).is_err());
    w.e.ledger().set_timestamp(500);
    assert!(c.try_resolve(&id, &true).is_err());
    assert!(c.try_propose(&legacy, &2, &proof).is_err());
    assert!(c.try_propose(&id, &3, &proof).is_err());
    assert!(c.try_propose(&id, &2, &w.text(" ")).is_err());
    assert!(c.try_finalize(&id).is_err());
    c.propose(&id, &2, &proof);
    assert_eq!(w.e.auths()[0].0, w.lp);
    let r = c.review(&id).unwrap();
    assert_eq!(r.until, 560);
    assert_eq!(r.evidence, proof);
    assert!(c.try_propose(&id, &1, &proof).is_err());
    assert!(c.try_adjudicate(&id, &1, &proof).is_err());
    assert!(c.try_dispute(&id, &w.bob, &proof).is_err());
    assert!(c.try_dispute(&id, &w.lp, &proof).is_err());
    w.e.ledger().set_timestamp(559);
    assert!(c.try_finalize(&id).is_err());
    w.e.ledger().set_timestamp(560);
    assert!(c.try_dispute(&id, &w.alice, &proof).is_err());
    c.finalize(&id);
    assert!(w.e.auths().is_empty());
    assert_eq!(c.market(&id).result, 2);
    assert!(c.try_finalize(&id).is_err());
}

#[test]
fn reviewed_group_has_one_independently_adjudicated_winner() {
    let w = World::new();
    let c = w.c();
    let first = w.reviewed(&["Team A", "Team B", "Team C", "Team D", "Team E", "Team F"]);
    let last = first + 5;
    assert_eq!(c.review(&last).unwrap().first, first);
    let reason = w.text("Score corrected");
    w.e.ledger().set_timestamp(500);
    assert!(c.try_resolve(&last, &false).is_err());
    c.propose(&last, &6, &w.text("Preliminary score"));
    c.dispute(&first, &w.alice, &reason);
    assert_eq!(w.e.auths()[0].0, w.alice);
    assert!(c.try_dispute(&last, &w.alice, &reason).is_err());
    w.e.ledger().set_timestamp(600);
    assert!(c.try_finalize(&last).is_err());
    assert!(c.try_adjudicate(&last, &7, &reason).is_err());
    c.adjudicate(&(first + 1), &3, &reason);
    assert_eq!(w.e.auths()[0].0, w.bob);
    for i in 0..6 {
        assert_eq!(c.market(&(first + i)).result, if i == 2 { 1 } else { 2 });
    }
    let review = c.review(&last).unwrap();
    assert_eq!(review.ruling, reason);
    assert_eq!(review.choice, 3);
    assert!(c.try_adjudicate(&first, &6, &reason).is_err());
    assert!(c.try_propose(&last, &1, &reason).is_err());
}

#[test]
fn invalid_refunds_all_legs_vault_and_pledges_immediately() {
    let w = World::new();
    let c = w.c();
    let id = w.reviewed(&["East", "West"]);
    c.fund_vault(&id, &w.lp, &(100 * X));
    c.pledge(&id, &w.alice, &false, &w.bob, &(2 * X));
    w.e.ledger().set_timestamp(100);
    c.buy(&id, &w.alice, &true, &(30 * X), &1);
    let bid = c.sell_part(&id, &w.alice, &2500, &1);
    w.e.ledger().set_timestamp(500);
    c.propose(&id, &0, &w.text("Cancelled"));
    w.e.ledger().set_timestamp(560);
    c.finalize(&(id + 1));
    assert_eq!(c.market(&id).result, 3);
    assert_eq!(c.market(&(id + 1)).result, 3);
    let before = w.balance(&w.alice);
    c.execute(&id, &w.alice);
    assert_eq!(w.balance(&w.alice), before + 2 * X);
    assert_eq!(c.collect(&id, &w.lp), 100 * X + 75 * X / 10 - bid);
    assert_eq!(c.claim(&id, &w.alice), 225 * X / 10);
    assert_eq!(c.claim(&id, &w.lp), 200 * X);
    assert_eq!(c.claim(&(id + 1), &w.lp), 200 * X);
    assert_eq!(w.balance(&w.orbit), 0);
}

#[test]
fn disputed_market_times_out_if_arbiter_is_absent() {
    let w = World::new();
    let c = w.c();
    let id = w.reviewed(&["Verified by Friday?"]);
    let late = w.reviewed(&["Second round?"]);
    let reason = w.text("Source not available");
    w.e.ledger().set_timestamp(500);
    c.propose(&id, &1, &reason);
    c.dispute(&id, &w.alice, &reason);
    w.e.ledger().set_timestamp(740);
    assert!(c.try_propose(&late, &1, &reason).is_err());
    assert!(c.try_claim(&id, &w.lp).is_err());
    w.e.ledger().set_timestamp(800);
    assert!(c.try_adjudicate(&id, &2, &reason).is_err());
    assert_eq!(c.claim(&id, &w.lp), 200 * X);
    assert_eq!(c.claim(&late, &w.lp), 200 * X);
}

#[test]
fn reviewed_creation_rejects_duplicates_short_windows_and_shared_signers() {
    let w = World::new();
    let c = w.c();
    let q = w.text("Election");
    let make = |questions: &soroban_sdk::Vec<String>, arbiter: &Address, window: u64| {
        c.try_create_reviewed(&w.lp, questions, &q, &q, arbiter, &window, &100, &500, &800)
    };
    let single = soroban_sdk::vec![&w.e, q.clone()];
    assert!(make(&single, &w.lp, 60).is_err());
    assert!(make(&single, &w.alice, 59).is_err());
    assert!(make(&single, &w.alice, 300).is_err());
    assert!(make(&soroban_sdk::vec![&w.e, q.clone(), q.clone()], &w.alice, 60).is_err());
    assert!(make(&soroban_sdk::Vec::new(&w.e), &w.alice, 60).is_err());
    assert_eq!(c.count(), 0);
}

#[test]
fn escrowed_order_fills_once_when_opposing_flow_lifts_quote() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    w.e.ledger().set_timestamp(100);
    let payer = w.balance(&w.alice);
    let min_face = c.quote(&id, &true, &(10 * X)) + X;
    let n = c.place_order(&id, &w.alice, &true, &(10 * X), &min_face, &480);
    assert_eq!(w.balance(&w.alice), payer - 10 * X);
    assert_eq!(c.market(&id).reserve, 200 * X);
    assert_eq!(c.order_count(&id), 1);
    assert!(c.try_fill_order(&id, &n).is_err());
    assert_eq!(c.position(&id, &w.alice).deposited, 0);
    assert_eq!(c.order(&id, &n).unwrap().status, 0);
    c.buy(&id, &w.bob, &false, &(40 * X), &0);
    let quote = c.quote(&id, &true, &(10 * X));
    assert!(quote >= min_face);
    assert_eq!(c.fill_order(&id, &n), quote);
    assert!(w.e.auths().is_empty());
    assert_eq!(c.order(&id, &n).unwrap().status, 1);
    assert_eq!(c.position(&id, &w.alice).yes_face, quote);
    assert_eq!(w.balance(&w.alice), payer - 10 * X);
    assert_eq!(w.balance(&w.orbit), c.market(&id).reserve);
    assert!(c.try_fill_order(&id, &n).is_err());
    assert!(c.try_cancel_order(&id, &n).is_err());
}

#[test]
fn canceled_and_expired_orders_return_only_to_the_owner() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    w.e.ledger().set_timestamp(100);
    let payer = w.balance(&w.alice);
    assert!(c
        .try_place_order(&id, &w.alice, &true, &X, &1, &501)
        .is_err());
    assert!(c
        .try_place_order(&id, &w.alice, &true, &X, &1, &100)
        .is_err());
    let first = c.place_order(&id, &w.alice, &true, &X, &1, &400);
    let next = c.place_order(&id, &w.alice, &false, &(3 * X), &1, &400);
    assert_eq!(c.cancel_order(&id, &first), X);
    assert_eq!(w.e.auths()[0].0, w.alice);
    assert!(c.try_cancel_order(&id, &first).is_err());
    w.e.ledger().set_timestamp(400);
    assert!(c.try_fill_order(&id, &next).is_err());
    assert_eq!(c.cancel_order(&id, &next), 3 * X);
    assert!(w.e.auths().is_empty());
    assert_eq!(c.order(&id, &next).unwrap().status, 2);
    assert_eq!(w.balance(&w.alice), payer);
    assert_eq!(w.balance(&w.orbit), 200 * X);
}

#[test]
fn partial_sale_retains_other_claims_liquidity_and_refund_basis() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    c.seed(&id, &w.alice, &(10 * X));
    c.fund_vault(&id, &w.lp, &(200 * X));
    w.e.ledger().set_timestamp(100);
    c.buy(&id, &w.alice, &false, &(20 * X), &0);
    c.buy(&id, &w.bob, &true, &(40 * X), &0);
    for _ in 0..4 {
        c.buy(&id, &w.bob, &false, &(25 * X), &0);
    }
    let p = c.position(&id, &w.alice);
    let other = c.position(&id, &w.bob);
    assert!(c.try_partial_quote(&id, &w.alice, &0).is_err());
    assert!(c.try_sell_part(&id, &w.alice, &10_001, &1).is_err());
    let bid = c.partial_quote(&id, &w.alice, &3333);
    assert!(bid > 0);
    assert!(c.try_sell_part(&id, &w.alice, &3333, &(bid + 1)).is_err());
    let balance = w.balance(&w.alice);
    assert_eq!(c.sell_part(&id, &w.alice, &3333, &bid), bid);
    assert_eq!(w.balance(&w.alice), balance + bid);
    let updated = c.position(&id, &w.alice);
    assert_eq!(updated.deposited, p.deposited - p.deposited * 3333 / 10_000);
    assert_eq!(
        updated.initial_no,
        p.initial_no - p.initial_no * 3333 / 10_000
    );
    assert_eq!(updated.seeded, p.seeded);
    assert!(updated.no_face < p.no_face && updated.no_face > 0);
    assert_eq!(c.position(&id, &w.bob).yes_face, other.yes_face);
    assert_eq!(
        c.partial_quote(&id, &w.alice, &10_000),
        c.cash_quote(&id, &w.alice)
    );
    w.e.ledger().set_timestamp(500);
    c.resolve(&id, &false);
    assert_eq!(c.claim(&id, &w.alice), updated.if_no);
    c.claim(&id, &w.bob);
    c.claim(&id, &w.lp);
    c.collect(&id, &w.lp);
    assert!(w.balance(&w.orbit) <= 4);
}

#[test]
fn intervals_share_only_the_fifteen_minute_legacy_key() {
    let w = World::new();
    let c = w.c();
    let xlm = symbol_short!("XLM");
    let start = 86400;
    for seconds in [300, 900, 3600, 86400] {
        let id = c.create_interval(&xlm, &start, &seconds);
        assert_eq!(c.interval_id(&xlm, &start, &seconds), id);
        assert_eq!(c.market(&id).closes, start + seconds);
        assert!(c.try_create_interval(&xlm, &start, &seconds).is_err());
        if seconds == 900 {
            assert_eq!(c.round_id(&xlm, &start), id);
            assert!(c.try_create_round(&xlm, &start).is_err());
        }
    }
    assert!(c.try_create_interval(&xlm, &start, &0).is_err());
    assert!(c.try_create_interval(&xlm, &start, &600).is_err());
    assert!(c.try_create_interval(&xlm, &(start + 1), &300).is_err());
    assert!(c
        .try_create_interval(&symbol_short!("SOL"), &start, &300)
        .is_err());
    let id = c.interval_id(&xlm, &start, &300);
    c.seed(&id, &w.lp, &(100 * X));
    w.e.ledger().set_timestamp(start);
    c.start_round(&id);
    c.buy(&id, &w.alice, &true, &X, &1);
    w.e.ledger().set_timestamp(start + 300);
    c.settle(&id);
    assert_eq!(c.market(&id).result, 1);
}
#[test]
fn public_comment_publishes_the_authenticated_address_and_text() {
    use soroban_sdk::{testutils::Events as _, Event};
    let w = World::new();
    let c = w.c();
    let id = w.market();
    assert!(c.try_comment(&id, &w.alice, &w.text("  ")).is_err());
    assert!(c
        .try_comment(&id, &w.alice, &w.text(&"a".repeat(281)))
        .is_err());
    let text = w.text("Which exchange supplies the closing price?");
    c.comment(&id, &w.alice, &text);
    assert_eq!(w.e.auths()[0].0, w.alice);
    let expected = Comment {
        id,
        user: w.alice.clone(),
        text,
    };
    assert_eq!(w.e.events().all(), [expected.to_xdr(&w.e, &w.orbit)]);
}

#[path = "economics.rs"]
mod economics;

#[test]
fn economics_fee_split_and_expiry() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    c.fund_protected(&id, &w.lp, &(80 * X), &9000);
    w.e.ledger().set_timestamp(100);
    let first = c.terms(&id, &w.alice, &true);
    assert_eq!(
        (first.fee_bps, first.max_order, first.closes_at),
        (300, 50 * X, 480)
    );
    let face = c.buy(&id, &w.alice, &true, &(20 * X), &1);
    let m = c.market(&id);
    assert_eq!(m.lp_fees, 6_000_000);
    let t = c.terms(&id, &w.bob, &false);
    // Cross-check the same first two trades and floor boundary as tests/v4.test.ts.
    assert_eq!(face, 356_479_061);
    assert_eq!(
        (t.shock_bps, t.fee_bps, t.max_order),
        (877, 589, 570_851_400)
    );
    let quote = c.quote_for(&id, &w.bob, &false, &(10 * X));
    assert_eq!(
        (quote.fee, quote.credit, quote.payout),
        (5_890_000, 1_472_500, 214_723_577)
    );
    let partial = c.exit_offer(&id, &w.alice, &4866);
    assert_eq!((partial.discount_bps, partial.price), (1780, 79_997_040));
    assert_eq!(c.exit_offer(&id, &w.alice, &4867).price, 0);
    assert!(terms(&m, 1000, false, 0).shock_bps == 0);
    let second = c.buy(&id, &w.bob, &false, &(10 * X), &1);
    let after = c.market(&id);
    assert_eq!(after.last_fee, 10 * X * i128::from(t.fee_bps) / BP);
    assert_eq!(after.last_credit, after.last_fee / 4);
    assert_eq!(
        after.lp_fees,
        m.lp_fees + after.last_fee - after.last_credit
    );
    assert_eq!(c.position(&id, &w.alice).yes_face, face + after.last_credit);
    let n = c.place_order(&id, &w.alice, &false, &X, &1, &480);
    assert!(c
        .try_place_order(&id, &w.alice, &false, &X, &1, &481)
        .is_err());
    w.e.ledger().set_timestamp(470);
    let late = c.terms(&id, &w.alice, &true);
    assert!(late.late_bps > 0 && late.fee_bps > t.fee_bps && late.max_order < first.max_order);
    w.e.ledger().set_timestamp(480);
    assert_eq!(c.terms(&id, &w.alice, &false).max_order, 0);
    assert!(c.try_buy(&id, &w.alice, &false, &X, &0).is_err());
    assert!(c.try_sell_part(&id, &w.alice, &1000, &1).is_err());
    assert!(c.try_take_back(&id, &w.alice, &X, &CAP).is_err());
    assert!(c.try_fill_order(&id, &n).is_err());
    assert_eq!(c.cancel_order(&id, &n), X);
    w.e.ledger().set_timestamp(500);
    c.resolve(&id, &false);
    assert_eq!(c.claim(&id, &w.lp), after.reserve - second);
    assert_eq!(c.claim(&id, &w.bob), second);
    assert_eq!(c.collect(&id, &w.lp), 80 * X);
    assert_eq!(w.balance(&w.orbit), 0);
}

#[test]
fn economics_order_limit_checked_again_at_fill_and_route() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    let source = w.market();
    w.e.ledger().set_timestamp(100);
    assert!(c
        .try_place_order(&id, &w.alice, &true, &(50 * X + 1), &1, &480)
        .is_err());
    let n = c.place_order(&id, &w.alice, &true, &(50 * X), &1, &480);
    c.buy(&id, &w.alice, &true, &(50 * X), &1);
    let reduced = c.terms(&id, &w.alice, &true);
    assert!(reduced.max_order < 50 * X);
    assert!(c.try_fill_order(&id, &n).is_err());
    assert_eq!(c.order(&id, &n).unwrap().status, 0);
    assert_eq!(c.cancel_order(&id, &n), 50 * X);
    for yes in [true, false] {
        c.buy(&source, &w.alice, &yes, &(35 * X), &1);
    }
    let stake = reduced.max_order + 1;
    assert!(c.preview(&source, &w.alice, &stake).eligible);
    assert!(c
        .try_reuse(&source, &w.alice, &stake, &CAP, &id, &true, &stake, &1)
        .is_err());
    assert_eq!(c.position(&source, &w.alice).deposited, 70 * X);
    c.buy(&source, &w.alice, &true, &(25 * X), &1);
    w.e.ledger().set_timestamp(475);
    assert_eq!(c.terms(&source, &w.alice, &true).max_order, 0);
    assert!(c
        .try_switch_side(&source, &w.alice, &X, &CAP, &true, &1)
        .is_err());
}

#[test]
fn economics_inventory_and_immutable_floor() {
    let w = World::new();
    let c = w.c();
    let id = w.market();
    assert!(c.try_fund_protected(&id, &w.lp, &X, &4999).is_err());
    assert!(c.try_fund_protected(&id, &w.lp, &X, &10001).is_err());
    c.fund_protected(&id, &w.lp, &(80 * X), &9000);
    assert!(c.try_fund_vault(&id, &w.alice, &X).is_err());
    w.e.ledger().set_timestamp(100);
    c.buy(&id, &w.alice, &true, &(20 * X), &1);
    c.buy(&id, &w.bob, &false, &(10 * X), &1);
    assert_eq!(c.cash_quote(&id, &w.alice), 0);
    assert!(c.try_cashout(&id, &w.alice, &1).is_err());
    let offer = c.exit_offer(&id, &w.alice, &2500);
    assert!(offer.price > 0 && offer.covered - offer.price >= offer.required);
    assert_eq!(offer.required, 72 * X);
    c.sell_part(&id, &w.alice, &2500, &offer.price);
    let same = c.exit_offer(&id, &w.alice, &2000);
    let other = c.exit_offer(&id, &w.bob, &2000);
    assert!(same.discount_bps > other.discount_bps);
    assert_eq!(c.partial_quote(&id, &w.bob, &2000), other.price);
    c.sell_part(&id, &w.bob, &2000, &other.price);
    w.e.ledger().set_timestamp(500);
    c.resolve(&id, &false);
    assert!(c.collect(&id, &w.lp) >= 72 * X);
}
