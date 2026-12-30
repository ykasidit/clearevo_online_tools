//! The debug log's rules: which file a line goes to, which files go, what an upload carries. The lines themselves stay with
//! the caller (sizes come in, places go out), and so does the person's switch: off until they turn it on.
use crate::history::day_key;
use crate::js::{f, list, num, s, text};
use serde_json::{json, Value};

pub const FILE_MAX: f64 = 10.0 * 1_048_576.0;
pub const FILES_MAX: usize = 10;
pub const FLUSH_MS: f64 = 3000.0;
pub const UPLOAD_MAX: f64 = 4.0 * 1_048_576.0; // what the relay takes
pub const REQUEUE_MAX: f64 = 1_048_576.0;
pub const AUTO_UPLOAD_MS: f64 = 900_000.0; // owner: "auto upload every 15 minutes"
pub const TAIL_FIRST: f64 = 262_144.0; // the service, of one endless file: the first time, and ever at once
pub const TAIL_MOST: f64 = 1_048_576.0;

pub fn constants() -> Value {
    json!({"LOG_FILE_MAX": num(FILE_MAX), "LOG_FILES_MAX": FILES_MAX, "LOG_FLUSH_MS": num(FLUSH_MS), "LOG_UPLOAD_MAX": num(UPLOAD_MAX), "LOG_REQUEUE_MAX": num(REQUEUE_MAX),
        "AUTO_UPLOAD_MS": num(AUTO_UPLOAD_MS), "TAIL_FIRST": num(TAIL_FIRST), "TAIL_MOST": num(TAIL_MOST)})
}

/// log-2026-09-23T01-02-03Z-<sid>.txt: sorts by time, names the session, opens anywhere.
pub fn file_name(start_ms: f64, sid: &str) -> String {
    let t = (start_ms / 1000.0).floor() as i64;
    let x = t.rem_euclid(86_400);
    let (h, m, sec) = (x / 3600, x / 60 % 60, x % 60);
    format!(
        "log-{}T{h:02}-{m:02}-{sec:02}Z-{sid}.txt",
        day_key(start_ms)
    )
}
/// {start, sid} of such a name, else null.
pub fn parse_name(name: &str) -> Value {
    let go = || {
        let (at, sid) = name
            .strip_prefix("log-")?
            .strip_suffix(".txt")?
            .split_once("Z-")?;
        let (day, hms) = at.split_once('T')?;
        let part = |i: usize, max: i64| {
            let p = hms
                .split('-')
                .nth(i)
                .filter(|p| p.len() == 2 && p.bytes().all(|b| b.is_ascii_digit()))?;
            p.parse::<i64>().ok().filter(|x| *x <= max)
        };
        let ok = hms.len() == 8
            && sid.len() == 6
            && sid
                .bytes()
                .all(|b| b.is_ascii_digit() || b.is_ascii_lowercase());
        if !ok || !crate::history::is_day(day) {
            return None;
        }
        let ms = crate::history::day_start_ms(day)?
            + 1000 * (part(0, 23)? * 3600 + part(1, 59)? * 60 + part(2, 59)?);
        Some(json!({"start": ms, "sid": sid}))
    };
    go().unwrap_or(Value::Null)
}
/// The log files beyond the newest `max`, the oldest first.
pub fn retention(names: &Value, max: usize) -> Vec<String> {
    let mut l: Vec<&str> = list(names)
        .iter()
        .filter_map(Value::as_str)
        .filter(|n| !parse_name(n).is_null())
        .collect();
    l.sort_unstable();
    l.truncate(l.len().saturating_sub(max));
    l.into_iter().map(String::from).collect()
}
/// {lines, bytes (waiting), file, fileBytes, fileMax, now, sid} -> noop, or write to that file; roll = a new one, which
/// starts with the header, so every file is a complete log on its own.
pub fn flush_plan(o: &Value) -> Value {
    let (n, bytes) = (f(o, "lines").unwrap_or(0.0), f(o, "bytes").unwrap_or(0.0));
    if n <= 0.0 {
        return json!({"action": "noop"});
    }
    let file = s(o, "file");
    let roll = file.is_empty()
        || f(o, "fileBytes").unwrap_or(0.0) + bytes > f(o, "fileMax").unwrap_or(FILE_MAX);
    let file = if roll {
        file_name(f(o, "now").unwrap_or(0.0), s(o, "sid"))
    } else {
        file.into()
    };
    json!({"action": "write", "file": file, "roll": roll, "bytes": num(bytes), "lines": num(n)})
}
/// The first line kept when only the newest `max` bytes are (sizes = each line's bytes with its end).
pub fn keep_from(sizes: &Value, max: f64) -> usize {
    let (l, mut sum) = (list(sizes), 0.0);
    let mut from = l.len();
    while from > 0 && sum + l[from - 1].as_f64().unwrap_or(0.0) <= max {
        from -= 1;
        sum += l[from].as_f64().unwrap_or(0.0);
    }
    from
}
/// A person's upload: the stored session file, its tail when it is too long, else what is in memory. {stored (its length),
/// ours (it starts with our header), head (the header's length), limit} -> {source: file | file-tail | ring, head: put
/// ours on top, cut: the tail starts here}
pub fn upload_plan(o: &Value) -> Value {
    let n = |k: &str| f(o, k).unwrap_or(0.0);
    let (len, limit) = (n("stored"), f(o, "limit").unwrap_or(UPLOAD_MAX));
    if len <= 0.0 {
        return json!({"source": "ring", "head": true, "cut": 0});
    }
    if len <= limit {
        return json!({"source": "file", "head": !crate::js::b(o, "ours"), "cut": 0});
    }
    json!({"source": "file-tail", "head": true, "cut": num(len - (limit - n("head") - 120.0).max(0.0))})
}
/// The upload every 15 min: only the lines since the last one that arrived. {sent (the line it reached), seq (lines
/// logged so far), sizes (of the newest lines in memory, the last is line seq), n (uploads before), sid, head, limit}
/// -> null (nothing new) or {from, to, lost (not in memory any more, or too much at once), cut (lines of it left out),
/// skip (where it starts in memory), n, mark}
pub fn auto_plan(o: &Value) -> Value {
    let n = |k: &str| f(o, k).unwrap_or(0.0);
    let (sent, seq, sizes) = (n("sent"), n("seq"), list(crate::js::at(o, "sizes")));
    if seq <= sent {
        return Value::Null;
    }
    let first = seq - sizes.len() as f64;
    let from = sent.max(first);
    let (lost, no) = (from - sent, n("n") + 1.0);
    let mark = |cut: usize| {
        let gone = lost + cut as f64;
        let gone = if gone > 0.0 {
            format!(
                ", {} earlier lines not in memory any more (the stored file has them)",
                text(gone)
            )
        } else {
            String::new()
        };
        format!(
            "(auto upload {} of session {}: lines {}-{}{gone})\n",
            text(no),
            s(o, "sid"),
            text(from + cut as f64 + 1.0),
            text(seq)
        )
    };
    let skip = (from - first) as usize;
    let l = &sizes[skip.min(sizes.len())..];
    let (mut cut, mut size) = (0, l.iter().filter_map(Value::as_f64).sum::<f64>());
    while cut < l.len()
        && n("head") + mark(cut).len() as f64 + size > f(o, "limit").unwrap_or(UPLOAD_MAX)
    {
        size -= l[cut].as_f64().unwrap_or(0.0);
        cut += 1;
    }
    json!({"from": num(from), "to": num(seq), "lost": num(lost + cut as f64), "cut": cut, "skip": skip, "n": num(no), "mark": mark(cut)})
}
/// The service's one endless file: read on behind what was sent, else (the first time, or a file begun anew) near its end.
pub fn tail_from(len: f64, sent: f64) -> f64 {
    if sent < 0.0 || sent > len {
        (len - TAIL_FIRST).max(0.0)
    } else {
        sent.max(len - TAIL_MOST)
    }
}
/// What a viewer that asked for this log is told. act = share::log_ask; id = the upload, "" when it did not arrive.
pub fn answer(act: &str, nonce: &str, id: &str, sid: &str) -> Value {
    let why = if act == "off" {
        "off"
    } else if id.is_empty() {
        "upload failed"
    } else {
        ""
    };
    json!({"nonce": nonce, "id": if act == "off" || id.is_empty() { Value::Null } else { id.into() }, "why": why, "sid": sid})
}
