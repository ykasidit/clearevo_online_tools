//! Review round 2: one failing test per finding.
use py_rules::{read, run};
use serde_json::json;

/// Q1: "An error is Python's own text, with the line" (README). What the clock, a sleep or chance raise since round 1 has
/// none: in a long rule nobody finds which line it was.
#[test]
fn q1_a_refused_clock_is_said_with_its_line() {
    for (module, what) in [
        ("time", "time.time()"),
        ("time", "time.sleep(1)"),
        ("datetime", "datetime.date.today()"),
        ("random", "random.random()"),
    ] {
        let src =
            format!("import {module}\ndef rule(state, now):\n    x = {what}\n    return state");
        let e = run(&mut read(&src).unwrap(), &json!({}), &json!({})).unwrap_err();
        assert!(e.contains("NotImplementedError"), "{e}");
        assert!(e.contains("line 3"), "{what}: no line in \"{e}\"");
    }
}
