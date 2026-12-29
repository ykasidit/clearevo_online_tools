//! What a reader stores and answers outside a browser (BatRay for Android): readings become numbered rows, the rows go into
//! one SQLite database per UTC day, the page's chart asks here, and a far viewer gets the rows it lacks. The rules and the
//! SQL are ../batray_core's, the ones the page runs. No clock and no threads: the caller gives the time.
//!
//! Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
//! version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![forbid(unsafe_code)]
mod csv;
pub mod db;
mod tar;

use base64::Engine;
use batray_core::history as rules;
use batray_core::js::{at, f, list, num, s};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// Rows that wait for a database that takes none: the oldest go first.
const PENDING_MAX: usize = 5000;
const DEMO: &str = "demo";
/// These newest days stay when the phone is nearly full of other things.
const KEEP_DAYS: usize = 14;
const SENDERS_MAX: usize = 200;

#[derive(Debug)]
pub enum Err {
    Sql(rusqlite::Error),
    Io(std::io::Error),
    Say(String),
}
impl From<rusqlite::Error> for Err {
    fn from(e: rusqlite::Error) -> Self {
        Err::Sql(e)
    }
}
impl From<std::io::Error> for Err {
    fn from(e: std::io::Error) -> Self {
        Err::Io(e)
    }
}
impl std::fmt::Display for Err {
    fn fmt(&self, o: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Err::Sql(e) => e.fmt(o),
            Err::Io(e) => e.fmt(o),
            Err::Say(e) => e.fmt(o),
        }
    }
}
type R<T> = Result<T, Err>;

fn sqlite_code(e: &Err) -> Option<rusqlite::ErrorCode> {
    match e {
        Err::Sql(x) => x.sqlite_error_code(),
        _ => None,
    }
}
fn corrupt(e: &Err) -> bool {
    matches!(
        sqlite_code(e),
        Some(rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase)
    ) || rules::is_corrupt(&e.to_string())
}
fn full(e: &Err) -> bool {
    matches!(sqlite_code(e), Some(rusqlite::ErrorCode::DiskFull))
}

/// The day files. One connection stays open: the day written to.
struct Days {
    dir: PathBuf,
    open: Option<(String, Connection)>,
    demo: Option<Connection>,
    /// facts of closed days, until something writes them
    facts: HashMap<String, Value>,
    /// damaged past days that were deleted, until the next flush tells
    lost: Vec<String>,
}

impl Days {
    fn path(&self, day: &str) -> PathBuf {
        self.dir.join(format!("{day}.sqlite"))
    }
    fn on_disk(&self) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                e.file_name()
                    .to_str()
                    .and_then(|n| n.strip_suffix(".sqlite"))
                    .filter(|d| rules::is_day(d))
                    .map(str::to_string)
            })
            .collect();
        v.sort();
        v
    }
    /// Work on a day; None when it has no file (and `make` is off).
    fn on<T>(
        &mut self,
        day: &str,
        make: bool,
        work: impl FnOnce(&mut Connection) -> R<T>,
    ) -> R<Option<T>> {
        if day == DEMO {
            if self.demo.is_none() {
                self.demo = Some(db::open(None)?);
            }
            return self.demo.as_mut().map(work).transpose();
        }
        if !rules::is_day(day) {
            return Err(Err::Say(format!("bad day {day}")));
        }
        if let Some((d, c)) = &mut self.open {
            if d == day {
                return work(c).map(Some);
            }
        }
        let p = self.path(day);
        if !make && !p.is_file() {
            return Ok(None);
        }
        let mut c = db::open(Some(&p))?;
        let r = work(&mut c)?;
        if make {
            self.open = Some((day.into(), c));
        }
        Ok(Some(r))
    }
    fn close(&mut self, day: &str) {
        self.facts.remove(day);
        if self.open.as_ref().is_some_and(|(d, _)| d == day) {
            self.open = None;
        }
    }
    fn drop_day(&mut self, day: &str) -> R<bool> {
        if !rules::is_day(day) {
            return Err(Err::Say(format!("bad day {day}")));
        }
        self.close(day);
        let p = self.path(day);
        let had = p.is_file();
        if had {
            fs::remove_file(&p)?;
        }
        let _ = fs::remove_file(self.dir.join(format!("{day}.sqlite-journal"))); // of a write that was cut
        Ok(had)
    }
    fn info(&mut self, day: &str) -> R<Value> {
        if let Some(i) = self.facts.get(day) {
            return Ok(i.clone());
        }
        let i = self.on(day, false, |c| Ok(db::info(c)?))?;
        let Some(mut i) = i else {
            return Ok(
                json!({"day": day, "rows": 0, "maxId": 0, "minT": null, "maxT": null, "packs": [], "contig": 0, "bytes": 0}),
            );
        };
        i["day"] = day.into();
        if day != DEMO && self.open.as_ref().is_none_or(|(d, _)| d != day) {
            self.facts.insert(day.into(), i.clone());
        }
        Ok(i)
    }
    /// A damaged past day goes, as the page does when it meets one: it would hold up every day behind it.
    fn drop_damaged(&mut self, e: Err, day: &str) -> R<()> {
        if !corrupt(&e) {
            return Err(e);
        }
        self.drop_day(day)?;
        self.lost.push(day.into());
        Ok(())
    }
    /// What can be sent to a viewer: every day that can be read.
    fn list_good(&mut self) -> R<Vec<Value>> {
        let mut out = Vec::new();
        for day in self.on_disk() {
            match self.info(&day) {
                Ok(i) => out.push(i),
                Err(e) => self.drop_damaged(e, &day)?,
            }
        }
        Ok(out)
    }
    /// Every stored day; one that cannot be read is told, not hidden.
    fn list(&mut self) -> R<Vec<Value>> {
        let days = self.on_disk();
        self.facts.retain(|d, _| days.contains(d));
        days.iter()
            .map(|d| self.info(d).map_err(|e| in_day(e, d)))
            .collect()
    }
}
/// The day a damaged database belongs to, for whoever decides about it.
fn in_day(e: Err, day: &str) -> Err {
    if corrupt(&e) {
        Err::Say(format!("{day} database is corrupt: {e}"))
    } else {
        e
    }
}

/// A battery was given another name: `todo` = the stored days still have the old one. A name is one battery's for good.
struct Renamed {
    from: String,
    to: String,
    todo: bool,
}

/// The numbering and what waits to be stored.
#[derive(Default)]
struct Queue {
    day: String,
    next: i64,
    mark: i64,
    rows: Vec<(String, Value)>,
    last: HashMap<String, f64>,
    dropped: u64,
    /// a day was deleted for room and that did not help: no more until something can be written
    no_help: bool,
}

/// Viewers' requests: the newest of each, what is to be sent, the messages of the piece being sent.
#[derive(Default)]
struct Asks {
    asks: Vec<(String, Value)>,
    asked: HashMap<String, f64>,
    queue: Value,
    out: VecDeque<Value>,
}

pub struct Store {
    dir: PathBuf,
    days: Mutex<Days>,
    q: Mutex<Queue>, // taken after `days` when both are needed
    asks: Mutex<Asks>,
    names: Mutex<Vec<Renamed>>, // taken last
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Store {
    /// The store in `dir`; today's numbers go on where they were.
    pub fn open(dir: &Path, now: f64) -> R<Store> {
        fs::create_dir_all(dir)?;
        let s = Store {
            dir: dir.into(),
            days: Mutex::new(Days {
                dir: dir.into(),
                open: None,
                demo: None,
                facts: HashMap::new(),
                lost: Vec::new(),
            }),
            q: Mutex::default(),
            asks: Mutex::default(),
            names: Mutex::new(read_names(dir)),
        };
        s.import_one(&rules::day_key(now))?; // before the first number of today is given
        s.start_day(&mut lock(&s.days), &mut lock(&s.q), &rules::day_key(now))?;
        Ok(s)
    }

    /// Later readings and questions under the old name are the new one's at once; the stored days follow in renames().
    fn rename(&self, from: &str, to: &str) -> R<()> {
        if from.is_empty() || to.is_empty() || from == to {
            return Ok(());
        }
        let _days = lock(&self.days);
        let mut q = lock(&self.q);
        let mut n = lock(&self.names);
        n.push(Renamed {
            from: from.into(),
            to: to.into(),
            todo: true,
        });
        if let Err(e) = write_names(&self.dir, &n) {
            n.pop();
            return Err(e);
        }
        for (_, r) in q.rows.iter_mut().filter(|(_, r)| s(r, "p") == from) {
            r["p"] = to.into();
        }
        if let Some(t) = q.last.remove(from) {
            q.last.insert(to.into(), t);
        }
        Ok(())
    }
    /// The stored days take the new names, a day at a time: the readings go on beside it. -> days changed; what a killed
    /// process left is done by the next call.
    fn renames(&self) -> R<usize> {
        let mut changed = 0;
        loop {
            let next = lock(&self.names)
                .iter()
                .find(|x| x.todo)
                .map(|x| (x.from.clone(), x.to.clone()));
            let Some((from, to)) = next else {
                return Ok(changed);
            };
            let days = lock(&self.days).on_disk();
            for day in days {
                let mut d = lock(&self.days);
                match d.on(&day, false, |c| Ok(db::rename(c, &from, &to)?)) {
                    Ok(n) => {
                        if n.unwrap_or(0) > 0 {
                            d.facts.remove(&day);
                            changed += 1;
                        }
                    }
                    Err(e) if corrupt(&e) => {} // whoever reads that day decides about it
                    Err(e) => return Err(e),
                }
            }
            let mut n = lock(&self.names);
            if let Some(x) = n.iter_mut().find(|x| x.todo) {
                x.todo = false;
            }
            write_names(&self.dir, &n)?;
        }
    }
    /// The name a battery has now.
    fn name_now(&self, name: &str) -> String {
        lock(&self.names).iter().fold(
            name.to_string(),
            |n, x| if n == x.from { x.to.clone() } else { n },
        )
    }
    /// Rows that came from outside (a backup, an old CSV file) may carry a battery's earlier names.
    fn names_in(&self, c: &mut Connection) -> R<()> {
        for x in lock(&self.names).iter() {
            db::rename(c, &x.from, &x.to)?;
        }
        Ok(())
    }

    fn mark_file(&self) -> PathBuf {
        self.dir.join("ids.json")
    }
    /// An id is used once a day for good: after its file was deleted, renewed or lost with a power cut the next one is
    /// past the mark, or a viewer would hold another row under it.
    fn start_day(&self, d: &mut Days, q: &mut Queue, day: &str) -> R<()> {
        let info = match d.info(day) {
            Err(e) if corrupt(&e) => {
                d.drop_day(day)?;
                d.info(day)?
            }
            r => r?,
        };
        let mark = rules::id_mark(
            &fs::read_to_string(self.mark_file()).unwrap_or_default(),
            day,
        );
        q.day = day.into();
        q.mark = mark;
        q.next = (at(&info, "maxId").as_i64().unwrap_or(0) + 1).max(mark);
        Ok(())
    }
    fn reserve(&self, q: &mut Queue) -> R<()> {
        let Some(m) = rules::id_reserve(Some(q.next), q.mark, rules::ID_BLOCK) else {
            return Ok(());
        };
        let t = self.dir.join("ids.tmp");
        let mut o = fs::File::create(&t)?;
        o.write_all(json!({"day": q.day, "next": m}).to_string().as_bytes())?;
        o.sync_all()?;
        fs::rename(&t, self.mark_file())?;
        q.mark = m;
        Ok(())
    }

    /// A reading of a battery at t: its stored row (numbered), or null when one was stored less than 3 s ago.
    pub fn reading(&self, name: &str, d: &Value, t: f64) -> R<Value> {
        let day = rules::day_key(t);
        let name = self.name_now(name);
        let name = name.as_str();
        let mut q = lock(&self.q);
        if !rules::row_due(q.last.get(name).copied(), t, rules::MIN_ROW_MS) {
            return Ok(Value::Null);
        }
        if q.day != day {
            // a new day, or a clock that was set: the numbers of that day's own file
            drop(q);
            let mut days = lock(&self.days);
            q = lock(&self.q);
            if q.day != day {
                let _ = self.store(&mut days, &mut q); // what cannot be stored now stays in the queue
                self.start_day(&mut days, &mut q, &day)?;
            }
        }
        q.last.insert(name.into(), t);
        let mut row = rules::row(name, d, t);
        row["id"] = q.next.into();
        q.next += 1;
        q.rows.push((day, row.clone())); // it waits, whatever comes of the mark
        let over = q.rows.len().saturating_sub(PENDING_MAX);
        q.rows.drain(..over);
        q.dropped += over as u64;
        self.reserve(&mut q)?; // before the id leaves: without the mark it goes to nobody
        Ok(row)
    }

    /// What waits goes into its day files. -> {stored, renewed: [days started over], freed: [days deleted for room]}
    pub fn flush(&self) -> R<Value> {
        let mut days = lock(&self.days);
        let mut q = lock(&self.q);
        self.store(&mut days, &mut q)
    }
    fn store(&self, d: &mut Days, q: &mut Queue) -> R<Value> {
        let mut by: BTreeMap<String, Vec<Value>> = BTreeMap::new();
        for (day, r) in q.rows.drain(..) {
            by.entry(day).or_default().push(r);
        }
        let (mut stored, mut renewed, mut freed, mut fail) =
            (0, std::mem::take(&mut d.lost), Vec::new(), None);
        for (day, rows) in by {
            let mut left = 2;
            loop {
                left -= 1;
                match d.on(&day, true, |c| Ok(db::insert(c, &rows)?)) {
                    Ok(r) => {
                        stored += r.map_or(0, |r| at(&r, "inserted").as_i64().unwrap_or(0));
                        d.facts.remove(&day);
                        q.no_help = false;
                        break;
                    }
                    Err(e) if left > 0 && corrupt(&e) => {
                        d.drop_day(&day)?;
                        renewed.push(day.clone());
                    }
                    Err(e) if left > 0 && full(&e) => {
                        let mut old = d.on_disk();
                        old.truncate(old.len().saturating_sub(KEEP_DAYS)); // as tidy: never the newest two weeks
                        let list = Value::Array(old.iter().map(|x| json!({ "day": x })).collect());
                        let old = rules::quota(&list, &day);
                        if !q.no_help && s(&old, "action") == "delete" {
                            q.no_help = true;
                            d.drop_day(s(&old, "day"))?;
                            freed.push(s(&old, "day").to_string());
                        } else {
                            left = 0;
                        }
                        d.close(&day);
                    }
                    Err(e) => {
                        d.close(&day);
                        q.rows.extend(rows.iter().map(|r| (day.clone(), r.clone())));
                        fail = Some(e);
                        break;
                    }
                }
            }
        }
        match fail {
            Some(e) => Err(e),
            None => Ok(
                json!({"stored": stored, "renewed": renewed, "freed": freed, "dropped": std::mem::take(&mut q.dropped)}),
            ),
        }
    }

    /// Makes room: past days while less than `headroom` of `quota` is free, never one of the newest KEEP_DAYS; the old
    /// CSV files first.
    pub fn tidy(&self, usage: f64, quota: f64, headroom: f64) -> R<Value> {
        let mut d = lock(&self.days);
        let today = lock(&self.q).day.clone();
        let (mut free, mut gone) = (quota - usage, Vec::new());
        for f in self.csv_files() {
            if free >= headroom {
                break;
            }
            let day = f
                .file_stem()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_string();
            let copied = d.on(&day, false, |c| Ok(db::meta(c, "csv")?)); // the mark comes after the last row
            if copied.is_ok_and(|m| m.flatten().is_some()) {
                free += f.metadata()?.len() as f64;
                fs::remove_file(&f)?;
                gone.push(format!("{day}.csv"));
            }
        }
        let mut l: Vec<Value> = d
            .on_disk()
            .iter()
            .map(|x| json!({"day": x, "bytes": d.path(x).metadata().map_or(0, |m| m.len())}))
            .collect();
        l.truncate(l.len().saturating_sub(KEEP_DAYS));
        for day in rules::retention(&Value::Array(l), &today, quota - free, quota, headroom) {
            d.drop_day(&day)?;
            gone.push(day);
        }
        Ok(json!({ "gone": gone }))
    }

    fn csv_files(&self) -> Vec<PathBuf> {
        let mut v: Vec<PathBuf> = fs::read_dir(self.dir.join("../days"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.extension().is_some_and(|x| x == "csv")
                    && p.file_stem()
                        .and_then(|x| x.to_str())
                        .is_some_and(rules::is_day)
            })
            .collect();
        v.sort();
        v
    }
    /// One CSV day of version 0.1.x that is not in the store yet, the newest first (the file stays). -> {day, rows}, null
    /// when all are in. Today's went in when the store was opened: its rows take the numbers before the new ones.
    pub fn import_csv(&self) -> R<Value> {
        let today = lock(&self.q).day.clone();
        for f in self.csv_files().iter().rev() {
            let day = f.file_stem().and_then(|x| x.to_str()).unwrap_or("");
            if day == today {
                continue;
            }
            if let Some(n) = self.import_one(day)? {
                return Ok(json!({"day": day, "rows": n}));
            }
        }
        Ok(Value::Null)
    }
    /// None: no such file, or it is in already.
    fn import_one(&self, day: &str) -> R<Option<i64>> {
        let f = self.dir.join("../days").join(format!("{day}.csv"));
        let mut d = lock(&self.days);
        if !f.is_file()
            || d.on(day, false, |c| Ok(db::meta(c, "csv")?))?
                .flatten()
                .is_some()
        {
            return Ok(None);
        }
        let (mut n, mut part, mut line) = (0, Vec::new(), Vec::new());
        let mut i = BufReader::new(fs::File::open(f)?);
        loop {
            let more = i.read_until(b'\n', &mut line)? > 0;
            part.extend(
                csv::row(String::from_utf8_lossy(&line).trim_end())
                    .filter(|r| rules::day_key(f_t(r)) == day),
            ); // no id: the next free one
            line.clear();
            if part.len() >= 5000 || !more {
                n += d
                    .on(day, true, |c| Ok(db::insert(c, &part)?))?
                    .map_or(0, |r| at(&r, "inserted").as_i64().unwrap_or(0));
                part.clear();
            }
            if !more {
                break;
            }
        }
        d.on(day, true, |c| {
            self.names_in(c)?;
            Ok(db::set_meta(c, "csv", "1")?)
        })?;
        d.close(day);
        Ok(Some(n))
    }

    /// A viewer's request ({have}); only its newest one waits.
    pub fn ask(&self, from: &str, have: &Value) {
        let mut a = lock(&self.asks);
        a.asks.retain(|(f, _)| f != from);
        if a.asks.len() < SENDERS_MAX {
            a.asks.push((from.into(), have.clone()));
        }
    }
    /// Nobody to send to any more.
    pub fn ask_stop(&self) {
        *lock(&self.asks) = Asks::default();
    }
    /// The next message for a viewer: {to, v} (kind hist-file), or null when nothing is to be sent now.
    pub fn ask_next(&self, now: f64, viewers: usize) -> R<Value> {
        let mut a = lock(&self.asks);
        if let Some(m) = a.out.pop_front() {
            return Ok(m);
        }
        let due = a.asks.iter().position(|(f, _)| {
            rules::ask_delay_ms(a.asked.get(f).copied(), now, rules::ASK_GAP_MS) <= 0.0
        });
        if let Some(i) = due {
            let (from, have) = a.asks.remove(i);
            if a.asked.len() >= SENDERS_MAX {
                a.asked.retain(|_, t| now - *t < 3_600_000.0);
            }
            a.asked.insert(from.clone(), now);
            let _ = self.flush(); // what cannot be written now waits; the days that are there can go
            let mine = Value::Array(lock(&self.days).list_good()?);
            let mut plan = rules::transfer_plan(&mine, &have, rules::XFER_MAX_ROWS);
            for x in plan.as_array_mut().into_iter().flatten() {
                x["to"] = from.as_str().into();
            }
            a.queue = rules::queue_merge(&a.queue, &plan, &json!(from), viewers.max(1));
        }
        while let Some(x) = list(&a.queue).first().cloned() {
            let (day, after) = (
                s(&x, "day").to_string(),
                at(&x, "after").as_i64().unwrap_or(0),
            );
            let rows = {
                let mut d = lock(&self.days);
                match d.on(&day, false, |c| {
                    Ok(db::rows_after(c, after, rules::XFER_ROWS)?)
                }) {
                    Ok(r) => r.unwrap_or_default(),
                    Err(e) => {
                        d.drop_damaged(e, &day)?;
                        Vec::new()
                    }
                }
            };
            if (rows.len() as i64) < rules::XFER_ROWS {
                if let Some(q) = a.queue.as_array_mut() {
                    q.remove(0);
                }
            } else {
                a.queue[0]["after"] = at(&rows[rows.len() - 1], "id").clone();
            }
            if rows.is_empty() {
                continue;
            }
            let mut z = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
            z.write_all(Value::Array(rows.clone()).to_string().as_bytes())?;
            let z = z.finish()?;
            let (of, n) = (z.len().div_ceil(rules::XFER_CHUNK), rows.len());
            for (i, part) in z.chunks(rules::XFER_CHUNK).enumerate() {
                let v = json!({"day": day, "after": after, "n": i, "of": of, "b64": base64::engine::general_purpose::STANDARD.encode(part), "rows": n, "bytes": z.len()});
                a.out.push_back(json!({"to": at(&x, "to"), "v": v}));
            }
            return Ok(a.out.pop_front().unwrap_or(Value::Null));
        }
        Ok(Value::Null)
    }

    /// Every day into one .tar.
    fn backup(&self, to: &Path, now: f64) -> R<Value> {
        self.flush()?;
        let mut o = BufWriter::new(fs::File::create(to)?);
        let days = lock(&self.days).on_disk();
        for day in &days {
            let d = lock(&self.days); // the file rests while it is copied
            tar::add(
                &mut o,
                &format!("{day}.sqlite"),
                &d.path(day),
                (now / 1000.0) as u64,
            )?;
        }
        tar::end(&mut o)?;
        o.into_inner()
            .map_err(|e| Err::Say(e.to_string()))?
            .sync_all()?;
        Ok(json!({"days": days.len(), "bytes": to.metadata()?.len()}))
    }
    /// The days of a backup into the store: a day it lacks as it is, else the rows it lacks. Other files are left alone.
    fn restore(&self, from: &Path) -> R<Value> {
        self.flush()?;
        let tmp = self.dir.join("restore.tmp");
        let (mut days, mut rows, mut bad) = (0, 0, 0);
        let mut fail = None;
        tar::each(&mut BufReader::new(fs::File::open(from)?), |name, body| {
            let base = name.rsplit('/').next().unwrap_or("");
            let Some(day) = base.strip_suffix(".sqlite").filter(|d| rules::is_day(d)) else {
                return Ok(());
            };
            std::io::copy(body, &mut fs::File::create(&tmp)?)?;
            match self.import_day(day, &tmp) {
                Ok(n) => {
                    days += 1;
                    rows += n;
                }
                Err(Err::Io(e)) => return Err(e),
                Err(e) => {
                    bad += 1;
                    fail = Some(e.to_string());
                }
            }
            Ok(())
        })?;
        let _ = fs::remove_file(&tmp);
        Ok(json!({"days": days, "rows": rows, "bad": bad, "why": fail}))
    }
    fn import_day(&self, day: &str, file: &Path) -> R<i64> {
        if !db::looks_like_day(file)? {
            return Err(Err::Say("not a BatRay day database".into()));
        }
        let mut d = lock(&self.days);
        let mut q = lock(&self.q); // held: no number is given while rows go into today
        self.store(&mut d, &mut q)?;
        // the rows take this store's next numbers, in their order
        let n = d
            .on(day, true, |c| {
                let n = db::merge(c, file)?;
                self.names_in(c)?;
                Ok(n)
            })?
            .unwrap_or(0);
        d.close(day);
        if q.day == day {
            self.start_day(&mut d, &mut q, day)?;
        }
        Ok(n)
    }

    /// {"op": name, ..arguments} -> {"ok": answer} or {"error", "corrupt": day or null}: the page's history store
    /// (history-worker.js ops) and the service.
    pub fn call(&self, input: &str) -> String {
        let a: Value = serde_json::from_str(input).unwrap_or(Value::Null);
        match self.run(s(&a, "op"), &a) {
            Ok(v) => json!({ "ok": v }),
            Err(e) => {
                let t = e.to_string();
                let day = if corrupt(&e) {
                    t.get(..10)
                        .filter(|d| rules::is_day(d))
                        .map_or_else(|| at(&a, "day").clone(), Value::from)
                } else {
                    Value::Null
                };
                json!({"error": t, "corrupt": day})
            }
        }
        .to_string()
    }
    fn run(&self, op: &str, a: &Value) -> R<Value> {
        let day = s(a, "day");
        let p = self.name_now(s(a, "p"));
        let p = p.as_str();
        let n = |k: &str, d: f64| f(a, k).unwrap_or(d);
        let days = |d: &Days| match at(a, "days") {
            Value::Array(l) => l
                .iter()
                .filter_map(|x| x.as_str().map(str::to_string))
                .collect(),
            _ => d.on_disk(),
        };
        Ok(match op {
            "reading" => self.reading(s(a, "name"), at(a, "d"), n("t", 0.0))?,
            "flush" => self.flush()?,
            "rename" => {
                self.rename(s(a, "from"), s(a, "to"))?;
                Value::Null
            }
            "renames" => json!({"days": self.renames()?}),
            "tidy" => self.tidy(
                n("usage", 0.0),
                n("quota", 0.0),
                n("headroom", rules::HEADROOM_BYTES),
            )?,
            "import_csv" => self.import_csv()?,
            "ask" => {
                self.ask(s(a, "from"), at(a, "have"));
                Value::Null
            }
            "ask_next" => self.ask_next(n("now", 0.0), n("viewers", 1.0).max(0.0) as usize)?,
            "ask_stop" => {
                self.ask_stop();
                Value::Null
            }
            "facts" => {
                let d = lock(&self.days);
                let q = lock(&self.q);
                json!({"days": d.on_disk().len(), "rows": q.next - 1, "pend": q.rows.len(), "today": q.day})
            }
            // ---- the page's ----
            "insert" if day == DEMO => lock(&self.days)
                .on(DEMO, true, |c| Ok(db::insert(c, list(at(a, "rows")))?))?
                .unwrap_or(Value::Null),
            "days" => {
                let _ = self.flush(); // what cannot be written now waits
                json!({"days": lock(&self.days).list()?})
            }
            "info" => lock(&self.days).info(day).map_err(|e| in_day(e, day))?,
            "rows" => {
                json!({"rows": lock(&self.days).on(day, false, |c| Ok(db::rows_after(c, n("after", 0.0) as i64, n("limit", 5000.0) as i64)?))?.unwrap_or_default()})
            }
            "last" => {
                json!({"rows": lock(&self.days).on(day, false, |c| Ok(db::last_rows(c, p, n("n", 1.0) as i64)?))?.unwrap_or_default()})
            }
            "query" => {
                let _ = self.flush(); // what cannot be written now waits
                let (mut parts, mut up, mut down, mut span) =
                    (Vec::new(), 0.0, 0.0, Span::default());
                let l = days(&lock(&self.days));
                for day in l {
                    // the lock is given back between two days: a week's chart does not hold up the readings
                    let r = lock(&self.days).on(&day, false, |c| {
                        Ok((
                            db::buckets(c, p, n("from", 0.0), n("to", 0.0), n("stepMs", 1.0))?,
                            db::energy(c, p, n("from", 0.0), n("to", 0.0), 60_000.0)?,
                            db::span(c, p, n("from", 0.0))?,
                        ))
                    });
                    if let Some((b, e, sp)) = r.map_err(|e| in_day(e, &day))? {
                        if !list(at(&b, "t")).is_empty() {
                            parts.push(b);
                        }
                        up += f(&e, "charged").unwrap_or(0.0);
                        down += f(&e, "discharged").unwrap_or(0.0);
                        span.add(&sp);
                    }
                }
                json!({"parts": parts, "energy": {"charged": num(up), "discharged": num(down)}, "first": span.first, "last": span.last})
            }
            "span" => {
                let mut sp = Span::default();
                let l = days(&lock(&self.days));
                for day in l {
                    if let Some(x) = lock(&self.days)
                        .on(&day, false, |c| Ok(db::span(c, p, n("since", 0.0))?))
                        .map_err(|e| in_day(e, &day))?
                    {
                        sp.add(&x);
                    }
                }
                json!({"first": sp.first, "last": sp.last, "n": sp.n})
            }
            "cutDays" => {
                let _ = self.flush(); // what cannot be written now waits
                let k: Vec<f64> = list(at(a, "k")).iter().filter_map(Value::as_f64).collect();
                let mut out = Vec::new();
                for day in list(at(a, "days")).iter().filter_map(Value::as_str) {
                    let r = lock(&self.days)
                        .on(day, false, |c| Ok(db::cut_day(c, p, &k)?))
                        .map_err(|e| in_day(e, day))?;
                    if let Some(Value::Object(mut m)) =
                        r.filter(|r| at(r, "n").as_i64().unwrap_or(0) > 0)
                    {
                        m.insert("day".into(), day.into());
                        out.push(Value::Object(m));
                    }
                }
                json!({ "days": out })
            }
            "remove" => {
                let _ = self.flush(); // what cannot be written now waits
                json!({"removed": lock(&self.days).drop_day(day)?})
            }
            "clear" => {
                let _ = self.flush(); // what cannot be written now waits
                let mut d = lock(&self.days);
                let l = d.on_disk();
                for day in &l {
                    d.drop_day(day)?;
                }
                for f in self.csv_files() {
                    fs::remove_file(f)?; // or they would come back at the next start
                }
                json!({"removed": l.len()})
            }
            "backup" => self.backup(Path::new(s(a, "file")), n("now", 0.0))?,
            "restore" => self.restore(Path::new(s(a, "file")))?,
            "export" => {
                let d = lock(&self.days);
                let mut v = Vec::new();
                if rules::is_day(day) && d.path(day).is_file() {
                    fs::File::open(d.path(day))?.read_to_end(&mut v)?;
                }
                json!({"b64": base64::engine::general_purpose::STANDARD.encode(v)})
            }
            _ => return Err(Err::Say(format!("no such op: {op}"))),
        })
    }
}

fn names_file(dir: &Path) -> PathBuf {
    dir.join("names.json")
}
fn read_names(dir: &Path) -> Vec<Renamed> {
    let v: Value = fs::read_to_string(names_file(dir))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null);
    list(&v)
        .iter()
        .map(|x| Renamed {
            from: s(x, "from").into(),
            to: s(x, "to").into(),
            todo: at(x, "todo").as_bool().unwrap_or(false),
        })
        .filter(|x| !x.from.is_empty() && !x.to.is_empty())
        .collect()
}
fn write_names(dir: &Path, n: &[Renamed]) -> R<()> {
    let v: Vec<Value> = n
        .iter()
        .map(|x| json!({"from": x.from, "to": x.to, "todo": x.todo}))
        .collect();
    let t = dir.join("names.tmp");
    let mut o = fs::File::create(&t)?;
    o.write_all(Value::Array(v).to_string().as_bytes())?;
    o.sync_all()?;
    fs::rename(&t, names_file(dir))?;
    Ok(())
}

fn f_t(r: &Value) -> f64 {
    f(r, "t").unwrap_or(0.0)
}

#[derive(Default)]
struct Span {
    first: Option<i64>,
    last: Option<i64>,
    n: i64,
}
impl Span {
    fn add(&mut self, x: &Value) {
        let n = at(x, "n").as_i64().unwrap_or(0);
        if n == 0 {
            return;
        }
        let g = |k: &str| at(x, k).as_i64();
        self.n += n;
        self.first = [self.first, g("first")].into_iter().flatten().min();
        self.last = self.last.max(g("last"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: f64 = 1_798_502_400_000.0; // 2026-12-29 00:00 UTC
    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("batray_store_{}_{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d.join("db")
    }
    fn read(soc: i64) -> Value {
        json!({"soc": soc, "packV": 52.1, "current": -3.5, "power": -182.4, "cells": [{"i": 1, "v": 3.251}, {"i": 2, "v": 3.26}], "chgMos": true, "errors": 0})
    }
    fn ok(s: &Store, q: Value) -> Value {
        let r: Value = serde_json::from_str(&s.call(&q.to_string())).unwrap();
        assert!(r.get("ok").is_some(), "{q}: {r}");
        r["ok"].clone()
    }

    #[test]
    fn rows_are_numbered_thinned_and_go_on_after_a_restart() {
        let d = dir("ids");
        let s = Store::open(&d, T0).unwrap();
        assert_eq!(s.reading("a", &read(80), T0 + 1000.0).unwrap()["id"], 1);
        assert_eq!(s.reading("a", &read(80), T0 + 2000.0).unwrap(), Value::Null);
        assert_eq!(s.reading("b", &read(70), T0 + 2000.0).unwrap()["id"], 2);
        assert_eq!(ok(&s, json!({"op": "flush"}))["stored"], 2);
        assert_eq!(s.reading("a", &read(80), T0 + 4000.0).unwrap()["id"], 3); // never stored: the power went
        drop(s);
        let s = Store::open(&d, T0 + 5000.0).unwrap();
        let id = s.reading("a", &read(79), T0 + 8000.0).unwrap()["id"]
            .as_i64()
            .unwrap();
        assert!(
            id > 3,
            "3 was given out already, a viewer may hold it: {id}"
        );
    }

    #[test]
    fn a_new_day_a_clock_set_back_and_a_deleted_today() {
        let s = Store::open(&dir("days"), T0).unwrap();
        assert_eq!(s.reading("a", &read(80), T0).unwrap()["id"], 1);
        assert_eq!(
            s.reading("a", &read(80), T0 + 86_400_000.0).unwrap()["id"],
            1
        );
        assert_eq!(
            s.reading("a", &read(80), T0 + 9000.0).unwrap()["id"]
                .as_i64()
                .unwrap()
                > 1,
            true
        );
        ok(&s, json!({"op": "flush"}));
        let l = ok(&s, json!({"op": "days"}));
        assert_eq!(l["days"].as_array().unwrap().len(), 2);
        let next = s.reading("a", &read(80), T0 + 20_000.0).unwrap()["id"]
            .as_i64()
            .unwrap();
        ok(&s, json!({"op": "remove", "day": "2026-12-29"}));
        assert_eq!(
            s.reading("a", &read(80), T0 + 30_000.0).unwrap()["id"],
            next + 1,
            "never from 1 again on the same day"
        );
    }

    #[test]
    fn a_damaged_today_is_started_over_and_a_damaged_past_day_is_named() {
        let d = dir("bad");
        let s = Store::open(&d, T0).unwrap();
        s.reading("a", &read(80), T0).unwrap();
        ok(&s, json!({"op": "flush"}));
        drop(s);
        fs::write(
            d.join("2026-12-29.sqlite"),
            b"SQLite format 3\0 and then junk junk junk junk".repeat(300),
        )
        .unwrap();
        fs::write(d.join("2026-12-28.sqlite"), b"junk".repeat(3000)).unwrap();
        let s = Store::open(&d, T0 + 1.0).unwrap();
        assert!(
            s.reading("a", &read(80), T0 + 5000.0).unwrap()["id"]
                .as_i64()
                .unwrap()
                > 1
        );
        assert_eq!(ok(&s, json!({"op": "flush"}))["stored"], 1);
        let r: Value = serde_json::from_str(&s.call(&json!({"op": "days"}).to_string())).unwrap();
        assert_eq!(r["corrupt"], "2026-12-28", "{r}");
        ok(&s, json!({"op": "remove", "day": "2026-12-28"}));
        assert_eq!(
            ok(&s, json!({"op": "days"}))["days"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn a_viewer_gets_what_it_lacks_and_only_once() {
        let s = Store::open(&dir("ask"), T0).unwrap();
        for i in 0..2500 {
            s.reading("a", &read(i % 100), T0 + 3000.0 * i as f64)
                .unwrap();
        }
        s.ask(
            "v1",
            &json!([{"day": "2026-12-29", "contig": 100, "maxId": 100, "rows": 100}]),
        );
        let mut parts: BTreeMap<i64, Vec<u8>> = BTreeMap::new();
        loop {
            let m = s.ask_next(T0, 1).unwrap();
            if m.is_null() {
                break;
            }
            assert_eq!(
                (s_of(&m, "to"), m["v"]["day"].as_str()),
                ("v1".into(), Some("2026-12-29"))
            );
            let b = base64::engine::general_purpose::STANDARD
                .decode(m["v"]["b64"].as_str().unwrap())
                .unwrap();
            parts
                .entry(m["v"]["after"].as_i64().unwrap())
                .or_default()
                .extend(b);
        }
        let mut ids = Vec::new();
        for z in parts.values() {
            let mut t = String::new();
            flate2::read::GzDecoder::new(&z[..])
                .read_to_string(&mut t)
                .unwrap();
            ids.extend(
                serde_json::from_str::<Vec<Value>>(&t)
                    .unwrap()
                    .iter()
                    .map(|r| r["id"].as_i64().unwrap()),
            );
        }
        assert_eq!(ids, (101..=2500).collect::<Vec<_>>());
        s.ask("v1", &json!([]));
        assert_eq!(
            s.ask_next(T0 + 1000.0, 1).unwrap(),
            Value::Null,
            "asks of one socket 4 s apart"
        );
        assert!(!s.ask_next(T0 + 5000.0, 1).unwrap().is_null());
        s.ask_stop();
        assert_eq!(s.ask_next(T0 + 9000.0, 1).unwrap(), Value::Null);
    }
    fn s_of(v: &Value, k: &str) -> String {
        s(v, k).to_string()
    }

    #[test]
    fn the_csv_days_of_the_first_versions_come_in_once() {
        let d = dir("csv");
        fs::create_dir_all(d.join("../days")).unwrap();
        for (day, n) in [("2026-12-27", 5), ("2026-12-29", 7)] {
            let mut t = String::from("utc,battery,soc_pct,volt\n");
            for i in 0..n {
                t += &format!("{day}T00:00:{:02}Z,n11,85,52.1,-3.5,-182.4,3.25,3.26,0.01,24.5,,22,238,1,1,0,16,3.251 3.26\n", i * 3);
            }
            fs::write(d.join(format!("../days/{day}.csv")), t + "2026-12-29T00:0").unwrap();
        }
        let s = Store::open(&d, T0 + 60_000.0).unwrap();
        assert_eq!(
            s.reading("n11", &read(1), T0 + 60_000.0).unwrap()["id"],
            8,
            "after the seven of the file"
        );
        assert_eq!(
            ok(&s, json!({"op": "import_csv"})),
            json!({"day": "2026-12-27", "rows": 5})
        );
        assert_eq!(ok(&s, json!({"op": "import_csv"})), Value::Null);
        drop(s);
        let s = Store::open(&d, T0 + 61_000.0).unwrap();
        assert_eq!(
            ok(&s, json!({"op": "info", "day": "2026-12-29"}))["rows"],
            7
        );
        assert_eq!(ok(&s, json!({"op": "import_csv"})), Value::Null);
        assert_eq!(
            ok(&s, json!({"op": "rows", "day": "2026-12-27", "after": 4}))["rows"][0]["c"],
            json!([3251, 3260])
        );
    }

    #[test]
    fn backup_restore_and_room() {
        let d = dir("tar");
        let s = Store::open(&d, T0).unwrap();
        for day in 0..20 {
            s.reading("a", &read(day), T0 + 86_400_000.0 * day as f64)
                .unwrap();
        }
        let f = d.join("../b.tar");
        assert_eq!(
            ok(&s, json!({"op": "backup", "file": f, "now": T0}))["days"],
            20
        );
        let names = std::process::Command::new("tar")
            .args(["-tf", f.to_str().unwrap()])
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&names.stdout).lines().count(), 20);
        let r = ok(
            &s,
            json!({"op": "tidy", "usage": 990.0, "quota": 1000.0, "headroom": 1e12}),
        );
        assert_eq!(
            r["gone"].as_array().unwrap().len(),
            20 - KEEP_DAYS,
            "the newest days stay"
        );
        let r = ok(&s, json!({"op": "restore", "file": f}));
        assert_eq!(
            (r["days"].clone(), r["rows"].clone(), r["bad"].clone()),
            (json!(20), json!(6), json!(0))
        );
        assert_eq!(ok(&s, json!({"op": "clear"}))["removed"], 20);
        fs::write(&f, b"no archive").unwrap();
        assert!(
            s.call(&json!({"op": "restore", "file": f}).to_string())
                .contains("error")
                || ok(&s, json!({"op": "days"}))["days"]
                    .as_array()
                    .unwrap()
                    .is_empty()
        );
        for bad in [
            "{",
            "{}",
            "{\"op\":\"rows\",\"day\":\"../x\"}",
            "{\"op\":\"info\",\"day\":7}",
        ] {
            assert!(s.call(bad).contains("error"), "{bad}");
        }
    }
}
