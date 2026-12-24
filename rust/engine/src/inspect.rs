//! Live data: what came in, line by line, and what each line did (bluetooth_gnss docs/live_data_spec.md).
//!
//! The engine is the one framer, so a row says what the parser did with the bytes. `Pending` rides in `Diag` and
//! collects rows while a read is parsed; the glue moves them into a `Ring` of its own. Pure: no clock (the caller sets
//! `Pending::now_ms`), no IO. The rows hold positions: memory only, never the trace.
//!
//! Wire form of a row (`ROWS_V`): `[seq, t_ms, src, kind, id, text, n, verdict, why, [[key, old, new], ...]]`.

use std::collections::{HashMap, VecDeque};

use nmea::Nmea;
use serde_json::{json, Map, Value};

pub const ROWS_V: u64 = 1;
/// 10 minutes of a 10 Hz receiver (about 62 lines a second).
pub const ROWS_MAX: usize = 40_000;
pub const BYTES_MAX: usize = 12 * 1024 * 1024;
/// Rows one read may leave waiting for the glue; the oldest go (a read is at most a few KB).
const PENDING_MAX: usize = 4096;
/// Bytes shown per frame; whole frames for the UBX messages the page decodes on a tap.
const HEX_MAX: usize = 64;
const HEX_DECODE_MAX: usize = 1024;
const TEXT_MAX: usize = 1024;
/// Unframed bytes: a text line ends at LF or here; a binary run is cut to this many a row.
const LINE_MAX: usize = 256;
const RTCM_MAX: usize = 6 + 1023;

/// The values a line can change, in the order the page lists them.
pub const WATCHED: [&str; 35] = [
    "lat", "lon", "alt", "geoid", "fix", "sats", "hdop", "vdop", "pdop", "speed", "course", "time",
    "date", "sd_lat", "sd_lon", "sd_alt", "rms", "diff_age", "station", "hacc", "vacc", "used_GP",
    "used_GL", "used_GA", "used_GB", "used_GQ", "used_GI", "view_GP", "view_GL", "view_GA",
    "view_GB", "view_GQ", "view_GI", "mode", "status",
];

pub type Vals = Vec<Value>;
/// (index in WATCHED, old, new)
pub type Change = (usize, Value, Value);
fn no_vals() -> Vals {
    vec![Value::Null; WATCHED.len()]
}
fn at(key: &str) -> usize {
    WATCHED.iter().position(|k| *k == key).unwrap_or(0)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub seq: u64,
    pub t_ms: u64,
    pub src: &'static str,
    pub kind: &'static str,
    pub id: String,
    pub text: String,
    pub n: usize,
    pub verdict: &'static str,
    pub why: &'static str,
    pub changes: Vec<Change>,
    was: Vec<u64>, // of each change: the row that had set the old value (0: none), for ring_share
}

impl Row {
    fn bytes(&self) -> usize {
        size_of::<Row>()
            + self.id.capacity()
            + self.text.capacity()
            + self.changes.capacity() * size_of::<Change>()
    }
}

fn row(
    t_ms: u64,
    src: &'static str,
    kind: &'static str,
    id: String,
    text: String,
    n: usize,
) -> Row {
    Row {
        seq: 0,
        t_ms,
        src,
        kind,
        id,
        text,
        n,
        verdict: "",
        why: "",
        changes: Vec::new(),
        was: Vec::new(),
    }
}

/// Rows of the read being parsed, and the values as the last line left them.
pub struct Pending {
    pub now_ms: u64,
    rows: Vec<Row>,
    vals: Vals,
    views: Vec<View>,
    cut: Cut,
}

/// Satellites in view by one signal: a receiver of several bands sends a list for each (NMEA 4.10), and the count a
/// person means is the longest one's.
struct View {
    sys: &'static str,
    sig: String,
    n: u32,
    this_round: bool,
}
/// Signals kept (6 systems, a few bands each).
const VIEWS_MAX: usize = 48;

impl Default for Pending {
    fn default() -> Self {
        Self {
            now_ms: 0,
            rows: Vec::new(),
            vals: no_vals(),
            views: Vec::new(),
            cut: Cut::default(),
        }
    }
}

fn push(p: &mut Pending, r: Row) {
    if p.rows.len() >= PENDING_MAX {
        p.rows.remove(0);
    }
    p.rows.push(r);
}

/// The rows since the last take, oldest first.
pub fn take(p: &mut Pending) -> Vec<Row> {
    std::mem::take(&mut p.rows)
}

// ---- framing of what the engine does not frame: RTCM 3, text, other bytes ----

#[derive(Default)]
pub struct Cut {
    buf: Vec<u8>,
}

/// CRC-24Q (RTCM 3), polynomial 0x1864CFB.
fn crc24q(b: &[u8]) -> u32 {
    b.iter().fold(0u32, |mut crc, x| {
        crc ^= u32::from(*x) << 16;
        for _ in 0..8 {
            crc <<= 1;
            if crc & 0x100_0000 != 0 {
                crc ^= 0x186_4CFB;
            }
        }
        crc & 0xFF_FFFF
    })
}

enum Rtcm {
    Frame(usize),
    Need,
    Not,
}

fn rtcm_at(b: &[u8]) -> Rtcm {
    if b.first() != Some(&0xD3) {
        return Rtcm::Not;
    }
    let (Some(hi), Some(lo)) = (b.get(1), b.get(2)) else {
        return Rtcm::Need;
    };
    if hi & 0xFC != 0 {
        return Rtcm::Not;
    }
    let total = 6 + ((usize::from(hi & 3) << 8) | usize::from(*lo));
    let Some(f) = b.get(..total) else {
        return Rtcm::Need;
    };
    let got = f[total - 3..]
        .iter()
        .fold(0u32, |a, x| (a << 8) | u32::from(*x));
    if crc24q(&f[..total - 3]) == got {
        Rtcm::Frame(total)
    } else {
        Rtcm::Not
    }
}

pub fn hex(b: &[u8], max: usize) -> String {
    let mut s = b
        .iter()
        .take(max)
        .map(|x| format!("{x:02X}"))
        .collect::<Vec<_>>()
        .join(" ");
    if b.len() > max {
        s.push_str(&format!(" ... (+{} bytes)", b.len() - max));
    }
    s
}

fn printable(b: &[u8]) -> bool {
    b.iter().all(|c| (0x20..=0x7E).contains(c))
}

/// Rows for `data` behind what waits; `end`: nothing follows in this place, so nothing waits any longer.
fn cut_feed(c: &mut Cut, data: &[u8], end: bool, t_ms: u64, src: &'static str, out: &mut Vec<Row>) {
    c.buf.extend_from_slice(data);
    let mut run = 0; // start of the unframed bytes before i
    let mut i = 0;
    let b = std::mem::take(&mut c.buf);
    while i < b.len() {
        match rtcm_at(&b[i..]) {
            Rtcm::Frame(n) => {
                other(&b[run..i], t_ms, src, out);
                let f = &b[i..i + n];
                let id = if n >= 8 {
                    format!("RTCM3 {}", (u32::from(f[3]) << 4) | u32::from(f[4] >> 4))
                } else {
                    "RTCM3".into()
                };
                out.push(row(t_ms, src, "rtcm", id, hex(f, HEX_MAX), n));
                i += n;
                run = i;
                continue;
            }
            Rtcm::Need if !end && b.len() - i < RTCM_MAX => {
                other(&b[run..i], t_ms, src, out);
                c.buf = b[i..].to_vec();
                return;
            }
            _ => {}
        }
        i += 1;
        if b[i - 1] == b'\n' || i - run >= LINE_MAX {
            other(&b[run..i], t_ms, src, out);
            run = i;
        }
    }
    if end {
        other(&b[run..], t_ms, src, out);
    } else {
        c.buf = b[run..].to_vec();
    }
}

fn other(b: &[u8], t_ms: u64, src: &'static str, out: &mut Vec<Row>) {
    let trim = b
        .iter()
        .rposition(|c| *c != b'\r' && *c != b'\n')
        .map_or(&b[..0], |e| &b[..=e]);
    if trim.is_empty() {
        return;
    }
    if printable(trim) {
        out.push(row(
            t_ms,
            src,
            "text",
            "text".into(),
            String::from_utf8_lossy(trim).into_owned(),
            b.len(),
        ));
    } else {
        out.push(row(
            t_ms,
            src,
            "bin",
            "binary".into(),
            hex(b, HEX_MAX),
            b.len(),
        ));
    }
}

// ---- the parser's side ----

/// The bytes the framer passed over before it found (or waits for) a packet.
pub fn dropped(p: &mut Pending, junk: &[u8], packet_follows: bool) {
    let mut out = Vec::new();
    cut_feed(&mut p.cut, junk, packet_follows, p.now_ms, "rx", &mut out);
    for mut r in out {
        // a whole RTCM frame is not damage: a base's own corrections, which the position does not use
        r.verdict = if r.kind == "rtcm" { "unused" } else { "junk" };
        push(p, r);
    }
}

fn nmea_id(line: &str) -> String {
    let id: String = line
        .chars()
        .skip(1)
        .take_while(|c| *c != ',' && *c != '*')
        .take(11)
        .collect();
    let ok = !id.is_empty()
        && id.len() <= 10
        && id
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
    if ok {
        id
    } else {
        "?".into()
    }
}

/// (verdict, why) of a sentence the parser did not take, from diag's kind.
fn judge(kind: &str) -> (&'static str, &'static str) {
    match kind {
        "nmea_checksum" => ("refused", "checksum"),
        "nmea_refused" => ("refused", "format"),
        "nmea_shape_changed" => ("refused", "shape"),
        "nmea_gsv_page" => ("refused", "page"),
        "nmea_bad_text" => ("refused", "text"),
        "nmea_no_checksum" => ("refused", "no_checksum"),
        "nmea_no_fix" => ("unused", "no_fix"),
        "nmea_unsupported" => ("unused", "unsupported"),
        _ => ("unused", "unparsed"),
    }
}

/// A sentence as the parser left it: `err` = diag's kind when it was not taken.
pub fn sentence(
    p: &mut Pending,
    pkt: &[u8],
    err: Option<&str>,
    blanked: bool,
    nmea: &Nmea,
    params: &HashMap<String, Value>,
) {
    let line = String::from_utf8_lossy(pkt);
    let line = line.trim_end_matches(['\r', '\n']);
    let mut r = row(
        p.now_ms,
        "rx",
        "nmea",
        nmea_id(line),
        line.chars().take(TEXT_MAX).collect(),
        pkt.len(),
    );
    (r.verdict, r.why) = match err {
        Some(k) => judge(k),
        None => ("ok", if blanked { "blanked" } else { "" }),
    };
    // also for a sentence that was not taken: the nmea crate can have set a part before it gave up
    let now = vals_nmea(p, if err.is_none() { line } else { "" }, nmea, params);
    r.changes = changed(&mut p.vals, now);
    push(p, r);
}

/// A UBX frame; `obj` = what the parser made of it.
pub fn ubx(p: &mut Pending, pkt: &[u8], obj: Option<&Map<String, Value>>, nmea: &Nmea) {
    let (cls, id) = (
        pkt.get(2).copied().unwrap_or(0),
        pkt.get(3).copied().unwrap_or(0),
    );
    let whole = matches!((cls, id), (1, 7) | (1, 0x35) | (0x0A, 4) | (5, _) | (4, _));
    let text = hex(pkt, if whole { HEX_DECODE_MAX } else { HEX_MAX });
    let mut r = row(
        p.now_ms,
        "rx",
        "ubx",
        format!("UBX {}", ubx_name(cls, id)),
        text,
        pkt.len(),
    );
    r.verdict = if obj.is_some() { "ok" } else { "unused" };
    // an NMEA position wins over a binary one (Java pvt_rules): then this frame changes nothing on screen
    if let Some(st) = obj
        .and_then(|o| o.get("pvt_state"))
        .filter(|_| nmea.latitude.is_none())
    {
        let mut now = p.vals.clone();
        for (k, from) in [
            ("lat", "lat"),
            ("lon", "lon"),
            ("alt", "alt"),
            ("geoid", "geoidal_height"),
            ("fix", "ANY_fix_quality"),
            ("sats", "n_sats_used"),
            ("hdop", "hdop"),
            ("vdop", "vdop"),
            ("pdop", "pdop"),
            ("speed", "speed_over_ground"),
            ("course", "true_course"),
            ("status", "status"),
        ] {
            now[at(k)] = st.get(from).cloned().unwrap_or(Value::Null);
        }
        r.changes = changed(&mut p.vals, now);
    }
    push(p, r);
}

/// One Qstarz notification and, on the one that completes a packet, what the parser made of it.
pub fn qstarz(p: &mut Pending, data: &[u8], out: &str) {
    let mut r = row(
        p.now_ms,
        "rx",
        "qstarz",
        "QSTARZ".into(),
        hex(data, HEX_MAX),
        data.len(),
    );
    r.verdict = "ok";
    if let Some(o) = serde_json::from_str::<Value>(out)
        .ok()
        .as_ref()
        .and_then(|v| v.get(0))
    {
        let mut now = p.vals.clone();
        for (k, from) in [
            ("lat", "latitude"),
            ("lon", "longitude"),
            ("alt", "float_height_m"),
            ("fix", "fix_quality_matched"),
            ("sats", "satellite_count_used"),
            ("hdop", "hdop"),
            ("vdop", "vdop"),
            ("pdop", "pdop"),
            ("mode", "fix_status_matched"),
        ] {
            now[at(k)] = o.get(from).cloned().unwrap_or(Value::Null);
        }
        now[at("speed")] = o
            .get("float_speed_kmh")
            .and_then(Value::as_f64)
            .map_or(Value::Null, |v| json!(v / 1.852));
        r.changes = changed(&mut p.vals, now);
    }
    push(p, r);
}

/// The parser started again (a new link, a caught panic): nothing is known any more.
pub fn reset(p: &mut Pending) {
    p.cut = Cut::default();
    p.views.clear();
    let ch = changed(&mut p.vals, no_vals());
    if !ch.is_empty() {
        let mut r = row(
            p.now_ms,
            "ev",
            "ev",
            "values start again".into(),
            String::new(),
            0,
        );
        r.changes = ch;
        push(p, r);
    }
}

/// The system's key and its satellites in view after this GSV.
fn in_view(views: &mut Vec<View>, f: &[&str]) -> Option<(&'static str, u32)> {
    let sys = match f[0].get(1..3)? {
        "GP" => "view_GP",
        "GL" => "view_GL",
        "GA" => "view_GA",
        "GB" | "BD" => "view_GB",
        "GQ" | "QZ" => "view_GQ",
        "GI" => "view_GI",
        _ => return None,
    };
    let n = f.get(3)?.parse::<u32>().ok()?;
    if f.get(2)?.parse::<u32>().ok()? == 1 {
        let sig = if f.len() % 4 == 1 { f[f.len() - 1] } else { "" };
        if views
            .iter()
            .any(|v| v.sys == sys && v.sig == sig && v.this_round)
        {
            // the signals came round again: one that did not come since is gone
            views.retain(|v| v.sys != sys || v.this_round);
            for v in views.iter_mut().filter(|v| v.sys == sys) {
                v.this_round = false;
            }
        }
        if let Some(v) = views.iter_mut().find(|v| v.sys == sys && v.sig == sig) {
            (v.n, v.this_round) = (n, true);
        } else if views.len() < VIEWS_MAX {
            views.push(View {
                sys,
                sig: sig.to_string(),
                n,
                this_round: true,
            });
        }
    }
    let most = views.iter().filter(|v| v.sys == sys).map(|v| v.n).max();
    Some((sys, most.unwrap_or(n)))
}

fn changed(vals: &mut Vals, now: Vals) -> Vec<Change> {
    let mut out = Vec::new();
    for (i, v) in now.into_iter().enumerate() {
        if vals[i] != v {
            let old = std::mem::replace(&mut vals[i], v.clone());
            out.push((i, old, v));
        }
    }
    out.shrink_to_fit(); // kept for minutes
    out
}

/// The watched values after a sentence was taken: the nmea crate's own state (each sentence sets its part at once; the
/// app's screen takes them together at the RMC) and the keys kept beside it.
fn vals_nmea(p: &mut Pending, line: &str, n: &Nmea, params: &HashMap<String, Value>) -> Vals {
    let mut v = p.vals.clone();
    let body = line.rsplit_once('*').map_or(line, |(b, _)| b);
    let f: Vec<&str> = body.split(',').collect();
    let id = f[0].get(3..).unwrap_or("");
    let num = |x: Option<f64>| {
        x.filter(|x| x.is_finite())
            .map_or(Value::Null, |x| json!(x))
    };
    // f32 -> the decimal a person sees in the sentence (0.6, not 0.6000000238)
    let num32 = |x: Option<f32>| {
        x.filter(|x| x.is_finite()).map_or(Value::Null, |x| {
            json!(x.to_string().parse::<f64>().unwrap_or(f64::from(x)))
        })
    };
    let key = |k: &str| params.get(k).cloned().unwrap_or(Value::Null);
    let mut set = |k: &str, x: Value| v[at(k)] = x;
    set("lat", num(n.latitude));
    set("lon", num(n.longitude));
    set("alt", num32(n.altitude));
    set("geoid", num32(n.geoid_separation));
    set(
        "sats",
        n.num_of_fix_satellites.map_or(Value::Null, |x| json!(x)),
    );
    set("hdop", num32(n.hdop));
    set("vdop", num32(n.vdop));
    set("pdop", num32(n.pdop));
    set("speed", num32(n.speed_over_ground));
    set("course", num32(n.true_course));
    set("fix", key("ANY_fix_quality"));
    for (k, from) in [
        ("sd_lat", "gst_lat_sd"),
        ("sd_lon", "gst_lon_sd"),
        ("sd_alt", "gst_alt_sd"),
        ("rms", "gst_rms"),
        ("diff_age", "diff_age_s"),
        ("station", "diff_station"),
    ] {
        set(k, key(from));
    }
    for (k, from) in [("hacc", "UBX_POSITION_hAcc"), ("vacc", "UBX_POSITION_vAcc")] {
        set(
            k,
            key(from)
                .as_str()
                .and_then(|s| s.parse::<f64>().ok())
                .map_or(Value::Null, |x| json!(x)),
        );
    }
    for (k, from) in [
        ("used_GP", "GP_n_sats_used"),
        ("used_GL", "GL_n_sats_used"),
        ("used_GA", "GA_n_sats_used"),
        ("used_GB", "GB_n_sats_used"),
        ("used_GQ", "GQ_n_sats_used"),
        ("used_GI", "GI_n_sats_used"),
    ] {
        set(k, key(from));
    }
    let text = |i: usize| {
        f.get(i)
            .filter(|s| !s.is_empty())
            .map_or(Value::Null, |s| json!(s))
    };
    match id {
        "RMC" => {
            set("time", text(1));
            set("status", text(2));
            set("date", text(9));
        }
        "GGA" | "GNS" | "GST" => set("time", text(1)),
        "GSA" => set("mode", text(2)),
        "GSV" => {
            if let Some((k, c)) = in_view(&mut p.views, &f) {
                set(k, json!(c));
            }
        }
        _ => {}
    }
    v
}

/// u-blox protocol names (class, id) of the messages receivers commonly send or answer.
const UBX_NAMES: &[(u8, u8, &str)] = &[
    (0x01, 0x02, "NAV-POSLLH"),
    (0x01, 0x03, "NAV-STATUS"),
    (0x01, 0x04, "NAV-DOP"),
    (0x01, 0x06, "NAV-SOL"),
    (0x01, 0x07, "NAV-PVT"),
    (0x01, 0x12, "NAV-VELNED"),
    (0x01, 0x14, "NAV-HPPOSLLH"),
    (0x01, 0x21, "NAV-TIMEUTC"),
    (0x01, 0x22, "NAV-CLOCK"),
    (0x01, 0x30, "NAV-SVINFO"),
    (0x01, 0x35, "NAV-SAT"),
    (0x01, 0x3B, "NAV-SVIN"),
    (0x01, 0x3C, "NAV-RELPOSNED"),
    (0x01, 0x43, "NAV-SIG"),
    (0x01, 0x61, "NAV-EOE"),
    (0x02, 0x13, "RXM-SFRBX"),
    (0x02, 0x15, "RXM-RAWX"),
    (0x02, 0x32, "RXM-RTCM"),
    (0x04, 0x00, "INF-ERROR"),
    (0x04, 0x01, "INF-WARNING"),
    (0x04, 0x02, "INF-NOTICE"),
    (0x04, 0x03, "INF-TEST"),
    (0x04, 0x04, "INF-DEBUG"),
    (0x05, 0x00, "ACK-NAK"),
    (0x05, 0x01, "ACK-ACK"),
    (0x06, 0x00, "CFG-PRT"),
    (0x06, 0x01, "CFG-MSG"),
    (0x06, 0x08, "CFG-RATE"),
    (0x06, 0x09, "CFG-CFG"),
    (0x06, 0x24, "CFG-NAV5"),
    (0x06, 0x3E, "CFG-GNSS"),
    (0x06, 0x71, "CFG-TMODE3"),
    (0x06, 0x8A, "CFG-VALSET"),
    (0x06, 0x8B, "CFG-VALGET"),
    (0x06, 0x8C, "CFG-VALDEL"),
    (0x0A, 0x04, "MON-VER"),
    (0x0A, 0x09, "MON-HW"),
    (0x0A, 0x28, "MON-GNSS"),
    (0x0A, 0x36, "MON-COMMS"),
    (0x0A, 0x38, "MON-RF"),
    (0x0D, 0x01, "TIM-TP"),
    (0x10, 0x02, "ESF-MEAS"),
    (0x10, 0x10, "ESF-STATUS"),
    (0x10, 0x15, "ESF-INS"),
    (0x27, 0x03, "SEC-UNIQID"),
    (0x28, 0x00, "HNR-PVT"),
];

pub fn ubx_name(cls: u8, id: u8) -> String {
    UBX_NAMES
        .iter()
        .find(|(c, i, _)| (*c, *i) == (cls, id))
        .map_or_else(
            || format!("{cls:02X}-{id:02X}"),
            |(_, _, n)| (*n).to_string(),
        )
}

// ---- the ring: the last minutes, held by the glue ----

pub struct Ring {
    rows: VecDeque<Row>,
    bytes: usize,
    next: u64,
    vals: Vals,
    set_by: Vec<u64>, // the row that set each value
    heard: u64,       // the newest line from the receiver since the values started, 0: none
    corr: Cut,
}

impl Default for Ring {
    fn default() -> Self {
        Self {
            rows: VecDeque::new(),
            bytes: 0,
            next: 1,
            vals: no_vals(),
            set_by: vec![0; WATCHED.len()],
            heard: 0,
            corr: Cut::default(),
        }
    }
}

pub fn ring_add(g: &mut Ring, rows: Vec<Row>) {
    for mut r in rows {
        r.seq = g.next;
        g.next += 1;
        if r.src == "rx" {
            g.heard = r.seq;
        } else if r.src == "ev" && !r.changes.is_empty() {
            g.heard = 0; // the values start again
        }
        for (i, _, new) in &r.changes {
            g.vals[*i] = new.clone();
            r.was.push(std::mem::replace(&mut g.set_by[*i], r.seq));
        }
        g.bytes += r.bytes();
        g.rows.push_back(r);
    }
    while g.rows.len() > ROWS_MAX || g.bytes > BYTES_MAX {
        let Some(r) = g.rows.pop_front() else { break };
        g.bytes -= r.bytes();
    }
}

/// The shell's own row: `src` tx (to the receiver), up (to the caster) or ev (the link); anything else is refused.
pub fn ring_shell(
    g: &mut Ring,
    src: &str,
    kind: &str,
    id: &str,
    text: &str,
    n: usize,
    t_ms: u64,
) -> bool {
    let Some(src) = ["tx", "up", "ev"].into_iter().find(|s| *s == src) else {
        return false;
    };
    let Some(kind) = ["nmea", "text", "ubx", "rtcm", "bin", "ev"]
        .into_iter()
        .find(|s| *s == kind)
    else {
        return false;
    };
    let short = |s: &str, n: usize| {
        s.chars()
            .filter(|c| !c.is_control())
            .take(n)
            .collect::<String>()
    };
    ring_add(
        g,
        vec![row(
            t_ms,
            src,
            kind,
            short(id, 40),
            short(text, TEXT_MAX),
            n,
        )],
    );
    true
}

/// Bytes sent to the receiver or the caster, as rows a person can read.
pub fn ring_sent(g: &mut Ring, src: &str, data: &[u8], t_ms: u64) {
    if data.starts_with(&[0xB5, 0x62]) && data.len() >= 8 {
        let id = format!("UBX {}", ubx_name(data[2], data[3]));
        ring_shell(g, src, "ubx", &id, &hex(data, HEX_MAX), data.len(), t_ms);
        return;
    }
    let line = data
        .iter()
        .rposition(|c| *c != b'\r' && *c != b'\n')
        .map_or(&data[..0], |e| &data[..=e]);
    if !line.is_empty() && printable(line) {
        let s = String::from_utf8_lossy(line).into_owned();
        if s.starts_with('$') {
            ring_shell(g, src, "nmea", &nmea_id(&s), &s, data.len(), t_ms);
        } else {
            ring_shell(g, src, "text", "text", &s, data.len(), t_ms);
        }
    } else if !data.is_empty() {
        ring_shell(
            g,
            src,
            "bin",
            "binary",
            &hex(data, HEX_MAX),
            data.len(),
            t_ms,
        );
    }
}

/// Corrections as they came from the caster or the radio.
pub fn ring_corr(g: &mut Ring, data: &[u8], t_ms: u64) {
    let mut out = Vec::new();
    let mut cut = std::mem::take(&mut g.corr);
    cut_feed(&mut cut, data, false, t_ms, "corr", &mut out);
    g.corr = cut;
    ring_add(g, out);
}

pub fn ring_clear(g: &mut Ring) {
    g.rows.clear();
    g.bytes = 0;
}

fn row_json(r: &Row) -> Value {
    let ch: Vec<Value> = r
        .changes
        .iter()
        .map(|(i, a, b)| json!([WATCHED[*i], a, b]))
        .collect();
    json!([r.seq, r.t_ms, r.src, r.kind, r.id, r.text, r.n, r.verdict, r.why, ch])
}

/// `after >= 0`: the oldest rows behind it; else `before > 0`: the newest rows in front of it; else the newest rows.
/// `vals`: the values as the newest row left them (`last`).
pub fn ring_rows(g: &Ring, after: i64, before: i64, max: usize) -> Value {
    let first = g.rows.front().map_or(g.next, |r| r.seq);
    let len = g.rows.len();
    let idx = |seq: i64| (seq.max(0) as u64).saturating_sub(first).min(len as u64) as usize; // of the row `seq`
    let (a, b) = if after >= 0 {
        let a = if (after as u64) < first {
            0
        } else {
            idx(after.saturating_add(1))
        };
        (a, a.saturating_add(max).min(len))
    } else {
        let b = if before > 0 { idx(before) } else { len };
        (b.saturating_sub(max), b)
    };
    let rows: Vec<Value> = g.rows.range(a..b).map(row_json).collect();
    let vals: Map<String, Value> = WATCHED
        .iter()
        .zip(&g.vals)
        .filter(|(_, v)| !v.is_null())
        .map(|(k, v)| ((*k).to_string(), v.clone()))
        .collect();
    json!({"v": ROWS_V, "rows": rows, "first": first, "last": g.next - 1, "vals": vals})
}

/// Rows for a viewer of a live share, at most `bytes` of JSON: the ones after `after`, or the newest that fit when that
/// many are waiting (the viewer sees the numbers jump). What was sent to the receiver and the caster goes as id and
/// length only. Nothing from before the row `floor` (the share started there) is told: no row, no old value, and no value
/// while the receiver has sent no line since.
pub fn ring_share(g: &Ring, after: i64, floor: i64, bytes: usize) -> Value {
    let floor = u64::try_from(floor).unwrap_or(0);
    let after = after.max(floor as i64);
    let mut out = ring_rows(g, i64::MAX, 0, 0);
    if g.heard <= floor {
        out["vals"] = json!({}); // nothing came from the receiver since: they are older than the share
    }
    let from = u64::try_from(after).unwrap_or(0);
    let mut left = bytes.saturating_sub(out.to_string().len());
    let mut rows = Vec::new();
    for r in g.rows.iter().rev().take_while(|r| r.seq > from) {
        let mut j = row_json(r);
        if matches!(r.src, "tx" | "up") {
            j[5] = Value::from("");
        }
        for (k, was) in r.was.iter().enumerate() {
            if *was <= floor {
                j[9][k][1] = Value::Null; // an old value from before the share
            }
        }
        let n = j.to_string().len() + 1;
        if n > left {
            break;
        }
        left -= n;
        rows.push(j);
    }
    rows.reverse();
    out["rows"] = Value::Array(rows);
    out
}

pub fn ring_len(g: &Ring) -> (usize, usize) {
    (g.rows.len(), g.bytes)
}
