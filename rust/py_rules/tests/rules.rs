use py_rules::{read, run};
use serde_json::{json, Value};
use std::time::Instant;

fn once(src: &str, state: Value, now: Value) -> Result<Value, String> {
    run(&mut read(src)?, &state, &now)
}

const HEATER: &str = r#"
LOW, HIGH = 20, 40

def rule(state, now):
    """The heater off under 20 %, on again from 40 %; nothing while the battery is not heard."""
    soc = now.get("soc")
    if soc is None:
        return state
    if soc < LOW:
        return {**state, "heater": False, "why": f"battery at {soc:.0f} %"}
    if soc >= HIGH:
        return {**state, "heater": True, "why": ""}
    return state
"#;

#[test]
fn a_rule_with_memory() {
    let mut r = read(HEATER).unwrap();
    let mut state = json!({"heater": true});
    for (soc, on) in [
        (json!(50), true),
        (json!(19.6), false),
        (json!(30), false),
        (Value::Null, false),
        (json!(39.9), false),
        (json!(40), true),
        (json!(21), true),
    ] {
        state = run(&mut r, &state, &json!({"soc": soc, "v": 51.8})).unwrap();
        assert_eq!(state["heater"], on, "{soc}: {state}");
    }
    assert_eq!(
        once(HEATER, json!({}), json!({"soc": 12.4})).unwrap()["why"],
        "battery at 12 %"
    );
}

#[test]
fn a_rule_is_pure() {
    // it may change the dict it was given: that is a copy, the caller's stays
    let (state, now) = (
        json!({"n": 1}),
        json!({"packs": [{"soc": 40}, {"soc": 60}]}),
    );
    let r = once(
        "def rule(state, now):\n    state['n'] += 1\n    now['packs'].clear()\n    return state",
        state.clone(),
        now.clone(),
    )
    .unwrap();
    assert_eq!(
        (r, &state["n"], now["packs"].as_array().unwrap().len()),
        (json!({"n": 2}), &json!(1), 2)
    );
    // and leaves nothing behind for the next run
    let mut r =
        read("seen = []\ndef rule(state, now):\n    seen.append(1)\n    return {'n': len(seen)}")
            .unwrap();
    for _ in 0..3 {
        assert_eq!(
            run(&mut r, &json!({}), &json!({})).unwrap(),
            json!({"n": 1})
        );
    }
    assert_eq!(once("def rule(state, now):\n    p = now['packs']\n    return {'low': min(x['soc'] for x in p), 'mean': sum(x['soc'] for x in p) / len(p)}", json!({}), json!({"packs": [{"soc": 40}, {"soc": 60}]})).unwrap(), json!({"low": 40, "mean": 50.0}));
}

#[test]
fn what_is_wrong_is_said_with_its_line() {
    for (src, line, what) in [
        (
            "def rule(state, now):\n    return state +",
            "line 2",
            "SyntaxError",
        ),
        (
            "def rule(state, now):\n    return {'x': now['nope']}",
            "line 2",
            "KeyError",
        ),
        (
            "def rule(state, now):\n    x = 1\n    return {'x': x / 0}",
            "line 3",
            "ZeroDivisionError",
        ),
        ("x = 1", "", "NameError"),
        ("def rule(state):\n    return state", "", "TypeError"),
    ] {
        let e = once(src, json!({}), json!({})).unwrap_err();
        assert!(e.contains(line) && e.contains(what), "{src}\n-> {e}");
    }
    for (src, what) in [
        ("return 5", "a dict"),
        ("return None", "a dict"),
        ("return {1: 2}", "key"),
        ("return {'x': float('nan')}", "nan"),
        ("return {'x': 10**30}", "too big"),
        ("return {'x': {1, 2}}", "set"),
    ] {
        let e = once(
            &format!("def rule(state, now):\n    {src}"),
            json!({}),
            json!({}),
        )
        .unwrap_err();
        assert!(e.contains(what), "{src} -> {e}");
    }
}

#[test]
fn a_rule_cannot_hang_or_reach_out() {
    let t = Instant::now();
    let e = once(
        "def rule(state, now):\n    while True:\n        pass",
        json!({}),
        json!({}),
    )
    .unwrap_err();
    assert!(e.contains("limit") && t.elapsed().as_millis() < 2000, "{e}");
    let e = once(
        "def f(n):\n    return f(n + 1)\ndef rule(state, now):\n    return f(0)",
        json!({}),
        json!({}),
    )
    .unwrap_err();
    assert!(e.contains("Recursion"), "{e}");
    for bad in [
        "open('/etc/passwd').read()",
        "__import__('socket')",
        "__import__('os').listdir('/')",
        "eval(\"open('/etc/passwd')\")",
    ] {
        assert!(
            once(
                &format!("def rule(state, now):\n    return {{'x': str({bad})}}"),
                json!({}),
                json!({})
            )
            .is_err(),
            "{bad}"
        );
    }
    for imp in [
        "import socket",
        "import subprocess",
        "import os\nos.environ['HOME']",
        "import urllib.request",
    ] {
        assert!(
            once(
                &format!("{imp}\ndef rule(state, now):\n    return {{}}"),
                json!({}),
                json!({})
            )
            .is_err(),
            "{imp}"
        );
    }
    assert!(read(&" ".repeat(20_000)).is_err());
    // brackets in each other, a list in itself: an error, never an abort
    assert!(once(
        &format!(
            "def rule(state, now):\n    return {}1{}",
            "[".repeat(5000),
            "]".repeat(5000)
        ),
        json!({}),
        json!({})
    )
    .is_err());
    assert!(once(
        "def rule(state, now):\n    a = []\n    a.append(a)\n    return {'a': a}",
        json!({}),
        json!({})
    )
    .is_err());
}

#[test]
fn it_is_fast_enough_for_every_reading() {
    let t = Instant::now();
    let mut r = read(HEATER).unwrap();
    let first = t.elapsed();
    let (t, n) = (Instant::now(), 2000);
    let mut s = json!({"heater": true});
    for i in 0..n {
        s = run(
            &mut r,
            &s,
            &json!({"soc": i % 100, "v": 51.8, "cells": [3.3, 3.31, 3.29]}),
        )
        .unwrap();
    }
    let each = t.elapsed() / n;
    eprintln!("read {first:?}, run {each:?}");
    assert!(each.as_millis() < 5, "{each:?}");
}
