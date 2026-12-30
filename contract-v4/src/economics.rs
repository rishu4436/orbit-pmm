// Deterministic local economic scenarios. The high-volume loop calls the native
// contract math, while the custody test below invokes the native or Wasm client.
use super::*;
use std::{println, vec::Vec};

const SEED: i128 = 200 * X;
const VAULT: i128 = 80 * X;
const TRADERS: usize = 16;
const RUNS: usize = 512;
const STEPS: usize = 128;

struct Draw(u64);
impl Draw {
    fn next(&mut self, n: u64) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 24) % n
    }
}

#[derive(Clone, Copy, Debug)]
enum Flow {
    Random,
    Informed,
    Late,
    OneSided,
    Rush,
    Selective,
}

#[derive(Default)]
struct Metrics {
    lp: Vec<i128>,
    vault: Vec<i128>,
    combined: Vec<i128>,
    buys: usize,
    releases: usize,
    sales: usize,
    denied: usize,
    rejected: usize,
    fees: i128,
    gross_fees: i128,
    volume: i128,
    max_dust: i128,
}

fn distribution(label: &str, pnl: &mut [i128], capital: i128) {
    pnl.sort_unstable();
    let pct = |amt: i128| 100.0 * amt as f64 / capital as f64;
    let n = pnl.len();
    println!(
        "{label} mean={:.2}% p05={:.2}% median={:.2}% worst={:.2}% losses={}/{}",
        pct(pnl.iter().sum::<i128>()) / n as f64,
        pct(pnl[(n - 1) / 20]),
        (pct(pnl[n / 2 - 1]) + pct(pnl[n / 2])) / 2.0,
        pct(pnl[0]),
        pnl.iter().filter(|x| **x < 0).count(),
        n
    );
}

// Track basis and units moved by sell_part independently of the token ledger.
// A zero bid must leave both parties untouched.
fn sale(m: &mut Market, p: &mut Holding, v: &mut Holding, bps: i128, now: u64) -> i128 {
    let part = |x: i128| x * bps / 10_000;
    let sold = Holding {
        y: part(p.y),
        n: part(p.n),
        deposited: part(p.deposited),
        ..Default::default()
    };
    let price = offer(m, v, &sold, now).price;
    if price == 0 {
        return 0;
    }
    assert!(price <= m.vault && price <= sold.deposited);
    p.y -= sold.y;
    p.n -= sold.n;
    p.deposited -= sold.deposited;
    p.initial_yes -= part(p.initial_yes);
    p.initial_no -= part(p.initial_no);
    v.y += sold.y;
    v.n += sold.n;
    v.deposited += sold.deposited;
    m.vault -= price;
    price
}

fn run(template: &Market, flow: Flow, seed: u64, stats: &mut Metrics) {
    let protected = ceil(VAULT * i128::from(template.floor_bps), BP);
    let mut rng = Draw(seed);
    let winner = rng.next(2) == 0;
    let mut m = template.clone();
    m.closes = m.opens + 3600;
    m.deadline = m.closes + 600;
    m.vault = VAULT;
    m.vault_total = VAULT;
    let mut users: [Holding; TRADERS] = Default::default();
    let mut v = Holding::default();
    let mut cash = SEED + VAULT;
    for step in 0..STEPS {
        let now = m.opens + (step as u64) * (m.closes - m.opens) / STEPS as u64;
        let who = rng.next(TRADERS as u64) as usize;
        let p = &mut users[who];
        let old = m.clone();
        let old_p = p.clone();
        let draw = rng.next(100);
        let chance = match flow {
            Flow::Informed => 65,
            Flow::Late if step >= 96 => 100,
            Flow::OneSided => 100,
            _ => 50,
        };
        let yes = if rng.next(100) < chance {
            winner
        } else {
            !winner
        };
        let stake = (1 + rng.next(20) as i128) * X;
        let slice = [2500, 5000, 10_000][rng.next(3) as usize];
        if now >= cutoff(&m) {
            continue;
        }
        let has_position = p.deposited > 0;
        let sell = has_position
            && match flow {
                Flow::Rush => step >= 64,
                Flow::Selective => {
                    let pos = position(&m, p);
                    let win = if winner { pos.yes_face } else { pos.no_face };
                    offer(&m, &v, p, now).price > win
                }
                _ => draw < 15,
            };
        let take = !sell && has_position && (15..25).contains(&draw);
        if sell {
            let bought = sale(
                &mut m,
                p,
                &mut v,
                if matches!(flow, Flow::Selective) {
                    10_000
                } else {
                    slice
                },
                now,
            );
            if bought == 0 {
                stats.denied += 1;
            } else {
                stats.sales += 1;
            }
            cash -= bought;
        } else if take {
            let amount = min(stake, p.deposited);
            // Soroban rolls back both structs on a rejected hedge.
            if release(&mut m, p, amount, now).is_err() {
                *p = old_p;
                m = old;
                continue;
            }
            stats.releases += 1;
            cash -= amount;
        } else {
            let floor = match purchase(&mut m, p, yes, stake, now) {
                Ok(f) => f,
                Err(Error::Limit | Error::Unprofitable) => {
                    *p = old_p;
                    m = old;
                    stats.rejected += 1;
                    continue;
                }
                Err(err) => panic!("unexpected trade error {err:?}"),
            };
            assert_eq!(m.lp_fees - old.lp_fees, m.last_fee - m.last_credit);
            assert!(m.last_credit <= m.last_fee / 4);
            stats.fees += m.last_fee - m.last_credit;
            stats.gross_fees += m.last_fee;
            stats.volume += stake;
            assert!((ceil(stake * 300, BP)..=ceil(stake * 1800, BP)).contains(&m.last_fee));
            let before = position(&old, &old_p);
            let after = position(&m, p);
            assert!(
                if yes {
                    after.yes_face - before.yes_face
                } else {
                    after.no_face - before.no_face
                } >= floor
            );
            stats.buys += 1;
            cash += stake;
        }
        assert_eq!(cash, m.reserve + m.vault);
        {
            let held = position(&m, &v);
            assert!(m.vault + min(v.deposited, min(held.if_yes, held.if_no)) >= protected);
        }
        assert!(m.vault >= 0 && m.vault <= VAULT);
        assert!(risk(&m, true) >= 0 && risk(&m, false) >= 0);
        assert!(risk(&m, true) * risk(&m, false) >= risk(&old, true) * risk(&old, false));
        let mut units = (0, 0);
        let mut faces = (0, 0);
        let mut refund = SEED;
        for (i, h) in users.iter().chain(core::iter::once(&v)).enumerate() {
            let after = position(&m, h);
            if i != who {
                let before = position(&old, h);
                assert!(after.yes_face >= before.yes_face && after.no_face >= before.no_face);
            }
            assert!(h.deposited >= 0 && h.y >= 0 && h.n >= 0);
            units.0 += h.y;
            units.1 += h.n;
            faces.0 += after.yes_face;
            faces.1 += after.no_face;
            refund += h.deposited;
        }
        assert_eq!(units, (m.yes_units, m.no_units));
        assert_eq!(refund, m.reserve);
        for dust in [m.yes_face - faces.0, m.no_face - faces.1] {
            assert!((0..=TRADERS as i128).contains(&dust));
            stats.max_dust = stats.max_dust.max(dust);
        }
    }
    let lp = m.reserve - if winner { m.yes_face } else { m.no_face };
    let held = position(&m, &v);
    let vault = m.vault + if winner { held.if_yes } else { held.if_no };
    assert!(lp >= SEED / 2 + m.lp_fees && vault >= protected);
    stats.lp.push(lp - SEED);
    stats.vault.push(vault - VAULT);
    stats.combined.push(lp + vault - SEED - VAULT);
}

#[test]
fn economics_scenarios() {
    let w = World::new();
    let template = w.c().market(&w.market());
    for flow in [
        Flow::Random,
        Flow::Informed,
        Flow::Late,
        Flow::OneSided,
        Flow::Rush,
        Flow::Selective,
    ] {
        let mut stats = Metrics::default();
        for i in 0..RUNS {
            run(&template, flow, 1147 + i as u64, &mut stats);
        }
        println!(
            "{flow:?} buys={} releases={} sales={} denied={} rejected={} max_dust={} stroops mean_lp_fees={:.4}",
            stats.buys, stats.releases, stats.sales, stats.denied, stats.rejected, stats.max_dust,stats.fees as f64 / (RUNS as i128*X) as f64
        );
        println!(
            "Turnover={} XLM effective_fee={:.2}%",
            stats.volume / X,
            100.0 * stats.gross_fees as f64 / stats.volume as f64
        );
        // Pair downside thresholds with execution and fee ceilings.
        // Blanket rejection or exorbitant fees must also fail the gate.
        let (min_lp, min_buys, min_sales, min_volume) = match flow {
            Flow::Random => (0, 48000, 4200, 490000),
            Flow::Informed => (0, 47000, 4000, 480000),
            Flow::Late => (-10, 45000, 4200, 460000),
            Flow::OneSided => (-30, 19000, 2000, 170000),
            Flow::Rush => (0, 30000, 4000, 300000),
            Flow::Selective => (0, 51000, 2000, 540000),
        };
        assert!(stats.lp.iter().sum::<i128>() * 100 >= min_lp * SEED * RUNS as i128);
        assert!(stats.vault.iter().all(|p| *p >= -VAULT / 4));
        assert!(stats.buys >= min_buys && stats.sales >= min_sales);
        assert!(stats.volume >= min_volume * X);
        assert!(stats.gross_fees * 100 <= 7 * stats.volume);
        assert!(stats.fees <= 60 * X * RUNS as i128);
        distribution("LP", &mut stats.lp, SEED);
        distribution("Vault", &mut stats.vault, VAULT);
        distribution("Combined", &mut stats.combined, SEED + VAULT);
    }
}

#[test]
fn economics_floor_sweep() {
    let w = World::new();
    let mut template = w.c().market(&w.market());
    for bps in [5000, 6123, 7500, 9000, 9999, 10000] {
        template.floor_bps = bps;
        let mut stats = Metrics::default();
        for i in 0..32 {
            run(&template, Flow::Rush, 2000 + i, &mut stats);
            run(&template, Flow::Selective, 2000 + i, &mut stats);
        }
        assert!(stats
            .vault
            .iter()
            .all(|pnl| VAULT + pnl >= ceil(VAULT * i128::from(bps), BP)));
        assert!(stats.buys > 0);
    }
}

#[test]
fn economics_cap_and_rounding() {
    let w = World::new();
    let template = w.c().market(&w.market());
    for seed in [2, 3, X - 1, SEED, CAP / 2, CAP - 2] {
        for yes in [true, false] {
            let mut m = template.clone();
            m.seeded = seed;
            m.reserve = seed;
            let mut p = Holding::default();
            assert!(purchase(&mut m, &mut p, yes, 1, 100).is_err());
            assert_eq!(
                purchase(&mut m, &mut p, yes, CAP - seed + 1, 100),
                Err(Error::MarketCap)
            );
            if seed >= X - 1 && seed < CAP - 2 {
                let amt = terms(&m, 100, yes, 0).max_order;
                assert_eq!(
                    purchase(&mut m, &mut p, yes, amt + 1, 100),
                    Err(Error::Limit)
                );
                purchase(&mut m, &mut p, yes, amt, 100).unwrap();
                assert_eq!(p.deposited + seed, m.reserve);
                assert!(risk(&m, true) >= 0 && risk(&m, false) >= 0);
            }
        }
    }
}

// The same trades settle three ways. Reconcile actual token movements,
// separate pending escrow, multiple LPs and vault providers, and rounding.
#[test]
fn economics_custody() {
    for result in [1, 2, 0] {
        let w = World::new();
        let c = w.c();
        let id = w.market();
        c.seed(&id, &w.bob, &(51 * X + 1));
        c.fund_vault(&id, &w.lp, &(53 * X));
        c.fund_vault(&id, &w.bob, &(27 * X));
        w.e.ledger().set_timestamp(100);
        let stuck = c.place_order(&id, &w.alice, &true, &X, &CAP, &450);
        for i in 0..12 {
            let yes = i % 3 != 0;
            let owner = if yes { &w.alice } else { &w.bob };
            let amount = (7 + i) * X;
            let limit = c.quote(&id, &yes, &amount);
            let num = c.place_order(&id, owner, &yes, &amount, &limit, &480);
            assert_eq!(c.fill_order(&id, &num), limit);
            let price = c.partial_quote(&id, owner, &5000);
            if price > 0 {
                assert_eq!(c.sell_part(&id, owner, &5000, &price), price);
            }
            let m = c.market(&id);
            assert_eq!(w.balance(&w.orbit), m.reserve + m.vault + X);
            assert!(c.try_fill_order(&id, &stuck).is_err());
        }
        w.e.ledger().set_timestamp(500);
        if result == 0 {
            w.e.ledger().set_timestamp(800);
        } else {
            c.resolve(&id, &(result == 1));
        }
        assert_eq!(c.cancel_order(&id, &stuck), X);
        for owner in [&w.bob, &w.lp] {
            c.collect(&id, owner);
        }
        for owner in [&w.lp, &w.alice, &w.bob] {
            let p = c.position(&id, owner);
            let due = match result {
                1 => p.if_yes,
                2 => p.if_no,
                _ => p.seeded + p.deposited,
            };
            if due > 0 {
                assert_eq!(c.claim(&id, owner), due);
            }
            assert!(c.try_claim(&id, owner).is_err());
        }
        let dust = w.balance(&w.orbit);
        assert!((0..=5).contains(&dust));
        let wallets = w.balance(&w.alice) + w.balance(&w.bob) + w.balance(&w.lp);
        assert_eq!(wallets + dust, 30_000 * X);
        println!("settlement={result} residue={dust} stroops");
    }
}
