//! Review round 3: one failing test per finding.
use py_rules::{read, run};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

fn once(src: &str) -> Result<Value, String> {
    run(&mut read(src)?, &json!({}), &json!({}))
}

/// T1: a module that is not there comes as an OsCall too, and is aborted like the clock. Python's (and until round 3 our)
/// answer is ModuleNotFoundError, with the module's name, and a rule may catch it.
#[test]
fn t1_a_module_that_is_not_there_is_an_import_error() {
    let rule = "def rule(state, now):\n    return {'has': numpy is not None}";
    let e = once(&format!("import numpy\n{rule}")).unwrap_err();
    let named = e.contains("ModuleNotFoundError") && e.contains("numpy'");
    let caught = once(&format!(
        "try:\n    import numpy\nexcept ImportError:\n    numpy = None\n{rule}"
    ));
    assert!(
        named && caught == Ok(json!({"has": false})),
        "{e}\n{caught:?}"
    );
}

/// T2: "A loop without an end is stopped after 200 ms" (README). Each pause for a name is off Monty's clock, so a loop that
/// catches a NameError runs about three times as long as any other.
#[test]
fn t2_a_loop_over_an_unknown_name_ends_as_soon_as_another() {
    let long = |body: &str| -> Duration {
        let src = format!("def rule(state, now):\n    while True:\n        try:\n            {body}\n        except NameError:\n            pass");
        let t = Instant::now();
        assert!(once(&src).unwrap_err().contains("limit"));
        t.elapsed()
    };
    let (other, name) = (long("1 + 1"), long("heat"));
    assert!(name < other * 3 / 2, "{name:?}, another loop {other:?}");
}
