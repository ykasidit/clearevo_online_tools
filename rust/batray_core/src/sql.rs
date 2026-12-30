//! A day database's schema and every statement that reads or writes it, for both SQLites (the page's WebAssembly build,
//! the app's own). Rows are never removed by SQL and a file is never compacted: a day is freed as a whole file.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use serde_json::{json, Value};

pub const COLS: [&str; 14] = [
    "t", "p", "soc", "v", "i", "w", "ah", "tm", "t1", "t2", "ch", "ds", "bal", "err",
];
pub const BUCKET_COLS: [&str; 8] = ["soc", "v", "i", "w", "ah", "tm", "t1", "t2"];

pub const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY, t INTEGER NOT NULL, p TEXT NOT NULL,
      soc REAL, v REAL, i REAL, w REAL, ah REAL, tm REAL, t1 REAL, t2 REAL,
      ch INTEGER, ds INTEGER, bal INTEGER, err INTEGER, c BLOB);
    CREATE UNIQUE INDEX IF NOT EXISTS readings_pt ON readings(p, t);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    INSERT OR IGNORE INTO meta (k, v) VALUES ('schema', '1'), ('app', 'BatRay');";
pub const MAX_ID: &str = "SELECT coalesce(max(id), 0) FROM readings";
pub const COUNT: &str = "SELECT count(*) FROM readings";
pub const MIN_ID: &str = "SELECT min(id) FROM readings";
pub const FIRST_HOLE: &str = "SELECT coalesce((SELECT min(a.id) FROM readings a WHERE NOT EXISTS (SELECT 1 FROM readings b WHERE b.id = a.id + 1)), 0)";
pub const DAY_COUNT: &str = "SELECT count(*) AS rows, coalesce(max(id), 0) AS maxId FROM readings";
pub const DAY_INFO: &str = "SELECT count(*) AS rows, coalesce(max(id), 0) AS maxId, min(t) AS minT, max(t) AS maxT FROM readings";
pub const PACKS: &str = "SELECT DISTINCT p FROM readings ORDER BY p";
pub const BYTES: &str =
    "SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()";
/// p, since
pub const SPAN: &str =
    "SELECT min(t) AS first, max(t) AS last, count(*) AS n FROM readings WHERE p = ? AND t >= ?";
/// longest gap counted (ms), p, from, to: each row's power over the time since the row before
pub const ENERGY: &str = "SELECT coalesce(sum(CASE WHEN w > 0 THEN w * dt END), 0) / 3600000.0 AS charged,
            coalesce(sum(CASE WHEN w < 0 THEN -w * dt END), 0) / 3600000.0 AS discharged
       FROM (SELECT w, min(t - lag(t) OVER (ORDER BY t), ?) AS dt FROM readings WHERE p = ? AND t BETWEEN ? AND ?)
      WHERE dt IS NOT NULL";
const RUN: &str = "WITH r AS (SELECT t, soc, v, i, LAG(t) OVER (ORDER BY t) AS pt, LEAD(t) OVER (ORDER BY t) AS nt, LEAD(i) OVER (ORDER BY t) AS ni FROM readings WHERE p = ?)";
/// p
pub const CUT_FIRST: &str = "SELECT t, i FROM readings WHERE p = ? ORDER BY t LIMIT 1";
pub const CUT_LAST: &str = "SELECT t, soc, v, i FROM readings WHERE p = ? ORDER BY t DESC LIMIT 1";
/// p, discharging below (A)
pub const CUT_LOW: &str = "SELECT v, soc FROM readings WHERE p = ? AND i < ? AND v IS NOT NULL AND soc IS NOT NULL ORDER BY v LIMIT 1";
/// p, discharging below, above this V: the lowest % the pack still supplied power at
pub const CUT_FLOOR: &str = "SELECT min(soc) AS soc FROM readings WHERE p = ? AND i < ? AND v > ?";
pub const HAS_TABLE: &str =
    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'readings'";
pub const TABLE_COLS: &str = "SELECT name FROM pragma_table_info(?)";

/// id, the columns, c
pub fn insert() -> String {
    format!(
        "INSERT OR IGNORE INTO readings (id, {}, c) VALUES (?, {}, ?)",
        COLS.join(", "),
        ["?"; 14].join(", ")
    )
}
/// after, limit
pub fn rows_after() -> String {
    format!(
        "SELECT id, {}, c FROM readings WHERE id > ? ORDER BY id LIMIT ?",
        COLS.join(", ")
    )
}
/// p, limit
pub fn last_rows() -> String {
    format!(
        "SELECT id, {}, c FROM readings WHERE p = ? ORDER BY t DESC LIMIT ?",
        COLS.join(", ")
    )
}
/// step, p, from, to
pub fn buckets() -> String {
    let avg: Vec<String> = BUCKET_COLS
        .iter()
        .map(|c| format!("avg({c}) AS {c}"))
        .collect();
    format!(
        "SELECT (t / ?) AS b, {}, min(w) AS wmin, max(w) AS wmax, count(*) AS n
       FROM readings WHERE p = ? AND t BETWEEN ? AND ? GROUP BY b ORDER BY b",
        avg.join(", ")
    )
}
/// p, longest gap (ms)
pub fn cut_hours() -> String {
    format!("{RUN} SELECT count(*) AS n, coalesce(sum(CASE WHEN t - pt <= ? THEN t - pt ELSE 0 END), 0) AS ms FROM r")
}
/// p, discharging below, idle above, dropped to this part, standby above, stopped within (ms), top V, bottom V
pub fn cut_ends() -> String {
    format!("{RUN} SELECT t, soc, v FROM r WHERE i < ? AND (ni > ? OR (ni > ? * i AND ni > ?)) AND nt - t <= ? AND v <= ? AND v >= ? AND soc IS NOT NULL ORDER BY t")
}
/// from an attached day; ids are not kept
pub fn merge(other: &str) -> String {
    let c = COLS.join(", ");
    format!(
        "INSERT OR IGNORE INTO readings ({c}, c) SELECT {c}, c FROM {other}.readings ORDER BY id"
    )
}

pub fn all() -> Value {
    json!({"SCHEMA": SCHEMA, "COLS": COLS, "BUCKET_COLS": BUCKET_COLS, "INSERT": insert(), "MAX_ID": MAX_ID, "COUNT": COUNT, "MIN_ID": MIN_ID, "FIRST_HOLE": FIRST_HOLE,
        "ROWS_AFTER": rows_after(), "LAST_ROWS": last_rows(), "BUCKETS": buckets(), "CUT_HOURS": cut_hours(), "CUT_ENDS": cut_ends(), "CUT_FIRST": CUT_FIRST,
        "CUT_LAST": CUT_LAST, "CUT_LOW": CUT_LOW, "CUT_FLOOR": CUT_FLOOR, "ENERGY": ENERGY, "SPAN": SPAN, "DAY_INFO": DAY_INFO, "PACKS": PACKS, "DAY_COUNT": DAY_COUNT, "BYTES": BYTES,
        "MERGE": merge("other"), "HAS_TABLE": HAS_TABLE, "TABLE_COLS": TABLE_COLS})
}
