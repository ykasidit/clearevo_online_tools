//! The stored history of a reader: rows, days, ids, what a viewer lacks, what goes when space runs out. One SQLite
//! database per UTC day; the SQL is in sql.rs. The reasons are beside the page's exports in history-logic.js.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::js::{at, b, f, list, num, round, s};
use serde_json::{json, Value};

pub const MIN_ROW_MS: f64 = 3000.0;
pub const DAY_MS: i64 = 86_400_000;
pub const FLUSH_MS: i64 = 10_000;
pub const HEADROOM_BYTES: f64 = 100.0 * 1_048_576.0;
pub const XFER_CHUNK: usize = 12 * 1024; // gz bytes a message
pub const XFER_ROWS: i64 = 2000; // rows a file
pub const XFER_MAX_ROWS: i64 = 200_000; // rows an ask
pub const XFER_BACKLOG: i64 = 128 * 1024;
pub const ASK_GAP_MS: f64 = 4000.0;
pub const ID_BLOCK: i64 = 64;

pub fn constants() -> Value {
    json!({"MIN_ROW_MS": num(MIN_ROW_MS), "HISTORY_FLUSH_MS": FLUSH_MS, "HEADROOM_BYTES": num(HEADROOM_BYTES), "HIST_REQ_MS": num(HIST_REQ_MS), "GAP_REQ_MS": num(GAP_REQ_MS), "GAP_ASKS_MAX": num(GAP_ASKS_MAX), "XFER_CHUNK": XFER_CHUNK, "XFER_ROWS": XFER_ROWS,
        "XFER_MAX_ROWS": XFER_MAX_ROWS, "XFER_BACKLOG": XFER_BACKLOG, "HIST_ASK_GAP_MS": num(ASK_GAP_MS), "ID_BLOCK": ID_BLOCK})
}

/// UTC calendar day of a time, YYYY-MM-DD (days since 1970 to a date: Howard Hinnant's civil_from_days).
pub fn day_key(t_ms: f64) -> String {
    let z = (t_ms.floor() as i64).div_euclid(DAY_MS) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (
        doy - (153 * mp + 2) / 5 + 1,
        if mp < 10 { mp + 3 } else { mp - 9 },
    );
    format!("{:04}-{m:02}-{d:02}", yoe + era * 400 + i64::from(m <= 2))
}
/// Start of a UTC day key in ms; None for anything that is not one.
pub fn day_start_ms(day: &str) -> Option<i64> {
    let p: Vec<i64> = day.split('-').map_while(|x| x.parse().ok()).collect();
    let [y, m, d] = p[..] else { return None };
    if day.len() != 10 || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let y = if m <= 2 { y - 1 } else { y };
    let (era, yoe) = (y.div_euclid(400), y.rem_euclid(400));
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    Some((era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468) * DAY_MS)
}
pub fn is_day(day: &str) -> bool {
    day_start_ms(day).is_some_and(|t| day_key(t as f64) == day)
}
pub fn days_in_range(from: f64, to: f64) -> Vec<String> {
    let start = |t: f64| (t.floor() as i64).div_euclid(DAY_MS) * DAY_MS;
    let (mut t, end, mut out) = (start(from), start(to), Vec::new());
    while t <= end && out.len() < 40_000 {
        out.push(day_key(t as f64));
        t += DAY_MS;
    }
    out
}

/// One stored row per battery every min_ms; a clock set back is a new start.
pub fn row_due(last: Option<f64>, t: f64, min_ms: f64) -> bool {
    last.filter(|x| *x != 0.0)
        .is_none_or(|l| t - l >= min_ms || t < l)
}

/// One reading -> one row: short keys, cells as millivolts. The id comes when it is queued.
pub fn row(label: &str, d: &Value, t: f64) -> Value {
    let g = |k: &str| at(d, k).clone();
    let bit = |k: &str| match at(d, k) {
        Value::Null => Value::Null,
        _ => u8::from(b(d, k)).into(),
    };
    let cells = at(d, "cells").as_array().map(|a| {
        a.iter()
            .map(|c| f(c, "v").map_or(Value::Null, |v| num(round(v * 1000.0))))
            .collect::<Vec<_>>()
    });
    json!({"t": num(t), "p": label, "soc": g("soc"), "v": g("packV"), "i": g("current"), "w": g("power"), "ah": g("remainAh"), "tm": g("tempMos"),
        "t1": g("temp1"), "t2": g("temp2"), "ch": bit("chgMos"), "ds": bit("dsgMos"), "bal": bit("balancing"), "err": g("errors"), "c": cells})
}

/// The stored mark of today's next id ({day, next} as text), 0 when it is not today's.
pub fn id_mark(raw: &str, today: &str) -> i64 {
    let m: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
    at(&m, "next")
        .as_i64()
        .filter(|n| *n > 0 && s(&m, "day") == today)
        .unwrap_or(0)
}
/// The mark must cover every id already handed out: when the next one passes it, a block more is reserved.
pub fn id_reserve(next: Option<i64>, mark: i64, block: i64) -> Option<i64> {
    next.filter(|n| *n > mark).map(|n| n + block)
}

/// What a viewer lacks, newest day first: [{day, after, rows}], at most max_rows together.
pub fn transfer_plan(days: &Value, have: &Value, max_rows: i64) -> Value {
    let mut mine: Vec<&Value> = list(days).iter().collect();
    mine.sort_by(|x, y| s(y, "day").cmp(s(x, "day")));
    let int = |v: &Value, k: &str| at(v, k).as_i64();
    let (mut out, mut total) = (Vec::new(), 0);
    for d in mine {
        let h = list(have).iter().rev().find(|h| s(h, "day") == s(d, "day"));
        let top = int(d, "maxId").unwrap_or(0);
        // the same count and the same highest id = the same rows, wherever the day's numbering began
        if h.is_some_and(|h| {
            int(h, "rows").is_some()
                && int(h, "rows") == int(d, "rows")
                && at(h, "maxId") == at(d, "maxId")
        }) {
            continue;
        }
        let after = h.map_or(0, |h| {
            int(h, "contig")
                .or(int(h, "maxId"))
                .unwrap_or(0)
                .min(top)
                .max(0)
        });
        let rows = top - after;
        if rows <= 0 {
            continue;
        }
        if total + rows > max_rows && !out.is_empty() {
            break;
        }
        out.push(json!({"day": at(d, "day"), "after": after, "rows": rows}));
        total += rows;
    }
    Value::Array(out)
}
/// How long an ask of this socket waits before it is planned.
pub fn ask_delay_ms(last: Option<f64>, now: f64, gap_ms: f64) -> f64 {
    last.filter(|l| now >= *l)
        .map_or(0.0, |l| (gap_ms - (now - l)).max(0.0))
}
/// A new plan into a running transfer's queue: the asker's items are replaced, at most `keep` askers stay, the newest.
pub fn queue_merge(queue: &Value, plan: &Value, from: &Value, keep: usize) -> Value {
    let q: Vec<&Value> = list(queue)
        .iter()
        .filter(|x| at(x, "to") != from)
        .chain(list(plan))
        .collect();
    let mut ids: Vec<&Value> = Vec::new();
    for x in q.iter().rev() {
        if !ids.contains(&at(x, "to")) {
            ids.push(at(x, "to"));
        }
    }
    ids.truncate(keep.max(1));
    q.into_iter()
        .filter(|x| ids.contains(&at(x, "to")))
        .cloned()
        .collect()
}

fn past<'a>(days: &'a Value, today: &str) -> Vec<&'a Value> {
    let mut p: Vec<&Value> = list(days).iter().filter(|d| s(d, "day") < today).collect();
    p.sort_by(|x, y| s(x, "day").cmp(s(y, "day")));
    p
}
/// The oldest past days to delete until `headroom` is free; quota 0 = not known = nothing.
pub fn retention(days: &Value, today: &str, usage: f64, quota: f64, headroom: f64) -> Vec<String> {
    let (mut free, mut del) = (
        if quota > 0.0 {
            quota - usage
        } else {
            f64::INFINITY
        },
        Vec::new(),
    );
    for d in past(days, today) {
        if free >= headroom {
            break;
        }
        del.push(s(d, "day").to_string());
        free += f(d, "bytes").unwrap_or(0.0);
    }
    del
}
/// A write hit a full disk: the oldest past day goes, or nothing can.
pub fn quota(days: &Value, today: &str) -> Value {
    past(days, today).first().map_or(
        json!({"action": "give-up"}),
        |d| json!({"action": "delete", "day": at(d, "day")}),
    )
}
/// Does this SQLite error say that the file itself is damaged?
pub fn is_corrupt(message: &str) -> bool {
    let m = message.to_lowercase();
    [
        "sqlite_corrupt",
        "sqlite_notadb",
        "disk image is malformed",
        "not a database",
        "database corruption",
    ]
    .iter()
    .any(|x| m.contains(x))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_go_both_ways() {
        assert_eq!(day_key(0.0), "1970-01-01");
        assert_eq!(day_key(-1.0), "1969-12-31");
        assert_eq!(day_key(1_798_502_400_000.0 + 86_399_999.0), "2026-12-29");
        for n in -800..60_000 {
            let t = n * DAY_MS;
            assert_eq!(day_start_ms(&day_key(t as f64)), Some(t));
        }
        for bad in [
            "",
            "2026-1-1",
            "2026-13-01",
            "2026-02-30",
            "../../etc/x",
            "2026-12-29x",
            "2026-12--9",
        ] {
            assert!(!is_day(bad), "{bad}");
        }
        assert_eq!(
            days_in_range(1_798_502_400_000.0 - 1.0, 1_798_502_400_000.0),
            ["2026-12-28", "2026-12-29"]
        );
    }
}

// ---- a viewer's copy: complete up to where, what to ask for, a file that comes in pieces

pub const HIST_REQ_MS: f64 = 600_000.0; // asked again this often (at once when the link comes up)
pub const GAP_REQ_MS: f64 = 5000.0; // and this soon after a live row shows a hole in today
pub const GAP_ASKS_MAX: f64 = 3.0; // unanswered ones, then the 10 min rhythm

fn int(v: &Value) -> Option<i64> {
    v.as_f64().filter(|x| x.fract() == 0.0).map(|x| x as i64)
}
/// A live row (its reader's id and time) against today's copy, complete up to contig. -> {action: append (dup = it was
/// there) | gap (ids are missing before it) | old (another day) | mem (no id), contig}
pub fn replica(contig: i64, id: &Value, t: f64, today: &str) -> Value {
    let Some(n) = id.as_f64() else {
        return json!({"action": "mem", "why": "no id"});
    };
    if day_key(t) != today {
        return json!({"action": "old"});
    }
    let c = contig as f64;
    if n <= c {
        json!({"action": "append", "dup": true})
    } else if n == c + 1.0 {
        json!({"action": "append", "contig": num(n)})
    } else {
        json!({"action": "gap", "expected": contig + 1, "got": id})
    }
}
/// After a received file: the reader sends all it has above `after`, so a file that begins inside the complete run makes
/// the copy complete to its last id, whatever ids the reader lost.
pub fn received_contig(contig: i64, db: i64, after: &Value, last: &Value) -> i64 {
    let c = contig.max(db);
    match (int(after), int(last)) {
        (Some(a), Some(l)) if a <= c => c.max(l),
        _ => c,
    }
}
/// The closed runs per day, {day: id}, from storage.
pub fn runs(raw: &str) -> Value {
    let m: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
    let l = m.as_object().into_iter().flatten();
    l.filter(|(d, v)| is_day(d) && int(v).is_some_and(|x| x > 0))
        .map(|(d, v)| (d.clone(), v.clone()))
        .collect::<serde_json::Map<_, _>>()
        .into()
}
/// Only those of days still stored whose file still reaches the mark: a deleted or renewed file never looks complete.
pub fn runs_kept(done: &Value, days: &Value) -> Value {
    let max = |d: &str| {
        let d = list(days).iter().rfind(|x| s(x, "day") == d)?;
        Some(f(d, "maxId").unwrap_or(0.0))
    };
    let l = done.as_object().into_iter().flatten();
    l.filter(|(d, v)| max(d).is_some_and(|m| v.as_f64().is_some_and(|v| m >= v)))
        .map(|(d, v)| (d.clone(), v.clone()))
        .collect::<serde_json::Map<_, _>>()
        .into()
}
pub fn have_contig(db: i64, max: i64, done: &Value) -> i64 {
    int(done).filter(|d| max >= *d).map_or(db, |d| db.max(d))
}
/// When a viewer asks its reader. st: {wasLive, reqAt, gapAsks, rx (a file is half here), rxAt (the last piece)}, o: {live,
/// now, gap} -> {why (null = not now), st: what changed}
pub fn hist_ask(st: &Value, o: &Value) -> Value {
    let (now, at0) = (f(o, "now").unwrap_or(0.0), f(st, "reqAt").unwrap_or(0.0));
    let asks = f(st, "gapAsks").unwrap_or(0.0);
    let no = |st: Value| json!({"why": null, "st": st});
    if !b(o, "live") {
        return no(json!({"wasLive": false}));
    }
    if !b(st, "wasLive") {
        return json!({"why": "link up", "st": {"wasLive": true, "reqAt": num(now), "gapAsks": 0}});
    }
    if b(o, "gap") && asks < GAP_ASKS_MAX {
        // an answer still arriving may fill the hole; a half file counts for three times as long, then it has stopped
        let quiet = f(st, "rxAt").map(|t| now - t);
        let coming = if b(st, "rx") {
            quiet.is_none_or(|q| q < 3.0 * GAP_REQ_MS)
        } else {
            quiet.is_some_and(|q| q < GAP_REQ_MS)
        };
        if now - at0 < GAP_REQ_MS || coming {
            return no(json!({}));
        }
        return json!({"why": "gap", "st": {"gapAsks": num(asks + 1.0), "reqAt": num(now)}});
    }
    if now - at0 < HIST_REQ_MS {
        return no(json!({}));
    }
    json!({"why": "periodic", "st": {"reqAt": num(now)}})
}
/// A piece of a file (n of `of`, its bytes stay with the caller) after what is here: {key, next, of} or null. -> {action:
/// drop (a lost piece voids the file) | wait | file, fresh: forget the pieces before it, rx}
pub fn piece(rx: &Value, c: &Value) -> Value {
    let key = format!(
        "{}:{}",
        s(c, "day"),
        crate::js::text(f(c, "after").unwrap_or(0.0))
    );
    let (n, of) = (at(c, "n"), at(c, "of"));
    let fresh =
        rx.is_null() || s(rx, "key") != key || at(rx, "of") != of || n.as_f64() == Some(0.0);
    let next = if fresh {
        0.0
    } else {
        f(rx, "next").unwrap_or(0.0)
    };
    if n.as_f64() != Some(next) {
        return json!({"action": "drop", "fresh": true, "rx": null});
    }
    if next + 1.0 < of.as_f64().unwrap_or(0.0) {
        return json!({"action": "wait", "fresh": fresh, "rx": {"key": key, "next": num(next + 1.0), "of": of}});
    }
    json!({"action": "file", "fresh": fresh, "rx": null})
}
/// What the storage box says: how much is stored, and for how many days there is room at what a day has cost so far (a
/// guess of 7 MB before there is one).
pub fn summary(days: &Value, rows: &Value, o: &Value) -> Value {
    let n = |k: &str| f(o, k).unwrap_or(0.0);
    let (usage, quota, head) = (
        n("usage"),
        n("quota"),
        f(o, "headroom").unwrap_or(HEADROOM_BYTES),
    );
    let l = list(days);
    let size = |d: &Value| f(d, "bytes").unwrap_or(0.0);
    let bytes: f64 = l.iter().map(size).sum();
    let mut keys: Vec<&str> = l.iter().map(|d| s(d, "day")).collect();
    keys.sort_unstable();
    let (oldest, newest) = (keys.first().copied(), keys.last().copied());
    let past: Vec<f64> = l
        .iter()
        .filter(|d| at(d, "day") != at(o, "today"))
        .map(size)
        .collect();
    let per = if !past.is_empty() {
        past.iter().sum::<f64>() / past.len() as f64
    } else if bytes > 0.0 {
        bytes.max(1.0)
    } else {
        7.0 * 1_048_576.0
    };
    keys.dedup();
    let known = quota > 0.0;
    let est =
        known.then(|| num(keys.len() as f64 + ((quota - head - usage).max(0.0) / per).floor()));
    json!({"days": keys.len(), "bytes": num(bytes), "oldest": oldest, "newest": newest, "todayRows": rows, "usage": num(usage), "quota": num(quota),
        "free": known.then(|| num((quota - usage).max(0.0))), "perDay": num(per), "estDays": est, "headroom": num(head)})
}
