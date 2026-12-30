//! BatRay's rules, pure: no IO, no clock, no state of its own (state goes in and comes back as JSON). The page loads it as
//! WebAssembly (core.js), the Android service links it; both call through `call`, so a rule exists once.
//!
//! Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
//! version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![forbid(unsafe_code)]

pub mod alerts;
pub mod cutoff;
pub mod eta;
pub mod history;
pub mod js;
pub mod link;
pub mod share;
pub mod sql;
pub mod status;
pub mod words;

use js::{num, opt};
use serde_json::{json, Value};

/// {"f": name, "a": [arguments]} -> {"r": answer} or {"e": why}.
pub fn call(input: &str) -> String {
    let r = serde_json::from_str::<Value>(input)
        .map_err(|e| e.to_string())
        .and_then(|v| {
            let a = js::list(js::at(&v, "a")).to_vec();
            run(js::s(&v, "f"), &a)
        });
    match r {
        Ok(v) => json!({ "r": v }),
        Err(e) => json!({ "e": e }),
    }
    .to_string()
}

fn run(name: &str, a: &[Value]) -> Result<Value, String> {
    let v = |i: usize| a.get(i).unwrap_or(&Value::Null);
    let n = |i: usize| v(i).as_f64();
    let need = |i: usize| n(i).ok_or_else(|| format!("{name}: argument {i} is not a number"));
    let t = |i: usize| v(i).as_str().unwrap_or("");
    let or = |i: usize, d: f64| n(i).unwrap_or(d);
    Ok(match name {
        "constants" => {
            json!({"link": link::constants(), "alerts": alerts::constants(), "history": history::constants(), "share": share::constants(), "sql": sql::all(), "cutoff": cutoff::constants(),
            "status": {"STATUS_EVERY_MS": num(status::EVERY_MS), "PHONE_LOW_PCT": num(status::PHONE_LOW_PCT), "LINK_WINDOW_MS": num(status::LINK_WINDOW_MS), "LINK_WEAK_DROPS": num(status::LINK_WEAK_DROPS), "LINK_MAX_EVENTS": status::LINK_MAX_EVENTS}})
        }

        "link_step" => link::step(v(0), v(1)),
        "link_gone" => link::gone(
            n(0).filter(|x| *x != 0.0),
            n(1).filter(|x| *x != 0.0),
            need(2)?,
            or(3, link::STALE_MS),
            or(4, link::STARTUP_MS),
        )
        .into(),
        "link_nudge" => link::nudge(
            n(0).filter(|x| *x != 0.0),
            n(1).filter(|x| *x != 0.0),
            n(2),
            need(3)?,
            or(4, link::NUDGE_MS),
        )
        .into(),
        "link_ask" => link::startup_ask(
            n(0).filter(|x| *x != 0.0),
            n(1).filter(|x| *x != 0.0),
            need(2)?,
            or(3, link::NUDGE_MS),
            n(4),
            or(5, 0.0),
            or(6, link::STARTUP_QUICK_MS),
        )
        .into(),
        "backoff_s" => num(link::backoff_s(need(0)?, n(1))),
        "after_end" => link::after_end(t(0), v(1)),
        "fault_names" => link::fault_names(or(0, 0.0), or(1, 0.0) as i64 as u32).into(),

        "status" => status::snapshot(v(0)),
        "status_changed" => status::changed(v(0), v(1)).into(),
        "status_due" => status::due(v(0)).into(),
        "checklist" => status::checklist(v(0)),
        "say" => words::say(t(0), t(1), v(2)).into(),
        "phone_power" => status::phone_power(v(0), v(1)),
        "last_hour" => status::prune(js::list(v(0)), need(1)?)
            .into_iter()
            .map(num)
            .collect(),

        "alert_settings" => alerts::settings(v(0)),
        "alert_holds" => alerts::holds(t(0), or(1, 0.0), v(2), or(3, 0.0)).into(),
        "alert_tick" => alerts::tick(v(0), v(1), v(2), v(3), need(4)?, or(5, 0.0)),
        "alert_words" => alerts::words(v(0), t(1), t(2)),
        "alert_shown" => alerts::shown(v(0)),
        "ntfy_ok" => alerts::ntfy_ok(v(0)).into(),

        "day_key" => history::day_key(need(0)?).into(),
        "day_start_ms" => history::day_start_ms(t(0)).into(),
        "days_in_range" => history::days_in_range(need(0)?, need(1)?).into(),
        "row_due" => history::row_due(n(0), need(1)?, or(2, history::MIN_ROW_MS)).into(),
        "row" => history::row(t(0), v(1), need(2)?),
        "id_mark" => history::id_mark(t(0), t(1)).into(),
        "id_reserve" => history::id_reserve(
            v(0).as_i64(),
            v(1).as_i64().unwrap_or(0),
            v(2).as_i64().unwrap_or(history::ID_BLOCK),
        )
        .into(),
        "transfer_plan" => {
            history::transfer_plan(v(0), v(1), v(2).as_i64().unwrap_or(history::XFER_MAX_ROWS))
        }
        "ask_delay_ms" => num(history::ask_delay_ms(
            n(0),
            need(1)?,
            or(2, history::ASK_GAP_MS),
        )),
        "queue_merge" => history::queue_merge(v(0), v(1), v(2), or(3, 1.0).max(0.0) as usize),
        "retention" => history::retention(
            v(0),
            t(1),
            or(2, 0.0),
            or(3, 0.0),
            or(4, history::HEADROOM_BYTES),
        )
        .into(),
        "quota" => history::quota(v(0), t(1)),
        "is_corrupt" => history::is_corrupt(t(0)).into(),

        "data_due" => {
            share::data_due(or(0, 0.0), n(1), need(2)?, or(3, share::IDLE_PUBLISH_MS)).into()
        }
        "socket" => share::socket(need(0)?, need(1)?, need(2)?),
        "admit" => share::admit(v(0), t(1), need(2)?),
        "log_ask" => share::log_ask(
            js::truthy(v(0)),
            t(1),
            or(2, 0.0),
            need(3)?,
            or(4, share::LOG_REQ_MIN_MS),
        )
        .into(),
        "due" => share::due(v(0), v(1)),
        "cut_tol" => num(cutoff::tol(need(0)?)),
        "cut_args" => cutoff::args(need(0)?).into_iter().map(num).collect(),
        "cut_stopped" => cutoff::stopped(need(0)?, need(1)?).into(),
        "cut_day" => cutoff::day_from_rows(v(0), t(1), need(2)?),
        "cut_learn" => cutoff::learn(v(0), n(1)),
        "cut_setting" => cutoff::setting(v(0)),
        "cut_viewer" => cutoff::viewer(v(0), v(1)),
        "cut_effective" => cutoff::effective(v(0)),
        "time_to_go" => eta::time_to_go(v(0)),
        "split_hours" => eta::split(n(0)),
        "ema" => eta::ema(v(0), n(1), need(2)?, or(3, eta::EMA_TAU_S)),
        "opt" => opt(n(0)),
        _ => return Err(format!("no such rule: {name}")),
    })
}
