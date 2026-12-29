//! A battery is given another name: its readings go with it.
use batray_store::Store;
use serde_json::{json, Value};
use std::fs;

const T0: f64 = 1_798_502_400_000.0; // 2026-12-29 00:00 UTC
const DAY: f64 = 86_400_000.0;

fn call(s: &Store, q: Value) -> Value {
    serde_json::from_str(&s.call(&q.to_string())).unwrap()
}
fn rows(s: &Store, p: &str) -> i64 {
    call(s, json!({"op": "flush"}));
    call(s, json!({"op": "span", "p": p, "since": 0}))["ok"]["n"]
        .as_i64()
        .unwrap()
}
fn put(s: &Store, p: &str, t: f64, n: i64) {
    for i in 0..n {
        s.reading(
            p,
            &json!({"soc": 50, "packV": 52, "current": 1, "power": 52, "cells": []}),
            t + 3000.0 * i as f64,
        )
        .unwrap();
    }
}

#[test]
fn stored_waiting_late_and_restored_readings_follow_the_name() {
    let top = std::env::temp_dir().join(format!("batray_rename_{}", std::process::id()));
    let _ = fs::remove_dir_all(&top);
    let d = top.join("db");
    let s = Store::open(&d, T0 - DAY).unwrap();
    put(&s, "old", T0 - DAY, 5);
    put(&s, "other", T0 - DAY, 5);
    put(&s, "old", T0, 5);
    let tar = top.join("b.tar");
    assert!(call(&s, json!({"op": "backup", "file": tar, "now": T0}))["ok"].is_object());
    put(&s, "old", T0 + 60_000.0, 5); // these wait
    assert!(call(&s, json!({"op": "rename", "from": "old", "to": "new"}))["error"].is_null());
    put(&s, "old", T0 + 90_000.0, 5); // the link has not heard of it yet
    drop(s); // killed before the days were changed: 5 + 5 of them never written

    let s = Store::open(&d, T0).unwrap();
    put(&s, "new", T0 + 120_000.0, 5);
    assert_eq!(call(&s, json!({"op": "renames"}))["ok"]["days"], 2);
    assert_eq!(call(&s, json!({"op": "renames"}))["ok"]["days"], 0);
    assert_eq!((rows(&s, "new"), rows(&s, "other")), (15, 5));
    assert_eq!(rows(&s, "old"), 15, "asked under the old name");

    // a name taken back
    call(&s, json!({"op": "rename", "from": "new", "to": "old"}));
    put(&s, "new", T0 + 150_000.0, 5);
    call(&s, json!({"op": "renames"}));
    assert_eq!((rows(&s, "old"), rows(&s, "new")), (20, 20));
    call(&s, json!({"op": "rename", "from": "old", "to": "last"}));
    call(&s, json!({"op": "renames"}));

    // a backup from before it
    call(&s, json!({"op": "remove", "day": "2026-12-28"}));
    assert_eq!(rows(&s, "last"), 15);
    assert!(call(&s, json!({"op": "restore", "file": tar}))["ok"].is_object());
    assert_eq!((rows(&s, "last"), rows(&s, "other")), (20, 5));
    for q in [
        json!({"from": "", "to": "x"}),
        json!({"from": "last", "to": "last"}),
        json!({}),
    ] {
        let mut q = q;
        q["op"] = "rename".into();
        call(&s, q);
    }
    assert_eq!(rows(&s, "last"), 20);
    fs::write(d.join("names.json"), "junk").unwrap();
    drop(s);
    Store::open(&d, T0).unwrap();
    let _ = fs::remove_dir_all(&top);
}
