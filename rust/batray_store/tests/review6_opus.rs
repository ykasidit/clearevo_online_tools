//! Review 6 (Opus): what review 5 changed, on a phone nobody looks at: a full storage over midnight, the day files of 0.1.x beside a damaged or deleted day.
use batray_store::Store;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const T0: f64 = 1_798_502_400_000.0; // 2026-12-29 00:00 UTC
const DAY: f64 = 86_400_000.0;

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("batray_review6_{}_{name}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    d.join("db")
}
fn gone(d: &Path) {
    let _ = fs::remove_dir_all(d.parent().unwrap());
}
fn read(soc: i64) -> Value {
    json!({"soc": soc, "packV": 52.1, "current": -3.5, "power": -182.4, "cells": [{"i": 1, "v": 3.251}], "errors": 0})
}
fn call(s: &Store, q: Value) -> Value {
    serde_json::from_str(&s.call(&q.to_string())).unwrap()
}
/// `n` past days and today's, `rows` of each battery in every one, all stored.
fn days(d: &Path, n: i64, rows: i64, packs: &[&str]) -> Store {
    let s = Store::open(d, T0 - n as f64 * DAY).unwrap();
    for day in (0..=n).rev() {
        for i in 0..rows {
            for p in packs {
                s.reading(p, &read(50), T0 - day as f64 * DAY + 3000.0 * i as f64)
                    .unwrap();
            }
        }
        assert!(call(&s, json!({"op": "flush"}))["ok"].is_object());
    }
    s
}
fn sent(s: &Store, t: f64) -> Vec<String> {
    s.ask("v1", &json!([]));
    (0..60)
        .filter_map(|i| s.ask_next(t + 1000.0 * i as f64, 1).ok())
        .filter_map(|m| m["v"]["day"].as_str().map(str::to_string))
        .collect()
}

// ---- the storage is full when the UTC day turns: a child process that can write no byte ----

fn on_a_full_phone(what: &str) {
    let d = dir(what);
    drop(days(&d, 3, 5, &["a"]));
    let o = Command::new("sh")
        .args([
            "-c",
            "trap '' XFSZ; ulimit -f 0; exec \"$0\" --exact child --ignored --nocapture",
        ])
        .arg(std::env::current_exe().unwrap())
        .env("REVIEW6", what)
        .env("REVIEW6_DIR", &d)
        .output()
        .unwrap();
    gone(&d);
    let t = String::from_utf8_lossy(&o.stdout).to_string() + &String::from_utf8_lossy(&o.stderr);
    assert!(o.status.success(), "{t}");
    assert!(t.contains("1 passed"), "{t}");
}

#[test]
#[ignore = "run by the tests below, under a limit"]
fn child() {
    let (Ok(what), Ok(d)) = (std::env::var("REVIEW6"), std::env::var("REVIEW6_DIR")) else {
        return;
    };
    let d = PathBuf::from(d);
    let old = ["2026-12-29", "2026-12-28", "2026-12-27", "2026-12-26"];
    let s = Store::open(&d, T0 + 60_000.0).unwrap();
    let list = |s: &Store| {
        call(s, json!({"op": "days"}))["ok"]["days"]
            .as_array()
            .map(Vec::len)
    };
    assert_eq!(list(&s), Some(4), "premise: a full phone reads its days");
    assert_eq!(sent(&s, T0 + 60_000.0).len(), 4, "premise: and sends them");
    let t = T0 + DAY; // midnight UTC
    for i in 0..20 {
        let _ = s.reading("a", &read(50), t + 3000.0 * i as f64);
    }
    let f = call(&s, json!({"op": "flush"}));
    assert!(
        f["error"].is_string(),
        "premise: today cannot be written: {f}"
    );
    match what.as_str() {
        "viewer" => assert_eq!(sent(&s, t + 60_000.0), old),
        "days" => {
            let r = call(&s, json!({"op": "days"}));
            assert!(r["ok"].is_object(), "the page's list of days: {r}");
        }
        _ => {
            drop(s);
            if let Err(e) = Store::open(&d, t + 90_000.0) {
                panic!("the store does not open again, no reading waits for room: {e}");
            }
        }
    }
}

/// The first flush of the new day leaves an empty file. Reading it wants to make its tables, which a full phone refuses: an
/// error of that one day that ends the answer about every other.
#[test]
fn a_viewer_gets_the_past_days_after_midnight_on_a_full_phone() {
    on_a_full_phone("viewer");
}
#[test]
fn the_page_lists_its_days_after_midnight_on_a_full_phone() {
    on_a_full_phone("days");
}
/// Until review 5 readings waited for room (5000 of them); after a restart there is no store they could wait in, and no
/// tidy() that could make room.
#[test]
fn the_store_opens_again_after_midnight_on_a_full_phone() {
    on_a_full_phone("restart");
}

/// Holds: every kind of call at once, from the threads the app has (links, watch, relay, page), ends.
#[test]
fn all_calls_at_once_end() {
    let d = dir("live");
    let s = std::sync::Arc::new(days(&d, 5, 50, &["a", "b"]));
    let tar = d.join("../b.tar");
    call(&s, json!({"op": "backup", "file": tar, "now": T0}));
    let (tx, rx) = std::sync::mpsc::channel();
    for k in 0..8 {
        let (s, tx, tar) = (s.clone(), tx.clone(), tar.clone());
        std::thread::spawn(move || {
            for i in 0..60 {
                let t = T0 + 60_000.0 + 3000.0 * i as f64 + DAY * f64::from(i / 20);
                match k {
                    0 | 1 => drop(s.reading(["a", "b"][k], &read(1), t)),
                    2 => drop(call(&s, json!({"op": "flush"}))),
                    5 => drop(sent(&s, t)),
                    6 if i % 10 == 0 => drop(call(&s, json!({"op": "restore", "file": tar}))),
                    6 => drop(call(&s, json!({"op": "tidy", "usage": 1, "quota": 1e12}))),
                    _ => drop(call(
                        &s,
                        json!({"op": "query", "p": "a", "from": 0, "to": 1e13, "stepMs": 60_000}),
                    )),
                }
            }
            tx.send(k).unwrap();
        });
    }
    for _ in 0..8 {
        rx.recv_timeout(std::time::Duration::from_secs(60))
            .expect("a call that does not end");
    }
    gone(&d);
}

// ---- the day files of 0.1.x ----

fn csv(d: &Path, day: &str, n: i64) {
    fs::create_dir_all(d.join("../days")).unwrap();
    let mut t = String::from("utc,battery,soc_pct,volt\n");
    for i in 0..n {
        t += &format!("{day}T00:00:{:02}Z,n11,85,52.1,-3.5,-182.4,3.25,3.26,0.01,24.5,,22,238,1,1,0,16,3.251 3.26\n", i * 3);
    }
    fs::write(d.join(format!("../days/{day}.csv")), t).unwrap();
}

/// The import goes from the newest day back and stops at the first error: with a damaged day in the way no older one ever
/// comes in (tried again every 10 minutes since review 5, and stopped there each time).
#[test]
fn a_damaged_day_does_not_keep_the_older_csv_days_out() {
    let d = dir("csvbad");
    fs::create_dir_all(&d).unwrap();
    for day in ["2026-12-25", "2026-12-26", "2026-12-27"] {
        csv(&d, day, 5);
    }
    fs::write(d.join("2026-12-27.sqlite"), b"junk".repeat(3000)).unwrap();
    let s = Store::open(&d, T0).unwrap();
    for _ in 0..10 {
        call(&s, json!({"op": "import_csv"}));
    }
    let n = [25, 26].map(|x| {
        call(&s, json!({"op": "info", "day": format!("2026-12-{x}")}))["ok"]["rows"].clone()
    });
    gone(&d);
    assert_eq!(n, [json!(5), json!(5)]);
}

/// A damaged today is started over at the start (start_day), but on the day of the update from 0.1.x the CSV is looked up in
/// it first: the store does not open, nothing is kept for the rest of the day.
#[test]
fn a_damaged_today_with_a_csv_file_is_started_over_too() {
    let d = dir("csvtoday");
    fs::create_dir_all(&d).unwrap();
    csv(&d, "2026-12-29", 5);
    fs::write(d.join("2026-12-29.sqlite"), b"junk".repeat(3000)).unwrap();
    let s = Store::open(&d, T0 + 60_000.0);
    gone(&d);
    assert!(s.is_ok(), "{}", s.err().unwrap());
}

/// Browse > Delete of one day; "clear" takes the CSV file along ("or they would come back at the next start").
#[test]
fn a_day_the_person_deleted_does_not_come_back_from_its_csv_file() {
    let d = dir("csvback");
    csv(&d, "2026-12-27", 5);
    let s = Store::open(&d, T0).unwrap();
    call(&s, json!({"op": "import_csv"}));
    assert_eq!(
        call(&s, json!({"op": "remove", "day": "2026-12-27"}))["ok"]["removed"],
        true
    );
    drop(s);
    let s = Store::open(&d, T0 + 60_000.0).unwrap(); // the next start
    call(&s, json!({"op": "import_csv"}));
    let n = call(&s, json!({"op": "info", "day": "2026-12-27"}))["ok"]["rows"].clone();
    gone(&d);
    assert_eq!(n, 0);
}
