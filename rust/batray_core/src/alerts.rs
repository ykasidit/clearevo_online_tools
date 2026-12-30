//! Alert rules of one battery: a rule fires after its condition held for holdS, again every REPEAT_S while it holds, and
//! says "recovered" once. State and settings go in and come out as JSON; hourOfDay is the local time of the caller.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::js::{at, b, f, fixed, num, number, opt, round, s, text, truthy};
use serde_json::{json, Map, Value};

struct Rule {
    id: &'static str,
    value: f64,
    hold_s: f64,
    priority: i64,
    unit: &'static str,
    kind: &'static str,
    tag: &'static str,
}
const fn rule(
    id: &'static str,
    value: f64,
    hold_s: f64,
    priority: i64,
    unit: &'static str,
    kind: &'static str,
    tag: &'static str,
) -> Rule {
    Rule {
        id,
        value,
        hold_s,
        priority,
        unit,
        kind,
        tag,
    }
}
const RULES: [Rule; 6] = [
    rule("socLow", 40.0, 300.0, 3, "%", "below", "battery"),
    rule(
        "socCritical",
        25.0,
        120.0,
        5,
        "%",
        "below",
        "rotating_light",
    ),
    rule("noCharge", 1.0, 1800.0, 4, "A", "noChargeDaylight", "sunny"),
    rule("cellDelta", 0.10, 600.0, 3, "V", "above", "warning"),
    rule("silent", 300.0, 0.0, 4, "s", "silent", "no_entry"),
    rule("bmsAlarm", 0.0, 10.0, 5, "", "alarm", "rotating_light"),
];
pub const REPEAT_S: f64 = 1800.0;
pub const DAY_FROM_H: f64 = 9.0; // "no charge" is odd only between these hours
pub const DAY_TO_H: f64 = 15.0;
pub const FULL_SOC: f64 = 95.0; // nothing to charge
pub const FRESH_S: f64 = 120.0; // an older reading is not judged; the silent rule speaks for the gap
pub const GAP_S: f64 = 300.0; // no reading for this long: what was held is forgotten
pub const TICK_GAP_S: f64 = 150.0; // a longer gap between ticks: the watcher slept, not the BMS

pub fn constants() -> Value {
    let rules: Vec<Value> = RULES.iter().map(|r| json!({"id": r.id, "on": true, "value": num(r.value), "holdS": num(r.hold_s), "priority": r.priority, "unit": r.unit, "kind": r.kind, "tag": r.tag})).collect();
    json!({"RULES": rules, "REPEAT_S": num(REPEAT_S), "DAYLIGHT": {"fromH": num(DAY_FROM_H), "toH": num(DAY_TO_H)}, "FULL_SOC": num(FULL_SOC), "FRESH_S": num(FRESH_S), "TICK_GAP_S": num(TICK_GAP_S)})
}

/// Stored settings over the defaults; unknown keys and unusable values are left out.
pub fn settings(st: &Value) -> Value {
    let flag = |v: &Value, k: &str, d: bool| at(v, k).as_bool().unwrap_or(d);
    let (ch, n, w, e, r) = (
        at(st, "channels"),
        at(st, "ntfy"),
        at(st, "watchdog"),
        at(st, "events"),
        at(st, "rules"),
    );
    let words = |k: &str, d: &str| {
        at(n, k)
            .as_str()
            .map_or(d.to_string(), |t| t.trim().to_string())
    };
    let mut rules = Map::new();
    for x in &RULES {
        let c = at(r, x.id);
        let given = |k: &str| c.get(k).and_then(number);
        let on = if truthy(c) { b(c, "on") } else { true };
        rules.insert(x.id.into(), json!({"on": on, "value": num(given("value").unwrap_or(x.value)), "holdS": num(given("holdS").map_or(x.hold_s, |h| h.max(0.0)))}));
    }
    let timeout = w
        .get("timeoutS")
        .and_then(number)
        .map_or(600.0, |t| t.clamp(120.0, 86_400.0));
    let mut events = json!({"viewers": flag(e, "viewers", true), "reader": flag(e, "reader", true), "net": flag(e, "net", true)});
    if let Some(p) = at(e, "phone").as_bool() {
        events["phone"] = p.into(); // the Android app's: this phone unplugged or low
    }
    json!({
        "channels": {"ntfy": b(ch, "ntfy"), "chrome": b(ch, "chrome")},
        "ntfy": {"server": words("server", "https://ntfy.sh"), "topic": words("topic", ""), "token": words("token", "")},
        "watchdog": {"on": b(w, "on"), "timeoutS": num(timeout)},
        "events": events,
        "rules": rules,
    })
}

/// What the rules judge of a battery. d = its reading or null; ageS = since it came (null: never). ownLinkDown: a viewer
/// whose own link is down cannot judge the battery's silence.
pub fn sample(d: &Value, age_s: Option<f64>, connected: bool, own_link_down: bool) -> Value {
    let bits = f(d, "errors").unwrap_or(0.0);
    json!({"soc": at(d, "soc"), "current": at(d, "current"), "cellDelta": at(d, "cellDelta"), "ageS": age_s.map(num), "connected": connected, "ownLinkDown": own_link_down,
        "alarm": crate::link::fault_names(bits, crate::link::NEWS_BITS).join(", ")})
}

pub fn holds(kind: &str, value: f64, sample: &Value, hour: f64) -> bool {
    match kind {
        "below" => f(sample, "soc").is_some_and(|x| x < value),
        "above" => f(sample, "cellDelta").is_some_and(|x| x > value),
        "noChargeDaylight" => {
            (DAY_FROM_H..DAY_TO_H).contains(&hour)
                && f(sample, "soc").is_none_or(|x| x < FULL_SOC)
                && f(sample, "current").is_some_and(|x| x < value)
        }
        "silent" => f(sample, "ageS").is_some_and(|x| x > value),
        "alarm" => b(sample, "alarm"),
        _ => false,
    }
}

fn event(r: &Rule, cfg: &Value, what: &str, sample: &Value) -> Value {
    let back = what == "recover";
    json!({"rule": r.id, "event": what, "priority": if back { 2 } else { r.priority }, "tag": if back { "white_check_mark" } else { r.tag },
        "value": at(cfg, "value"), "holdS": at(cfg, "holdS"), "sample": sample})
}

/// One look at one battery. st = {lastTick, rules: {id: {since, firedAt, lastAt}}} (null: none yet); awake = {lastAbleAt,
/// awakeSince} is shared by all batteries. -> {st, awake, events}
pub fn tick(set: &Value, st: &Value, awake: &Value, sample: &Value, now: f64, hour: f64) -> Value {
    let able = !b(sample, "ownLinkDown");
    let gap = TICK_GAP_S * 1000.0;
    let (mut able_at, mut since_awake) = (f(awake, "lastAbleAt"), f(awake, "awakeSince"));
    if able {
        if able_at.is_none_or(|t| now - t > gap) {
            since_awake = Some(now);
        }
        able_at = Some(now);
    }
    let woke = f(st, "lastTick").is_some_and(|t| now - t > gap);
    let fresh = able && f(sample, "ageS").is_some_and(|x| x <= FRESH_S);
    let watched_s = since_awake.map_or(0.0, |t| (now - t) / 1000.0);
    let (mut rules, mut events) = (
        at(st, "rules").as_object().cloned().unwrap_or_default(),
        Vec::new(),
    );
    for r in &RULES {
        let cfg = at(at(set, "rules"), r.id);
        let old = rules.get(r.id).cloned();
        let o = old.as_ref().unwrap_or(&Value::Null);
        let (mut since, mut fired, mut last) = (f(o, "since"), f(o, "firedAt"), f(o, "lastAt"));
        // time asleep is nobody's: holds and repeats start again at the wake
        if woke {
            since = since.map(|_| now);
            last = last.map(|_| now);
        }
        let silent = r.kind == "silent";
        let mut keep = woke || old.is_some();
        if silent && !able {
            // our own link is down: the BMS cannot be judged
        } else if !silent && !fresh {
            // not judged. A weak link's short gaps do not start a hold again (it would never fire); a long one does
            if fired.is_none() && !f(sample, "ageS").is_some_and(|x| x <= GAP_S) {
                since = None;
            }
        } else {
            keep = true;
            let value = f(cfg, "value").unwrap_or(r.value);
            if b(cfg, "on") && holds(r.kind, value, sample, hour) && (!silent || watched_s > value)
            {
                let from = *since.get_or_insert(now);
                if fired.is_none() && (now - from) / 1000.0 >= f(cfg, "holdS").unwrap_or(r.hold_s) {
                    (fired, last) = (Some(now), Some(now));
                    events.push(event(r, cfg, "fire", sample));
                } else if fired.is_some() && last.is_none_or(|t| now - t >= REPEAT_S * 1000.0) {
                    last = Some(now);
                    events.push(event(r, cfg, "repeat", sample));
                }
            } else {
                if fired.is_some() {
                    events.push(event(r, cfg, "recover", sample));
                }
                (since, fired, last) = (None, None, None);
            }
        }
        if keep {
            rules.insert(
                r.id.into(),
                json!({"since": opt(since), "firedAt": opt(fired), "lastAt": opt(last)}),
            );
        }
    }
    json!({"st": {"lastTick": num(now), "rules": rules}, "awake": {"lastAbleAt": opt(able_at), "awakeSince": opt(since_awake)}, "events": events})
}

/// The values of an event as text; "-" = not known.
pub fn shown(sample: &Value) -> Value {
    json!({"soc": f(sample, "soc").map_or("-".to_string(), |x| format!("{}%", text(x))),
        "cur": f(sample, "current").map_or("-".to_string(), |x| format!("{} A", fixed(x, 1))),
        "dv": f(sample, "cellDelta").map_or("-".to_string(), |x| format!("{} mV", text(round(x * 1000.0)))),
        "alarm": if b(sample, "alarm") { s(sample, "alarm") } else { "-" }})
}

/// {title, body} of an event in English or Thai (test/batray_core.test.js holds these to the page's own table).
pub fn words(ev: &Value, name: &str, lang: &str) -> Value {
    let v = shown(at(ev, "sample"));
    let (soc, cur, dv, alarm) = (s(&v, "soc"), s(&v, "cur"), s(&v, "dv"), s(&v, "alarm"));
    let (value, hold_min) = (
        f(ev, "value").unwrap_or(0.0),
        text(round(f(ev, "holdS").unwrap_or(0.0) / 60.0)),
    );
    let (limit, mv, min) = (
        text(value),
        text(round(value * 1000.0)),
        text(round(value / 60.0)),
    );
    let (th, id, back) = (lang == "th", s(ev, "rule"), s(ev, "event") == "recover");
    let with = |t: &str| {
        if cur == "-" {
            String::new()
        } else {
            format!("{t}{cur}")
        }
    };
    let body = match (id, th) {
        ("socLow", false) => format!("Battery {soc} (below {limit}%{})", with(", current ")),
        ("socCritical", false) => format!(
            "Battery critically low: {soc} (below {limit}%{})",
            with(", current ")
        ),
        ("noCharge", false) => {
            format!("Not charging in daylight: current {cur} for {hold_min} min, battery {soc}")
        }
        ("cellDelta", false) => format!("Cell voltage spread {dv} (above {mv} mV)"),
        ("silent", false) => {
            format!("No data from the BMS for over {min} min (Bluetooth dropped or the BMS is off)")
        }
        ("bmsAlarm", false) => format!("BMS alarm: {alarm}"),
        ("socLow", true) => format!("แบตเตอรี่ {soc} (ต่ำกว่า {limit}%{})", with(" กระแส ")),
        ("socCritical", true) => {
            format!("แบตเตอรี่ต่ำวิกฤต: {soc} (ต่ำกว่า {limit}%{})", with(" กระแส "))
        }
        ("noCharge", true) => {
            format!("กลางวันแต่ไม่ชาร์จ: กระแส {cur} มา {hold_min} นาที แบตเตอรี่ {soc}")
        }
        ("cellDelta", true) => format!("แรงดันเซลล์ต่างกัน {dv} (เกิน {mv} mV)"),
        ("silent", true) => format!("ไม่มีข้อมูลจาก BMS นานเกิน {min} นาที (บลูทูธหลุดหรือ BMS ปิด)"),
        ("bmsAlarm", true) => format!("BMS เตือน: {alarm}"),
        _ => id.to_string(),
    };
    match (back, th) {
        (false, _) => json!({"title": format!("BatRay: {name}"), "body": body}),
        (true, false) => {
            json!({"title": format!("BatRay: {name} recovered"), "body": format!("Recovered - {body}")})
        }
        (true, true) => {
            json!({"title": format!("BatRay: {name} กลับสู่ปกติ"), "body": format!("กลับสู่ปกติแล้ว - {body}")})
        }
    }
}

/// An ntfy server address and topic that can be posted to.
pub fn ntfy_ok(n: &Value) -> bool {
    let host = s(n, "server")
        .strip_prefix("https://")
        .or_else(|| s(n, "server").strip_prefix("http://"));
    let topic = s(n, "topic");
    host.is_some_and(|h| !h.is_empty() && !h.chars().any(|c| c == '/' || c.is_whitespace()))
        && (1..=64).contains(&topic.len())
        && topic
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
