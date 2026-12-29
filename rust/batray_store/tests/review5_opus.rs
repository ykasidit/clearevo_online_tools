//! Review 5 (Opus): the service's store when something is wrong with a file or the storage, and nobody is at the phone.
use batray_store::Store;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const T0: f64 = 1_798_502_400_000.0; // 2026-12-29 00:00 UTC
const DAY: f64 = 86_400_000.0;

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("batray_review5_{}_{name}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    d.join("db")
}
fn gone(d: &Path) {
    let _ = fs::remove_dir_all(d.parent().unwrap());
}
fn read(soc: i64) -> Value {
    json!({"soc": soc, "packV": 52.1, "current": -3.5, "power": -182.4, "cells": [{"i": 1, "v": 3.251}, {"i": 2, "v": 3.26}], "errors": 0})
}
fn call(s: &Store, q: Value) -> Value {
    serde_json::from_str(&s.call(&q.to_string())).unwrap()
}
/// `n` past days of 5 rows and today's, all stored.
fn days(d: &Path, n: i64) -> Store {
    let s = Store::open(d, T0 - n as f64 * DAY).unwrap();
    for day in (0..=n).rev() {
        for i in 0..5 {
            s.reading("a", &read(50), T0 - day as f64 * DAY + 3000.0 * i as f64)
                .unwrap();
        }
    }
    assert!(call(&s, json!({"op": "flush"}))["ok"].is_object());
    s
}
/// The days a viewer with nothing is sent, asked the way the relay loop does: an error is logged, and asked on.
fn sent(s: &Store) -> Vec<String> {
    s.ask("v1", &json!([]));
    let mut out = Vec::new();
    for i in 0..60 {
        if let Ok(m) = s.ask_next(T0 + 1000.0 * i as f64, 1) {
            if let Some(d) = m["v"]["day"].as_str() {
                out.push(d.to_string());
            }
        }
    }
    out
}

/// The page deletes a damaged past day where it meets it (app.js corruptDb) and goes on. In the app only an open page does:
/// with the screen off a viewer gets no history at all, for as long as the file is there.
#[test]
fn a_damaged_past_day_does_not_keep_all_other_days_from_a_viewer() {
    let d = dir("damaged");
    drop(days(&d, 3));
    fs::write(d.join("2026-12-27.sqlite"), b"junk".repeat(3000)).unwrap();
    let s = Store::open(&d, T0 + 60_000.0).unwrap();
    let got = sent(&s);
    gone(&d);
    assert_eq!(got, ["2026-12-29", "2026-12-28", "2026-12-26"]);
}

/// The same when the day went bad after its facts were read: the piece stays first in the queue and fails for ever.
#[test]
fn a_day_damaged_later_does_not_block_the_days_behind_it() {
    let d = dir("later");
    let s = days(&d, 3);
    assert!(call(&s, json!({"op": "days"}))["ok"].is_object());
    fs::write(d.join("2026-12-27.sqlite"), b"junk".repeat(3000)).unwrap();
    let got = sent(&s);
    gone(&d);
    assert_eq!(got, ["2026-12-29", "2026-12-28", "2026-12-26"]);
}

/// 5000 rows may wait for a full storage (PENDING_MAX), but not one gets into the queue once the id mark cannot be written.
#[test]
fn readings_wait_while_the_storage_is_full() {
    let d = dir("full");
    let s = days(&d, 0);
    std::os::unix::fs::symlink("/dev/full", d.join("ids.tmp")).unwrap(); // no space left on device
    for i in 1..=200 {
        let _ = s.reading("a", &read(i % 100), T0 + 60_000.0 + 3000.0 * i as f64);
    }
    fs::remove_file(d.join("ids.tmp")).unwrap(); // room again
    s.reading("a", &read(1), T0 + 900_000.0).unwrap();
    call(&s, json!({"op": "flush"}));
    let n = call(&s, json!({"op": "info", "day": "2026-12-29"}))["ok"]["rows"].clone();
    gone(&d);
    assert_eq!(n, 5 + 200 + 1, "10 minutes on a full phone");
}

/// The import of a 0.1.x day ended half way (killed, or the storage was full); on a phone with little room the file of the
/// rest is then taken for a copy.
#[test]
fn a_half_imported_csv_day_is_not_deleted_to_make_room() {
    let d = dir("csv");
    fs::create_dir_all(d.join("../days")).unwrap();
    let mut t = String::from("utc,battery,soc_pct,volt\n");
    for i in 0..12_000 {
        t += &format!("2026-12-27T{:02}:{:02}:{:02}Z,n11,85,52.1,-3.5,-182.4,3.25,3.26,0.01,24.5,,22,238,1,1,0,16,3.251 3.26\n", i * 3 / 3600, i * 3 / 60 % 60, i * 3 % 60);
    }
    let f = d.join("../days/2026-12-27.csv");
    // what an import killed after its first 5000 rows leaves: these rows, and no "csv" mark
    let first: String = t.split_inclusive('\n').take(5001).collect();
    fs::write(&f, first).unwrap();
    let s = Store::open(&d, T0).unwrap();
    assert_eq!(call(&s, json!({"op": "import_csv"}))["ok"]["rows"], 5000);
    drop(s);
    let c = rusqlite::Connection::open(d.join("2026-12-27.sqlite")).unwrap();
    c.execute("UPDATE meta SET k = 'x' WHERE k = 'csv'", [])
        .unwrap();
    drop(c);
    fs::write(&f, t).unwrap();

    let s = Store::open(&d, T0).unwrap(); // the next start: the watch tidies at once, the import runs beside it
    call(
        &s,
        json!({"op": "tidy", "usage": 900.0, "quota": 1000.0, "headroom": 200.0}),
    );
    call(&s, json!({"op": "import_csv"}));
    let n = call(&s, json!({"op": "info", "day": "2026-12-27"}))["ok"]["rows"].clone();
    gone(&d);
    assert_eq!(n, 12_000);
}

// ---- today's file takes no more: a child process under a file size limit, SQLite sees a write error ----

fn limited(what: &str) {
    let o = Command::new("sh")
        .args([
            "-c",
            "trap '' XFSZ; ulimit -f 96; exec \"$0\" --exact child --ignored --nocapture",
        ])
        .arg(std::env::current_exe().unwrap())
        .env("REVIEW5", what)
        .output()
        .unwrap();
    let t = String::from_utf8_lossy(&o.stdout).to_string() + &String::from_utf8_lossy(&o.stderr);
    assert!(o.status.success(), "{t}");
    assert!(t.contains("1 passed"), "{t}");
}

#[test]
#[ignore = "run by the tests below, under a limit"]
fn child() {
    let Ok(what) = std::env::var("REVIEW5") else {
        return;
    };
    let d = dir(&what);
    let s = days(&d, 20);
    let mut failed = 0;
    for i in 0..40 {
        for k in 0..40 {
            s.reading("a", &read(k), T0 + 60_000.0 + 3000.0 * (i * 40 + k) as f64)
                .unwrap();
        }
        failed += i32::from(call(&s, json!({"op": "flush"}))["error"].is_string());
        if failed > 0 && what != "days" {
            break;
        }
    }
    assert!(failed > 0, "premise: today cannot be written");
    let left = fs::read_dir(&d)
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".sqlite"))
        .count();
    let q = call(
        &s,
        json!({"op": "query", "days": ["2026-12-28"], "p": "a", "from": T0 - DAY, "to": T0, "stepMs": 1000}),
    );
    let got = sent(&s);
    gone(&d);
    match what.as_str() {
        "days" => assert!(
            left > 14,
            "{left} days left of 21 after 40 flushes (7 minutes)"
        ),
        "chart" => assert!(q["ok"].is_object(), "yesterday's chart: {q}"),
        _ => assert!(
            !got.is_empty(),
            "a viewer is sent nothing of the days that are there"
        ),
    }
}

/// tidy() keeps the newest 14 days however full the phone is; the write path deletes one every 10 s until none is left,
/// though none of them helps.
#[test]
fn a_file_that_cannot_be_written_does_not_cost_all_days() {
    limited("days");
}

/// The page answers both with today's flush failed (flushHistory keeps the rows and returns).
#[test]
fn yesterdays_chart_is_drawn_while_today_cannot_be_written() {
    limited("chart");
}
#[test]
fn a_viewer_gets_the_past_days_while_today_cannot_be_written() {
    limited("viewer");
}
