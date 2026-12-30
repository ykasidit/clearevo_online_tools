//! Smart plugs on the person's own network: Shelly, Sonoff (eWeLink) and Tuya, spoken locally. What to send and what an
//! answer means; sockets, the search of the network, clock and random bytes are the caller's. Keys and passwords come in
//! and go into the sealed message only: they are in no answer, error or Debug output of this crate.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![forbid(unsafe_code)]
pub mod ble;
pub mod mdns;
pub mod shelly;
pub mod shelly_ble;
pub mod sonoff;
pub mod sonoff_ble;
pub mod tuya;
pub mod tuya_ble;

pub use rand_core;
use serde_json::{json, Value};

const NONE: &Value = &Value::Null;

pub(crate) fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// The rules that keep no state, by name: {f, a: [..]} -> {r} or {e}. Tuya's link keeps state: tuya::Plug.
pub fn call(input: &str) -> String {
    let r = serde_json::from_str::<Value>(input)
        .map_err(|_| "not a call".to_string())
        .and_then(|c| run(&c));
    match r {
        Ok(v) => json!({ "r": v }),
        Err(e) => json!({ "e": e }),
    }
    .to_string()
}

fn run(c: &Value) -> Result<Value, String> {
    let v = |i: usize| c["a"].get(i).unwrap_or(NONE);
    let t = |i: usize| v(i).as_str().unwrap_or("");
    Ok(match c["f"].as_str().unwrap_or("") {
        "services" => {
            json!({"mdns": [shelly::MDNS, shelly::MDNS_OLD, sonoff::MDNS], "udp": tuya::PORTS})
        }
        "shelly_who" => shelly::who(v(0)),
        "shelly_state" => shelly::state(v(0)),
        "shelly_status" => shelly::ask_status(v(0).as_u64().unwrap_or(2)),
        "shelly_set" => shelly::set(
            v(0).as_u64().unwrap_or(2),
            v(1).as_u64().ok_or("which switch?")?,
            v(2).as_bool().ok_or("on or off?")?,
        ),
        "shelly_challenge" => shelly::challenge(t(0)),
        "shelly_auth" => shelly::auth(v(0), t(1), v(2).as_u64().unwrap_or(1), t(3), t(4), t(5))
            .ok_or("not a challenge this can answer")?,
        "sonoff_found" => sonoff::found(v(0), t(1))?,
        "sonoff_ask" => sonoff::ask(v(0), t(1), t(2), v(3))?,
        "sonoff_answer" => sonoff::answer(v(0), t(1))?,
        f => return Err(format!("no rule {f}")),
    })
}
