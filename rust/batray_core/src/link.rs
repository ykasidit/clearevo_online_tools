//! One Bluetooth link to a JK BMS: what to do on it now, and how long to wait after it ended. Why each number is what it
//! is stands beside the page's exports in jkbms.js and conn-logic.js (the owner's logs of 2026-09 to 2026-11).
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::js::{at, b, f, num, round, s, some};
use serde_json::{json, Value};

pub const STALE_MS: f64 = 12_000.0;
pub const STARTUP_MS: f64 = 20_000.0;
pub const NUDGE_MS: f64 = 3000.0;
pub const HANDSHAKE_WAIT_MS: f64 = 1500.0;
pub const STARTUP_QUICK_MS: f64 = 1000.0;
pub const STARTUP_QUICK_ASKS: f64 = 3.0;
pub const RECONNECT_MAX_S: f64 = 60.0;
pub const CONNECT_TRIES: i64 = 3;
pub const CONNECT_GAP_MS: i64 = 1500;

/// Bits of the fault line that are news, not faults: "fully charged", the GPS module, the password reminder.
pub const NEWS_BITS: u32 = 1 << 4 | 1 << 18 | 1 << 19 | 1 << 28;

pub fn constants() -> Value {
    json!({"STALE_MS": num(STALE_MS), "STARTUP_MS": num(STARTUP_MS), "NUDGE_MS": num(NUDGE_MS), "HANDSHAKE_WAIT_MS": num(HANDSHAKE_WAIT_MS),
        "STARTUP_QUICK_MS": num(STARTUP_QUICK_MS), "STARTUP_QUICK_ASKS": num(STARTUP_QUICK_ASKS), "RECONNECT_MAX_S": num(RECONNECT_MAX_S),
        "ERROR_BITS": jkbms::ERROR_BITS, "RESET_MAX_WAIT_MS": num(RESET_MAX_WAIT_MS), "NEWS_BITS": NEWS_BITS, "CONNECT_TRIES": CONNECT_TRIES, "CONNECT_GAP_MS": CONNECT_GAP_MS})
}

/// Gone: quiet past the limit once this link gave data, or up without any for startup_ms. A frame older than the
/// link's own connect is the previous link's; no connect time = no link to judge.
pub fn gone(
    last: Option<f64>,
    connected: Option<f64>,
    now: f64,
    stale_ms: f64,
    startup_ms: f64,
) -> bool {
    let Some(up) = connected else { return false };
    match last.filter(|t| *t >= up) {
        Some(t) => now - t > stale_ms,
        None => now - up > startup_ms,
    }
}

/// Until cell info flows the clock runs from the last ask: this BMS can chat for seconds without streaming.
pub fn startup_ask(
    first_cell: Option<f64>,
    asked: Option<f64>,
    now: f64,
    every_ms: f64,
    settings: Option<f64>,
    asks: f64,
    quick_ms: f64,
) -> bool {
    let (None, Some(asked)) = (first_cell, asked) else {
        return false;
    };
    let served = settings.is_some_and(|t| t >= asked);
    now - asked
        >= if !served && asks < STARTUP_QUICK_ASKS {
            quick_ms
        } else {
            every_ms
        }
}

pub fn nudge(
    last_rx: Option<f64>,
    connected: Option<f64>,
    nudged: Option<f64>,
    now: f64,
    quiet_ms: f64,
) -> bool {
    last_rx
        .or(connected)
        .is_some_and(|since| now - since.max(nudged.unwrap_or(0.0)) >= quiet_ms)
}

/// One look at a link that is up: stall | handshake | ask | nudge | null.
pub fn step(l: &Value, o: &Value) -> Value {
    let lim = |k: &str, d: f64| f(o, k).unwrap_or(d);
    let (now, up) = (f(l, "now").unwrap_or(0.0), some(l, "connectedAt"));
    let (data, rx, nudge_ms) = (
        some(l, "lastDataAt"),
        some(l, "lastRxAt"),
        lim("nudgeMs", NUDGE_MS),
    );
    let up0 = up.unwrap_or(0.0);
    if gone(
        data,
        up,
        now,
        lim("staleMs", STALE_MS),
        lim("startupMs", STARTUP_MS),
    ) {
        return json!({"act": "stall", "ageS": num(round((now - data.unwrap_or(up0)) / 1000.0))});
    }
    let asked = f(l, "askedAt");
    if asked.is_none() {
        return json!({"act": if b(l, "info") || now - up0 >= lim("handshakeMs", HANDSHAKE_WAIT_MS) { Some("handshake") } else { None }});
    }
    if startup_ask(
        some(l, "firstCellAt"),
        some(l, "askedAt"),
        now,
        nudge_ms,
        f(l, "settingsAt"),
        f(l, "asks").unwrap_or(0.0),
        lim("quickMs", STARTUP_QUICK_MS),
    ) {
        return json!({"act": "ask"});
    }
    if !at(l, "firstCellAt").is_null() && nudge(rx, up, asked, now, nudge_ms) {
        return json!({"act": "nudge", "quietS": num(round((now - rx.unwrap_or(up0)) / 1000.0))});
    }
    json!({"act": null})
}

/// Doubles from the base up to RECONNECT_MAX_S; fails = rounds in a row without a reading (0 counts as 1).
pub fn backoff_s(base: f64, fails: Option<f64>) -> f64 {
    let n = fails.filter(|x| *x != 0.0).unwrap_or(1.0);
    RECONNECT_MAX_S.min(base * 2f64.powf((n - 1.0).clamp(0.0, 6.0)))
}

/// How a round ended -> what comes next: idle, or a countdown of so many seconds.
pub fn after_end(end: &str, o: &Value) -> Value {
    if !b(o, "autoRe") || !b(o, "hasDevice") || (end == "failed" && b(o, "cancelled")) {
        return json!({"next": "idle"});
    }
    let base = match end {
        "failed" if s(o, "origin") == "chooser" => 5.0, // the person stands there with the picker
        "stalled" => 3.0,                               // the BMS is there, only its stream stopped
        _ => 10.0,
    };
    let fails = if o.get("fails").is_none() {
        Some(1.0)
    } else {
        f(o, "fails")
    };
    json!({"next": "countdown", "seconds": num(backoff_s(base, fails))})
}

/// The names of the alarm bits that are set, JK's own words, without the bits in `skip` (reminders and "full").
pub fn fault_names(bits: f64, skip: u32) -> Vec<String> {
    let bits = (bits as i64 as u32) & !skip;
    (0..32)
        .filter(|i| bits >> i & 1 == 1)
        .map(|i| match jkbms::ERROR_BITS[i] {
            "" => format!("bit {i}"),
            t => t.to_string(),
        })
        .collect()
}

// ---- the steps of a connection: what a command means in a phase, whether a failed try is tried again. The loop that
// waits for them is each side's own (conn.js, bms_link.java).

/// Commands: connect (Connect, Add BMS), known (the remembered BMS, the resume), now (Reconnect now), cancel, disconnect,
/// auto-off (auto reconnect unticked), adapter (Bluetooth came back). -> choose (the chooser) | go (connect the device it
/// has) | stop (idle; a link that is up is closed) | short (a short countdown) | sheet (stuck: say why again) | ignore.
pub fn command_in(phase: &str, cmd: &str, has_device: bool) -> &'static str {
    let waits = phase == "idle" || phase == "countdown";
    match (phase, cmd) {
        ("stuck", "connect" | "known" | "now") => "sheet",
        ("stuck", "disconnect") => "stop",
        ("stuck", _) | ("connecting" | "choosing", "connect") => "ignore",
        (_, "connect") => "choose",
        (_, "known") if waits => "go",
        (_, "now") if waits && has_device => "go",
        (_, "cancel" | "disconnect") if phase != "idle" => "stop",
        ("countdown", "auto-off") => "stop",
        ("countdown", "adapter") => "short",
        _ => "ignore",
    }
}
/// The person closed the picker, or the stack was told to stop.
pub fn cancelled(why: &str) -> bool {
    why.to_lowercase().contains("cancel")
}
/// After try n of a round failed: the same round goes on, CONNECT_TRIES at most (Android refuses the first one).
pub fn retry(attempt: f64, why: &str) -> bool {
    let w = why.to_lowercase();
    attempt < CONNECT_TRIES as f64
        && !["cancel", "not found", "no such", "permission"]
            .iter()
            .any(|x| w.contains(x))
}

/// A Bluetooth stack that answers nobody: off and on again (Android 12 and older only) 10 min after the last reading, then
/// 20, 40 .. at most every 2 h. resets = how often since that reading.
pub const RESET_AFTER_MS: f64 = 600_000.0;
pub const RESET_MAX_WAIT_MS: f64 = 7_200_000.0;
pub fn reset_due(now: f64, last_reading: f64, last_reset: f64, resets: f64) -> bool {
    let wait = RESET_MAX_WAIT_MS.min(RESET_AFTER_MS * 2f64.powf(resets.clamp(0.0, 8.0)));
    now - last_reading.max(last_reset) >= wait
}
