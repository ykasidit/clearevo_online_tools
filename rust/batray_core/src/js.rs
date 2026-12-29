//! JavaScript's numbers and JSON, as the rules were first written: a missing or null value is "not known", a whole
//! number leaves as an integer, toFixed and Math.round round as the page did.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use serde_json::Value;

pub fn at<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).unwrap_or(&Value::Null)
}
pub fn f(v: &Value, k: &str) -> Option<f64> {
    at(v, k).as_f64()
}
/// A time or a count where 0 means "none", as `!x` in the page.
pub fn some(v: &Value, k: &str) -> Option<f64> {
    f(v, k).filter(|x| *x != 0.0)
}
pub fn b(v: &Value, k: &str) -> bool {
    truthy(at(v, k))
}
pub fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    at(v, k).as_str().unwrap_or("")
}
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(x) => *x,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(t) => !t.is_empty(),
        _ => true,
    }
}
pub fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], |a| a)
}
pub fn num(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9e15 {
        Value::from(x as i64)
    } else {
        serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number)
    }
}
pub fn opt(x: Option<f64>) -> Value {
    x.map_or(Value::Null, num)
}
pub fn round(x: f64) -> f64 {
    jkbms::js_round(x)
}
/// Number(x) of the page: a number, or a text that is one.
pub fn number(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::Bool(x) => Some(f64::from(u8::from(*x))),
        Value::Null => Some(0.0),
        Value::String(t) if t.trim().is_empty() => Some(0.0),
        Value::String(t) => t.trim().parse().ok().filter(|x: &f64| x.is_finite()),
        _ => None,
    }
}
/// String(x) of a number (no exponent forms: no value here is that large or small).
pub fn text(x: f64) -> String {
    if x.fract() == 0.0 && x.abs() < 9e15 {
        format!("{}", x as i64)
    } else {
        format!("{x}")
    }
}
/// toFixed: an exact tie goes away from zero (Rust's own goes to the even digit).
pub fn fixed(x: f64, d: usize) -> String {
    let p = 10f64.powi(d as i32);
    let up = (x * 2f64.powi(d as i32 + 1)).fract() == 0.0 && (x.abs() * p).fract() == 0.5;
    if up {
        format!("{:.*}", d, x.signum() * ((x.abs() * p).ceil() / p))
    } else {
        format!("{:.*}", d, x)
    }
}
