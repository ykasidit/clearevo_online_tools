//! One day's database: the same schema, statements and answers as the page's history-sql.js (test/batray_store.test.js
//! compares the two).
use batray_core::js::{at, f, list, num, s};
use batray_core::sql;
use rusqlite::types::Value as Sql;
use rusqlite::{params_from_iter, Connection, Row};
use serde_json::{json, Map, Value};
use std::path::Path;

pub type R<T> = Result<T, rusqlite::Error>;

/// The columns that keep a number; the rest of COLS keep 0 or 1.
const NUM: [&str; 8] = sql::BUCKET_COLS;
const CACHE_KIB: i64 = 512;

pub fn open(path: Option<&Path>) -> R<Connection> {
    let c = match path {
        Some(p) => Connection::open(p)?,
        None => Connection::open_in_memory()?,
    };
    c.execute_batch(&format!(
        "PRAGMA synchronous = NORMAL; PRAGMA cache_size = -{CACHE_KIB};"
    ))?;
    c.execute_batch(sql::SCHEMA)?;
    Ok(c)
}

fn blob(cells: &[Value]) -> Sql {
    if cells.is_empty() {
        return Sql::Null;
    }
    Sql::Blob(
        cells
            .iter()
            .flat_map(|c| {
                (batray_core::js::round(c.as_f64().unwrap_or(0.0)).clamp(0.0, 65535.0) as u16)
                    .to_le_bytes()
            })
            .collect(),
    )
}
fn real(v: &Value) -> Sql {
    v.as_f64().map_or(Sql::Null, Sql::Real)
}
fn int(v: f64) -> Sql {
    Sql::Integer(batray_core::js::round(v) as i64)
}

/// A battery's rows under its new name. A row the new name has at the same time already stays as it is.
pub fn rename(c: &Connection, from: &str, to: &str) -> R<usize> {
    c.execute(
        "UPDATE OR IGNORE readings SET p = ?2 WHERE p = ?1",
        [from, to],
    )
}

/// {inserted, ignored, maxId}; a row that is there already (id, or battery and time) is skipped. One transaction.
pub fn insert(c: &mut Connection, rows: &[Value]) -> R<Value> {
    let (mut ins, mut ign) = (0, 0);
    let t = c.transaction()?;
    {
        let mut st = t.prepare(&sql::insert())?;
        for r in rows {
            let (Some(time), name) = (f(r, "t"), s(r, "p")) else {
                ign += 1;
                continue;
            };
            if name.is_empty() {
                ign += 1;
                continue;
            }
            let mut v = vec![
                f(r, "id").map_or(Sql::Null, int),
                int(time),
                Sql::Text(name.into()),
            ];
            for k in &sql::COLS[2..] {
                let x = at(r, k);
                v.push(match (NUM.contains(k), x.is_null()) {
                    (true, _) => real(x),
                    (_, true) => Sql::Null,
                    _ => Sql::Integer(i64::from(batray_core::js::truthy(x))),
                });
            }
            v.push(blob(list(at(r, "c"))));
            if st.execute(params_from_iter(v))? > 0 {
                ins += 1;
            } else {
                ign += 1;
            }
        }
    }
    t.commit()?;
    Ok(json!({"inserted": ins, "ignored": ign, "maxId": one(c, sql::MAX_ID)?}))
}

fn json_of(v: Sql) -> Value {
    match v {
        Sql::Null => Value::Null,
        Sql::Integer(i) => i.into(),
        Sql::Real(x) => num(x),
        Sql::Text(t) => t.into(),
        Sql::Blob(b) => b
            .chunks_exact(2)
            .map(|x| Value::from(u16::from_le_bytes([x[0], x[1]])))
            .collect(),
    }
}
fn object(r: &Row) -> R<Map<String, Value>> {
    let st: &rusqlite::Statement = r.as_ref();
    let names: Vec<String> = st.column_names().iter().map(|n| n.to_string()).collect();
    names
        .into_iter()
        .enumerate()
        .map(|(i, n)| Ok((n, json_of(r.get(i)?))))
        .collect()
}
pub fn all(c: &Connection, q: &str, p: Vec<Sql>) -> R<Vec<Map<String, Value>>> {
    let mut st = c.prepare(q)?;
    let v = st.query_map(params_from_iter(p), object)?.collect();
    v
}
fn first(c: &Connection, q: &str, p: Vec<Sql>) -> R<Value> {
    Ok(all(c, q, p)?
        .into_iter()
        .next()
        .map_or(Value::Null, Value::Object))
}
fn one(c: &Connection, q: &str) -> R<Value> {
    c.query_row(q, [], |r| Ok(json_of(r.get(0)?)))
}

fn rows_of(v: Vec<Map<String, Value>>) -> Vec<Value> {
    v.into_iter()
        .map(|mut m| {
            m.retain(|_, x| !x.is_null());
            Value::Object(m)
        })
        .collect()
}
pub fn rows_after(c: &Connection, after: i64, limit: i64) -> R<Vec<Value>> {
    Ok(rows_of(all(
        c,
        &sql::rows_after(),
        vec![after.into(), limit.into()],
    )?))
}
pub fn last_rows(c: &Connection, p: &str, n: i64) -> R<Vec<Value>> {
    let mut v = rows_of(all(
        c,
        &sql::last_rows(),
        vec![p.to_string().into(), n.into()],
    )?);
    v.reverse();
    Ok(v)
}

/// A chart's columns: {t, soc, .., wmin, wmax, n}
pub fn buckets(c: &Connection, p: &str, from: f64, to: f64, step_ms: f64) -> R<Value> {
    let step = batray_core::js::round(step_ms).max(1.0) as i64;
    let mut out: Map<String, Value> = Map::new();
    for k in ["t", "wmin", "wmax", "n"].iter().chain(&sql::BUCKET_COLS) {
        out.insert((*k).into(), json!([]));
    }
    for mut r in all(
        c,
        &sql::buckets(),
        vec![step.into(), p.to_string().into(), int(from), int(to)],
    )? {
        let b = r.remove("b").and_then(|b| b.as_i64()).unwrap_or(0);
        r.insert("t".into(), (b * step).into());
        for (k, v) in r {
            if let Some(Value::Array(a)) = out.get_mut(&k) {
                a.push(v);
            }
        }
    }
    Ok(Value::Object(out))
}
pub fn energy(c: &Connection, p: &str, from: f64, to: f64, gap_ms: f64) -> R<Value> {
    first(
        c,
        sql::ENERGY,
        vec![int(gap_ms), p.to_string().into(), int(from), int(to)],
    )
}
/// {first, last, n}
pub fn span(c: &Connection, p: &str, since: f64) -> R<Value> {
    first(c, sql::SPAN, vec![p.to_string().into(), int(since)])
}
/// k = [longest gap, discharging, idle, drop, standby, stop ms, top V, bottom V] (cutoff-logic.js)
pub fn cut_day(c: &Connection, p: &str, k: &[f64]) -> R<Value> {
    let k = |i: usize| Sql::Real(k.get(i).copied().unwrap_or(0.0));
    let p = || Sql::Text(p.into());
    let h = first(c, &sql::cut_hours(), vec![p(), k(0)])?;
    let ends = all(
        c,
        &sql::cut_ends(),
        vec![p(), k(1), k(2), k(3), k(4), k(5), k(6), k(7)],
    )?;
    Ok(
        json!({"n": at(&h, "n"), "ms": at(&h, "ms"), "ends": ends, "first": first(c, sql::CUT_FIRST, vec![p()])?, "last": first(c, sql::CUT_LAST, vec![p()])?,
        "low": first(c, sql::CUT_LOW, vec![p(), k(1)])?}),
    )
}

pub fn info(c: &Connection) -> R<Value> {
    let mut i = first(c, sql::DAY_INFO, vec![])?;
    let packs: Vec<Value> = all(c, sql::PACKS, vec![])?
        .iter()
        .map(|m| m["p"].clone())
        .collect();
    let contig = match one(c, sql::MIN_ID)?.as_i64() {
        Some(n) if n <= 1 => one(c, sql::FIRST_HOLE)?,
        _ => 0.into(),
    };
    i["packs"] = packs.into();
    i["contig"] = contig;
    i["bytes"] = one(c, sql::BYTES)?;
    Ok(i)
}

pub fn meta(c: &Connection, k: &str) -> R<Option<String>> {
    c.query_row("SELECT v FROM meta WHERE k = ?", [k], |r| r.get(0))
        .map(Some)
        .or_else(|e| {
            if e == rusqlite::Error::QueryReturnedNoRows {
                Ok(None)
            } else {
                Err(e)
            }
        })
}
pub fn set_meta(c: &Connection, k: &str, v: &str) -> R<()> {
    c.execute("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", [k, v])
        .map(|_| ())
}

/// Is this file a day of BatRay's?
pub fn looks_like_day(path: &Path) -> R<bool> {
    let c = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    if one(&c, sql::HAS_TABLE)? != json!(1) {
        return Ok(false);
    }
    let have: Vec<String> = all(&c, sql::TABLE_COLS, vec!["readings".to_string().into()])?
        .iter()
        .map(|m| s(&Value::Object(m.clone()), "name").to_string())
        .collect();
    Ok(["id", "t", "p", "soc", "v", "i", "w", "c"]
        .iter()
        .all(|k| have.iter().any(|h| h == k)))
}
/// Rows of another day file into this one; the number added.
pub fn merge(c: &Connection, other: &Path) -> R<i64> {
    let n = |c: &Connection| one(c, sql::COUNT).map(|v| v.as_i64().unwrap_or(0));
    let before = n(c)?;
    c.execute("ATTACH DATABASE ? AS other", [other.to_string_lossy()])?;
    let r = c.execute_batch(&sql::merge("other"));
    c.execute_batch("DETACH DATABASE other")?;
    r?;
    Ok(n(c)? - before)
}
