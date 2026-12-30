//! The person's own rules, in Python: one pure function
//!
//! ```python
//! def rule(state, now):
//!     if now["soc"] < 20:
//!         return {**state, "heater": False}
//!     return state
//! ```
//!
//! new_state = rule(state, measurements). The state is what the rule wants (heater off) and whatever it wants to remember;
//! the caller keeps it, gives it back the next time, and does the switching. The function reaches nothing else: no file, no
//! network, no clock (the time is a measurement), no dice; it cannot sleep.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![forbid(unsafe_code)]
use monty::{MontyRun, RunProgress};
use monty_types::{
    CompileOptions, DateTimeSource, ExcType, ExtFunctionResult, MontyException, MontyObject,
    NameLookupResult, ObjectRef, OsFunctionCall, OsPolicy, PrintWriter, RandomStart,
    ResourceLimits, ResourceTracker, SleepMode,
};
use serde_json::{json, Map, Value};
use std::time::Duration;

pub const SOURCE_MAX: usize = 16_384;
pub const RUN_MAX: Duration = Duration::from_millis(200); // a rule takes well under one
const DEEP: usize = 16; // dicts and lists in each other
const CALLS: usize = 64;
const PAUSES: usize = 1_000; // a pause is not in RUN_MAX
const ITEMS: usize = 10_000; // values in one new state

/// A new state is made of the two dicts alone: the clock, sleeping and chance raise NotImplementedError.
fn nothing_else() -> OsPolicy {
    OsPolicy {
        datetime: DateTimeSource::CallHost,
        sleep: SleepMode::CallHost,
        random_start: RandomStart::CallHost,
        ..OsPolicy::default()
    }
}

#[derive(Debug)]
pub struct Rule(MontyRun);

/// Reads a rule. The error is Python's own, with the line.
pub fn read(source: &str) -> Result<Rule, String> {
    if source.len() > SOURCE_MAX {
        return Err("too long a rule".into());
    }
    let py = |s: String, names| {
        MontyRun::new(s, "rule.py", names, CompileOptions::default()).map_err(|e| e.to_string())
    };
    py(source.into(), Vec::new())?; // on its own first: an error is on one of the person's lines
    let names = ["_the_state", "_the_now"]; // no name of theirs is in the way
    let s = format!("{source}\n\nrule({}, {})\n", names[0], names[1]);
    py(s, names.map(String::from).to_vec()).map(|r| Rule(r.with_os_policy(nothing_else())))
}

/// new_state = rule(state, now): both and the answer are JSON objects.
pub fn run(r: &mut Rule, state: &Value, now: &Value) -> Result<Value, String> {
    if !state.is_object() || !now.is_object() {
        return Err("state and measurements are dicts".into());
    }
    let l = ResourceLimits {
        max_feed_duration: Some(RUN_MAX),
        max_recursion_depth: CALLS,
        ..ResourceLimits::default()
    };
    let a = vec![give(state), give(now)];
    let err = |e: MontyException| e.to_string();
    let quiet = || PrintWriter::Disabled;
    let mut p =
        r.0.clone()
            .start(a, ResourceTracker::new(l), quiet())
            .map_err(err)?;
    // it stops at whatever would leave the function: refused there, so that the error has its line
    let mut left = PAUSES;
    let out = loop {
        left -= 1;
        if left == 0 {
            return Err(
                "TimeoutError: over the limit of names that are not there: a loop without an end?"
                    .into(),
            );
        }
        let no = |what: String| {
            let why = format!("{what}: a rule has only its state and the measurements");
            MontyException::new(ExcType::NotImplementedError, Some(why))
        };
        p = match p {
            RunProgress::Complete(v) => break v,
            RunProgress::NameLookup(x) => x.resume(NameLookupResult::Undefined, quiet()),
            RunProgress::OsCall(x) if matches!(x.function_call, OsFunctionCall::Import(_)) => {
                x.resume_with(quiet(), |c| c.no_handler_result()) // ImportError, which a rule may catch
            }
            RunProgress::OsCall(x) => {
                let e = no(x.function_call.to_string());
                x.abort(e, quiet())
            }
            RunProgress::FunctionCall(x) => {
                let name = x.function_name.clone();
                x.resume(ExtFunctionResult::NotFound(name), quiet())
            }
            RunProgress::ResolveFutures(x) => x.abort(no("waiting".into()), quiet()),
        }
        .map_err(err)?;
    };
    let v = take(out.as_ref(), 0, &mut ITEMS.clone())?;
    if !v.is_object() {
        return Err("a rule returns the new state, a dict".into());
    }
    Ok(v)
}

fn give(v: &Value) -> MontyObject {
    match v {
        Value::Null => MontyObject::none(),
        Value::Bool(b) => MontyObject::bool(*b),
        Value::Number(n) => match (n.as_i64(), n.as_u64()) {
            (Some(n), _) => MontyObject::int(n),
            (_, Some(n)) => MontyObject::bigint(n.into()),
            _ => MontyObject::float(n.as_f64().unwrap_or(f64::NAN)),
        },
        Value::String(s) => MontyObject::string(s.clone()),
        Value::Array(l) => MontyObject::list(l.iter().map(give)),
        Value::Object(m) => MontyObject::dict(
            m.iter()
                .map(|(k, v)| (MontyObject::string(k.clone()), give(v))),
        ),
    }
}
fn take(o: ObjectRef<'_>, deep: usize, left: &mut usize) -> Result<Value, String> {
    let no = |what: &str| {
        Err(format!(
            "the new state holds {what}: only numbers, texts, True, False, None, lists and dicts"
        ))
    };
    if deep > DEEP {
        return no("too many dicts in each other");
    }
    if *left == 0 {
        return no("too many values");
    }
    *left -= 1;
    match o.type_name() {
        "NoneType" => Ok(Value::Null),
        "bool" => Ok(o.as_bool().into()),
        "int" => o
            .as_int()
            .map_or_else(|| no("too big a number"), |n| Ok(n.into())),
        "float" => match o.as_float() {
            Some(x) if x.is_finite() => Ok(json!(x)),
            _ => no("a number that is none (nan or inf)"),
        },
        "str" => Ok(o.as_str().into()),
        "list" | "tuple" => o
            .items()
            .unwrap_or_default()
            .into_iter()
            .map(|x| take(x, deep + 1, left))
            .collect(),
        "dict" => {
            let mut m = Map::new();
            for (k, v) in o.pairs().unwrap_or_default() {
                let Some(k) = k.as_str() else {
                    return no("a key that is no text");
                };
                m.insert(k.into(), take(v, deep + 1, left)?);
            }
            Ok(m.into())
        }
        t => no(t),
    }
}
