//! The inverter's low-battery cut-off as a battery %, learned from the pack's own stored history, and until then an
//! estimate that says so. An inverter that does not talk to the BMS cuts at its own pack VOLTAGE; where that falls on
//! the % scale differs pack by pack (owner, 2026-11-27: "learn from the history, like a fitness tracker learns each
//! user"), so there is no chemistry curve.
use crate::js::{at, f, list, num, round, s};
use serde_json::{json, Value};

pub const LEARN_DAYS: i64 = 30; // the stored days looked at
pub const MIN_HOURS: f64 = 24.0; // hours of stored readings before anything counts as learned
pub const USE_EVENTS: usize = 5; // the latest cuts that count
pub const GAP_MS: f64 = 300_000.0; // rows further apart are a gap, not hours of readings
pub const STOP_MS: f64 = 30_000.0; // the row after the last discharge row within this: the discharge stopped
pub const DIS_A: f64 = -0.2; // discharging below this current
pub const IDLE_A: f64 = -0.1; // stopped (idle or charging) above it
pub const DROP: f64 = 0.5; // or the load at least halved in one row ...
pub const STANDBY_A: f64 = -2.0; // ... to a draw under this: a motor start that ends at -9 A is not a cut
pub const DEFAULT_PCT: f64 = 10.0;

pub fn constants() -> Value {
    json!({"LEARN_DAYS": LEARN_DAYS, "MIN_HOURS": num(MIN_HOURS), "USE_EVENTS": USE_EVENTS, "GAP_MS": num(GAP_MS), "STOP_MS": num(STOP_MS),
    "DIS_A": num(DIS_A), "IDLE_A": num(IDLE_A), "DROP": num(DROP), "STANDBY_A": num(STANDBY_A)})
}

/// How far above the setting the BMS may still read when the inverter cuts (it measures after the cables, with its own
/// calibration): 1 % of the voltage, at least 0.3 V.
pub fn tol(v: f64) -> f64 {
    (v * 0.01).max(0.3)
}
/// The discharge stopped from one row (i) to the next (ni): idle or charging, or the load at least halved and fell
/// under STANDBY_A, what an inverter draws idling.
pub fn stopped(i: f64, ni: f64) -> bool {
    ni > IDLE_A || (ni > DROP * i && ni > STANDBY_A)
}
fn near(v: f64, volts: f64) -> bool {
    v <= volts + tol(volts) && v >= volts - 2.0 * tol(volts)
}
/// What sql::cut_hours / cut_ends / CUT_LOW are asked with, in their order.
pub fn args(volts: f64) -> [f64; 8] {
    [
        GAP_MS,
        DIS_A,
        IDLE_A,
        DROP,
        STANDBY_A,
        STOP_MS,
        volts + tol(volts),
        volts - 2.0 * tol(volts),
    ]
}

/// One day's facts for `learn` over plain rows of pack p, as the SQL gives them.
pub fn day_from_rows(rows: &Value, p: &str, volts: f64) -> Value {
    let mut rs: Vec<&Value> = list(rows)
        .iter()
        .filter(|r| s(r, "p") == p && f(r, "t").is_some())
        .collect();
    let t = |r: &Value| f(r, "t").unwrap_or(0.0);
    rs.sort_by(|a, b| t(a).total_cmp(&t(b)));
    let (mut ms, mut low, mut ends) = (0.0, None::<(f64, f64)>, Vec::new());
    let mut floor = None::<f64>;
    for (k, r) in rs.iter().enumerate() {
        if k > 0 && t(r) - t(rs[k - 1]) <= GAP_MS {
            ms += t(r) - t(rs[k - 1]);
        }
        let (Some(i), Some(v), Some(soc)) = (f(r, "i"), f(r, "v"), f(r, "soc")) else {
            continue;
        };
        if i >= DIS_A {
            continue;
        }
        if low.is_none_or(|l| v < l.0) {
            low = Some((v, soc));
        }
        if v > volts + tol(volts) {
            floor = Some(floor.map_or(soc, |x| x.min(soc)));
        }
        let Some(n) = rs.get(k + 1) else { continue };
        if f(n, "i").is_some_and(|ni| stopped(i, ni)) && t(n) - t(r) <= STOP_MS && near(v, volts) {
            ends.push(json!({"t": num(t(r)), "soc": num(soc), "v": num(v)}));
        }
    }
    let first = rs
        .first()
        .map(|a| json!({"t": at(a, "t"), "i": at(a, "i")}));
    let last = rs
        .last()
        .map(|z| json!({"t": at(z, "t"), "soc": at(z, "soc"), "v": at(z, "v"), "i": at(z, "i")}));
    json!({"n": rs.len(), "ms": num(ms), "ends": ends, "first": first, "last": last, "low": low.map(|l| json!({"v": num(l.0), "soc": num(l.1)})), "floor": floor.map(num)})
}

/// The cuts of all days (one across midnight stitched from two), the median battery % of the latest USE_EVENTS.
/// -> {ready: true, soc, n, min, max, hours, low} | {ready: false, why: "hours" | "never", hours, low, floor}
pub fn learn(days: &Value, volts: Option<f64>) -> Value {
    let mut l: Vec<&Value> = list(days)
        .iter()
        .filter(|d| at(d, "day").is_string())
        .collect();
    l.sort_by(|a, b| s(a, "day").cmp(s(b, "day")));
    let (mut ms, mut low, mut ev) = (0.0, None::<(f64, f64)>, Vec::<(f64, f64)>::new());
    let floor = l
        .iter()
        .filter_map(|d| f(d, "floor"))
        .reduce(f64::min)
        .map(num);
    for (k, d) in l.iter().enumerate() {
        ms += f(d, "ms").filter(|x| *x > 0.0).unwrap_or(0.0);
        if let (Some(v), Some(soc)) = (f(at(d, "low"), "v"), f(at(d, "low"), "soc")) {
            if low.is_none_or(|x| v < x.0) {
                low = Some((v, soc));
            }
        }
        ev.extend(
            list(at(d, "ends"))
                .iter()
                .filter_map(|e| Some((f(e, "t")?, f(e, "soc")?))),
        );
        let (a, n) = (at(d, "last"), l.get(k + 1).map(|n| at(n, "first")));
        let (Some(t), Some(nt)) = (f(a, "t"), n.and_then(|n| f(n, "t"))) else {
            continue;
        };
        if nt <= t {
            continue;
        }
        if nt - t <= GAP_MS {
            ms += nt - t;
        }
        if let (Some(i), Some(v), Some(soc), Some(ni), Some(volts)) = (
            f(a, "i"),
            f(a, "v"),
            f(a, "soc"),
            n.and_then(|n| f(n, "i")),
            volts,
        ) {
            if i < DIS_A && near(v, volts) && stopped(i, ni) && nt - t <= STOP_MS {
                ev.push((t, soc));
            }
        }
    }
    let hours = ms / 3_600_000.0;
    let low = low.map(|l| json!({"v": num(l.0), "soc": num(l.1)}));
    if ev.is_empty() {
        let why = if hours < MIN_HOURS { "hours" } else { "never" };
        return json!({"ready": false, "why": why, "hours": num(hours), "low": low, "floor": floor});
    }
    ev.sort_by(|a, b| b.0.total_cmp(&a.0));
    ev.truncate(USE_EVENTS);
    let mut socs: Vec<f64> = ev.iter().map(|e| e.1).collect();
    socs.sort_by(f64::total_cmp);
    let (n, m) = (socs.len(), socs.len() / 2);
    let soc = if n % 2 == 1 {
        socs[m]
    } else {
        (socs[m - 1] + socs[m]) / 2.0
    };
    if hours < MIN_HOURS {
        // too little to call it learned, but where it cut is a better estimate than any setting
        return json!({"ready": false, "why": "hours", "hours": num(hours), "low": low, "floor": floor, "cut": num(soc)});
    }
    json!({"ready": true, "soc": num(soc), "n": n, "min": num(round(socs[0])), "max": num(round(socs[n - 1])), "hours": num(hours), "low": low})
}

/// A setting from storage or the reader with sane numbers, or null: {mode: "pct" | "v", pct, v}.
pub fn setting(x: &Value) -> Value {
    if !x.is_object() && !x.is_array() {
        return Value::Null;
    }
    let pct = f(x, "pct").map_or(DEFAULT_PCT, |p| round(p).clamp(0.0, 95.0));
    let v = f(x, "v")
        .filter(|v| *v > 0.0 && *v <= 1000.0)
        .map(|v| num(round(v * 10.0) / 10.0));
    json!({"mode": if s(x, "mode") == "v" { "v" } else { "pct" }, "pct": num(pct), "v": v})
}
/// What a viewer uses: its own setting for this room, else the reader's, else the default.
pub fn viewer(own: &Value, reader: &Value) -> Value {
    let (o, r) = (setting(own), setting(reader));
    let (mut c, from) = if !o.is_null() {
        (o, "own")
    } else if !r.is_null() {
        (r, "reader")
    } else {
        (setting(&json!({})), "default")
    };
    c["from"] = from.into();
    c
}

/// What a reader tells its viewers it has learned at `volts` (it has the whole history), or null.
pub fn told(l: &Value, volts: Option<f64>) -> Value {
    let (Some(v), Some(soc), Some(n)) = (volts.filter(|v| *v > 0.0), f(l, "soc"), f(l, "n")) else {
        return Value::Null;
    };
    if !crate::js::b(l, "ready") || !(0.0..=100.0).contains(&soc) || n < 1.0 {
        return Value::Null;
    }
    let x = |k: &str, or: f64| num(f(l, k).unwrap_or(or));
    json!({"ready": true, "v": num(v), "soc": num(soc), "n": num(n), "min": x("min", round(soc)), "max": x("max", round(soc)), "hours": x("hours", 0.0)})
}
/// What a viewer goes by: the reader's own word when it is about this voltage (both screens show one %), else what its
/// copy of the history says.
pub fn heard(own: &Value, said: &Value, volts: Option<f64>) -> Value {
    let t = told(said, f(said, "v"));
    if !t.is_null() && f(&t, "v") == volts {
        t
    } else {
        own.clone()
    }
}

/// What the time to go and the picture use: {pct (null = not known yet), mode, v, learn, est}. est = a voltage this pack
/// has not learned: the person's own % setting (10 % when they never set one), and never above the lowest % this pack
/// still supplied power at above that voltage (`floor`; `low` is the lowest voltage's %, another thing): evidence, not a
/// bound; where it already cut (`cut`, too few hours to be learned) goes before both - no line through volts and %, an LFP pack is flat and then falls. learn null = the history is still being read.
pub fn effective(o: &Value) -> Value {
    let pct = f(o, "pct");
    if s(o, "mode") != "v" {
        return json!({"pct": num(pct.unwrap_or(0.0)), "mode": "pct", "v": null, "learn": null, "est": false});
    }
    let Some(v) = f(o, "volts").filter(|v| *v > 0.0) else {
        return json!({"pct": null, "mode": "v", "v": null, "learn": null, "est": false});
    };
    let l = at(o, "learn");
    let ready = crate::js::b(l, "ready");
    let at_pct = if ready {
        f(l, "soc").map(round)
    } else if l.is_object() {
        let set = pct.unwrap_or(DEFAULT_PCT);
        let low = || f(l, "floor").map_or(set, |x| set.min(x.floor()).max(0.0));
        Some(f(l, "cut").map_or_else(low, round))
    } else {
        None
    };
    json!({"pct": at_pct.map(num), "mode": "v", "v": num(v), "learn": l, "est": !ready && at_pct.is_some()})
}
