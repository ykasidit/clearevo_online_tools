//! Review round 1: one failing test per finding.
use py_rules::{read, run};
use serde_json::{json, Value};
use std::time::Instant;

fn once(src: &str, state: Value) -> Result<Value, String> {
    run(&mut read(src)?, &state, &json!({}))
}

/// P1: "reaches no file, no network and no clock (the time is a measurement)" (README, lib.rs). It does reach the clock, and
/// a random source: such a rule gives something else on recorded readings than it will when it switches.
#[test]
fn p1_a_rule_has_no_clock_and_no_dice() {
    let mut open = Vec::new();
    for (module, what) in [
        ("time", "time.time()"),
        ("datetime", "str(datetime.datetime.now())"),
        ("random", "random.random()"),
    ] {
        let src = format!("import {module}\ndef rule(state, now):\n    return {{'x': {what}}}");
        if let Ok(v) = once(&src, json!({})) {
            open.push(format!("{what} = {}", v["x"]));
        }
    }
    assert!(open.is_empty(), "{open:?}");
}

/// P2: a sleep is not in the 200 ms: the caller's thread stands still for as long as the rule says, and `while True:
/// time.sleep(1)`, a loop without an end, is not stopped.
#[test]
fn p2_a_rule_cannot_sleep_past_its_time() {
    let t = Instant::now();
    let r = once(
        "import time\ndef rule(state, now):\n    time.sleep(2)\n    return state",
        json!({}),
    );
    assert!(t.elapsed().as_millis() < 1000, "{:?}: {r:?}", t.elapsed());
}

/// P3: the call is written after the person's text, in the same names: a `state` or `now` of their own beside the function
/// (left from trying it out, a loop's variable) goes into the rule in place of the real one.
#[test]
fn p3_a_name_beside_the_rule_does_not_replace_the_state() {
    let rule = "def rule(state, now):\n    return {'n': state['n'] + 1}\n";
    for before in [
        "state = {'n': 100}\n",
        "for state in [{'n': 7}]:\n    pass\n",
    ] {
        let r = once(&format!("{before}{rule}"), json!({"n": 1})).unwrap();
        assert_eq!(r, json!({"n": 2}), "{before}");
    }
}

/// P4: a whole number over i64 becomes a float on its way in, without a word: another number, another type.
#[test]
fn p4_a_big_whole_number_stays_what_it_is() {
    let src = "def rule(state, now):\n    return {'same': state['n'] == 18446744073709551615, 'type': type(state['n']).__name__}";
    assert_eq!(
        once(src, json!({"n": u64::MAX})).unwrap(),
        json!({"same": true, "type": "int"})
    );
}

/// P5: a bracket not closed on the last line is the commonest slip there is. The error names a line the person's text does
/// not have: that of the call written after it.
#[test]
fn p5_an_error_names_a_line_of_the_persons_text() {
    let src = "def rule(state, now):\n    return dict(state, heater=False";
    let e = once(src, json!({})).unwrap_err();
    let line = e.split("line ").nth(1).unwrap();
    let line: usize = line[..line.find(|c: char| !c.is_ascii_digit()).unwrap()]
        .parse()
        .unwrap();
    assert!(line <= src.lines().count(), "line {line} of 2:\n{e}");
}

/// Sound: a rule that failed or ran out of time runs again as if nothing had been.
#[test]
fn a_rule_that_failed_runs_again() {
    let mut r = read("seen = []\ndef rule(state, now):\n    seen.append(1)\n    while state['hang']:\n        pass\n    return {'n': len(seen), 'x': 1 / state['d']}").unwrap();
    let good = json!({"hang": false, "d": 1});
    for bad in [json!({"hang": true}), json!({"hang": false, "d": 0})] {
        assert!(run(&mut r, &bad, &json!({})).is_err());
        assert_eq!(run(&mut r, &good, &json!({})).unwrap()["n"], 1);
    }
}

/// A dict that holds itself many times over is 10^12 values when written out.
#[test]
fn a_state_that_is_too_much_is_refused() {
    let src = "def rule(state, now):\n    l = [0] * 10\n    for i in range(12):\n        l = [l] * 10\n    return {'l': l}";
    assert!(once(src, json!({}))
        .unwrap_err()
        .contains("too many values"));
    assert!(once(
        "class dict:\n    pass\ndef rule(state, now):\n    return dict()",
        json!({})
    )
    .is_err());
}
