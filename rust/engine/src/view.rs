// The view state (batray_merge phase 3, bluetooth_gnss docs/phase3_spec.md): what the screen derives
// from the engine events, as Bluetooth GNSS's Dart code does it today (channels.dart, ui_logic.dart
// sendState / sendGapStep / sendFreshFor, gnss_view.dart, status_logic.dart, session_plot.dart,
// plot_logic.dart, trip_logic.dart). A port, rule for rule: the vectors recorded from the Dart code
// (vectors/view/) must replay here unchanged, so every Dart type test ("is int", "is double",
// "== true") has its exact counterpart. No clock, IO or globals: the caller gives the time.
use serde_json::{Map, Value};
use std::collections::{BTreeMap, VecDeque};

pub const VIEW_V: u32 = 1;

// ---------------------------------------------------------------- Dart value tests

fn is_int(v: Option<&Value>) -> Option<i64> {
	match v {
		Some(Value::Number(n)) if !n.is_f64() => n.as_i64(),
		_ => None,
	}
}
fn is_double(v: Option<&Value>) -> Option<f64> {
	match v {
		Some(Value::Number(n)) if n.is_f64() => n.as_f64(),
		_ => None,
	}
}
fn is_num(v: Option<&Value>) -> Option<f64> {
	match v {
		Some(Value::Number(n)) => n.as_f64(),
		_ => None,
	}
}
fn is_true(v: Option<&Value>) -> bool {
	matches!(v, Some(Value::Bool(true)))
}
fn is_str(v: Option<&Value>) -> Option<&str> {
	match v {
		Some(Value::String(s)) => Some(s.as_str()),
		_ => None,
	}
}
/// Dart's `x != null` on a map lookup: missing and null are the same.
fn present(v: Option<&Value>) -> bool {
	!matches!(v, None | Some(Value::Null))
}
fn status_invalid(ev: &Map<String, Value>) -> bool {
	is_str(ev.get("status")) == Some("Invalid")
}
/// session_plot.dart _d: a double, or an int as a double.
fn num_d(v: Option<&Value>) -> Option<f64> {
	if let Some(d) = is_double(v) {
		return Some(d);
	}
	is_int(v).map(|i| i as f64)
}
/// Dart math.max / math.min: NaN wins.
fn dmax(a: f64, b: f64) -> f64 {
	if a.is_nan() || b.is_nan() {
		f64::NAN
	} else if a > b {
		a
	} else {
		b
	}
}
fn dmin(a: f64, b: f64) -> f64 {
	if a.is_nan() || b.is_nan() {
		f64::NAN
	} else if a < b {
		a
	} else {
		b
	}
}
/// Dart's double.round(): half away from zero (as f64::round).
fn dround(v: f64) -> i64 {
	v.round() as i64
}

// ---------------------------------------------------------------- send state (ui_logic.dart)

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SendState {
	Waiting,
	Sending,
	Stale,
	NoFix,
	NotSent,
	NoRmc,
	DemoLocal,
	Off,
	ShownStale,
}

impl SendState {
	pub fn name(self) -> &'static str {
		match self {
			SendState::Waiting => "waiting",
			SendState::Sending => "sending",
			SendState::Stale => "stale",
			SendState::NoFix => "noFix",
			SendState::NotSent => "notSent",
			SendState::NoRmc => "noRmc",
			SendState::DemoLocal => "demoLocal",
			SendState::Off => "off",
			SendState::ShownStale => "shownStale",
		}
	}
}

pub const SEND_FRESH_MS: i64 = 3000;
pub const SEND_RHYTHM_MAX_MS: i64 = 30000;

/// sendFreshFor: Dart takes Object? and tests `is int`.
pub fn send_fresh_for(gap: Option<&Value>) -> i64 {
	match is_int(gap) {
		Some(g) if g > 1000 && g <= SEND_RHYTHM_MAX_MS => 2 * g + 1000,
		_ => SEND_FRESH_MS,
	}
}
fn fresh_for_opt(gap: Option<i64>) -> i64 {
	match gap {
		Some(g) if g > 1000 && g <= SEND_RHYTHM_MAX_MS => 2 * g + 1000,
		_ => SEND_FRESH_MS,
	}
}

/// sendGapStep: (time kept, last gap, interval to judge by).
pub fn send_gap_step(last_sent: i64, last_gap: i64, sent: i64, judged: Option<i64>) -> (i64, i64, Option<i64>) {
	let gap = if last_sent > 0 { sent.wrapping_sub(last_sent) } else { 0 };
	if gap <= 0 || gap > SEND_RHYTHM_MAX_MS {
		return (sent, last_gap, if last_sent > 0 { judged } else { None });
	}
	(sent, gap, if last_gap > 0 { Some(gap.min(last_gap)) } else { None })
}

/// sendState over the last event's mock keys (or a raw event: Dart calls it on both).
pub fn send_state(ev: &Map<String, Value>, now: i64) -> (SendState, f64) {
	if ev.is_empty() {
		return (SendState::Waiting, 0.0);
	}
	let gap = ev.get("send_gap_ms");
	if status_invalid(ev) {
		if let Some(shown) = is_int(ev.get("shown_ms")) {
			if now.wrapping_sub(shown) >= send_fresh_for(gap) {
				return (SendState::Waiting, now.wrapping_sub(shown) as f64 / 1000.0);
			}
		}
		return (SendState::NoFix, 0.0);
	}
	let demo = is_true(ev.get("mock_demo_not_sent"));
	if demo || is_true(ev.get("mock_send_off")) {
		let at = is_int(ev.get("mock_location_system_ts")).or_else(|| is_int(ev.get("shown_ms")));
		if let Some(at) = at {
			if now.wrapping_sub(at) >= send_fresh_for(gap) {
				return (SendState::ShownStale, now.wrapping_sub(at) as f64 / 1000.0);
			}
		}
		return (if demo { SendState::DemoLocal } else { SendState::Off }, 0.0);
	}
	let Some(ts) = is_int(ev.get("mock_location_set_ts")) else {
		return (SendState::Waiting, 0.0);
	};
	if ts == 0 {
		let shown = is_int(ev.get("shown_ms"));
		return match shown {
			Some(s) if now.wrapping_sub(s) >= send_fresh_for(gap) => (SendState::NotSent, now.wrapping_sub(s) as f64 / 1000.0),
			_ => (SendState::NotSent, 0.0),
		};
	}
	let sent = is_int(ev.get("mock_location_system_ts")).unwrap_or(ts);
	let age = now.wrapping_sub(sent) as f64 / 1000.0;
	(if age * 1000.0 < send_fresh_for(gap) as f64 { SendState::Sending } else { SendState::Stale }, age)
}

pub fn send_is_live(s: SendState) -> bool {
	matches!(s, SendState::Sending | SendState::DemoLocal | SendState::Off)
}
pub fn values_live(s: SendState, age: f64) -> bool {
	send_is_live(s) || (s == SendState::NotSent && age == 0.0)
}
/// fix_badge.dart fixWordLive.
pub fn fix_word_live(s: SendState, age: f64) -> bool {
	values_live(s, age) || s == SendState::NoFix
}
/// map_screen.dart positionIsLive.
pub fn position_is_live(s: SendState, age: f64) -> bool {
	!matches!(s, SendState::Stale | SendState::ShownStale | SendState::NoFix | SendState::NotSent | SendState::NoRmc) && !(s == SendState::Waiting && age > 0.0)
}

// ---------------------------------------------------------------- the "Location sent" line

/// The inputs of channels.dart mockStatusFor's line, not its text (the panels write it).
#[derive(Clone, Debug, PartialEq)]
pub enum MockLine {
	/// const.dart waitingDev ("No data")
	Waiting,
	NoFix,
	DemoLocal,
	Off,
	NotTaken,
	Sent { ago_s: f64, expired: bool, held: bool },
}

fn mock_status_for(ev: &Map<String, Value>, now: i64, gap: Option<Option<i64>>) -> Option<MockLine> {
	if status_invalid(ev) {
		return Some(if send_state(ev, now).0 == SendState::Waiting { MockLine::Waiting } else { MockLine::NoFix });
	}
	if is_true(ev.get("mock_demo_not_sent")) {
		return Some(MockLine::DemoLocal);
	}
	if is_true(ev.get("mock_send_off")) {
		return Some(MockLine::Off);
	}
	let ts = is_int(ev.get("mock_location_set_ts"))?;
	if ts == 0 {
		return Some(MockLine::NotTaken);
	}
	let sent = is_int(ev.get("mock_location_system_ts")).unwrap_or(ts);
	let ago = now.wrapping_sub(sent) as f64 / 1000.0;
	// gapMs ?? ev["send_gap_ms"]: an explicit null gap falls back to the event's own key
	let fresh = match gap {
		Some(Some(g)) => fresh_for_opt(Some(g)),
		_ => send_fresh_for(ev.get("send_gap_ms")),
	};
	let ok = ago * 1000.0 < fresh as f64;
	Some(MockLine::Sent { ago_s: ago, expired: !ok, held: ok && is_true(ev.get("mock_held")) })
}

// ---------------------------------------------------------------- satellites (gnss_view.dart)

pub const SYS_ORDER: [&str; 6] = ["GP", "GL", "GA", "GB", "GQ", "GI"];
pub const MAX_SATS: usize = 64;
pub const MAX_SIGS: usize = 8;
pub const MAX_USED_PRNS: usize = 64;

#[derive(Clone, Debug, PartialEq)]
pub struct Sat {
	pub sys: String,
	pub prn: i64,
	pub el: Option<f64>,
	pub az: Option<f64>,
	pub cn0: Option<f64>,
	pub used: bool,
	pub sigs: Vec<(i64, f64)>,
}

fn num_in(v: Option<&Value>, lo: f64, hi: f64) -> Option<f64> {
	let d = is_num(v)?;
	if !d.is_finite() || d < lo || d > hi {
		return None;
	}
	Some(d)
}

fn parse_sigs(v: Option<&Value>) -> Vec<(i64, f64)> {
	let Some(Value::Array(l)) = v else {
		return Vec::new();
	};
	let mut out: Vec<(i64, f64)> = Vec::new();
	for p in l {
		if out.len() >= MAX_SIGS {
			break;
		}
		let Value::Array(p) = p else { continue };
		if p.len() != 2 {
			continue;
		}
		let id = is_int(p.first());
		let cn0 = num_in(p.get(1), 0.0, 99.0);
		match (id, cn0) {
			(Some(id), Some(c)) if (1..=15).contains(&id) && !out.iter().any(|e| e.0 == id) => out.push((id, c)),
			_ => {}
		}
	}
	out.sort_by_key(|e| e.0);
	out
}

fn sys_index(s: &str) -> i64 {
	SYS_ORDER.iter().position(|x| *x == s).map(|i| i as i64).unwrap_or(-1)
}

/// parseSats: None when not a list (the event carried no satellite update).
pub fn parse_sats(v: Option<&Value>) -> Option<Vec<Sat>> {
	let Some(Value::Array(l)) = v else {
		return None;
	};
	let mut out = Vec::new();
	for e in l {
		if out.len() >= MAX_SATS {
			break;
		}
		let Value::Object(e) = e else { continue };
		let (Some(sys), Some(prn)) = (is_str(e.get("sys")), is_int(e.get("prn"))) else { continue };
		if !SYS_ORDER.contains(&sys) || prn <= 0 || prn > 999 || out.iter().any(|x: &Sat| x.sys == sys && x.prn == prn) {
			continue; // a repeated satellite: the first is kept (then the order does not hang on the sort)
		}
		out.push(Sat {
			sys: sys.to_string(),
			prn,
			el: num_in(e.get("el"), -90.0, 90.0),
			az: num_in(e.get("az"), 0.0, 360.0),
			cn0: num_in(e.get("cn0"), 0.0, 99.0),
			used: is_true(e.get("used")),
			sigs: parse_sigs(e.get("sigs")),
		});
	}
	// Dart's List.sort is not stable either way the keys never tie (sys, prn are a key)
	out.sort_by(|a, b| sys_index(&a.sys).cmp(&sys_index(&b.sys)).then(a.prn.cmp(&b.prn)));
	Some(out)
}

pub fn parse_used_prns(v: Option<&Value>) -> Vec<(String, Vec<i64>)> {
	let Some(Value::Object(m)) = v else {
		return Vec::new();
	};
	let mut out = Vec::new();
	for sys in SYS_ORDER {
		let Some(Value::Array(l)) = m.get(sys) else { continue };
		let mut prns: Vec<i64> = Vec::new();
		for p in l {
			if prns.len() >= MAX_USED_PRNS {
				break;
			}
			if let Some(p) = is_int(Some(p)) {
				if p > 0 && p <= 999 && !prns.contains(&p) {
					prns.push(p);
				}
			}
		}
		if !prns.is_empty() {
			prns.sort();
			out.push((sys.to_string(), prns));
		}
	}
	out
}

pub fn parse_pos_by_sys(v: Option<&Value>) -> Option<BTreeMap<String, (f64, f64)>> {
	let Some(Value::Object(m)) = v else {
		return None;
	};
	let mut out = BTreeMap::new();
	for (k, p) in m {
		let Value::Array(p) = p else { continue };
		if k.encode_utf16().count() != 2 || p.len() != 2 { // Dart String.length counts UTF-16 units
			continue;
		}
		if let (Some(la), Some(lo)) = (num_in(p.first(), -90.0, 90.0), num_in(p.get(1), -180.0, 180.0)) {
			out.insert(k.clone(), (la, lo));
		}
	}
	Some(out)
}

pub fn shift_pos_by_sys(by: BTreeMap<String, (f64, f64)>, ev: &Map<String, Value>) -> BTreeMap<String, (f64, f64)> {
	let bl = is_num(ev.get("mock_location_base_lat"));
	let bo = is_num(ev.get("mock_location_base_lon"));
	let datum = present(ev.get("mock_datum"));
	let (sl, so) = if datum {
		(is_num(ev.get("lat")), is_num(ev.get("lon")))
	} else {
		(is_num(ev.get("mock_location_set_lat")), is_num(ev.get("mock_location_set_lon")))
	};
	let (Some(bl), Some(bo), Some(sl), Some(so)) = (bl, bo, sl, so) else {
		return by;
	};
	if by.is_empty() {
		return by;
	}
	let (dl, dlo) = (sl - bl, so - bo);
	if !dl.is_finite() || !dlo.is_finite() || (dl == 0.0 && dlo == 0.0) {
		return by;
	}
	by.into_iter().map(|(k, (a, o))| (k, (a + dl, o + dlo))).collect()
}

// ---------------------------------------------------------------- unknown keys (status_logic.dart)

/// status_logic.dart absentIsUnknown, in its order.
pub const ABSENT_IS_UNKNOWN: &[&str] = &[
	"accuracy_h_m", "accuracy_v_m", "accuracy_3d_m", "accuracy_h_src", "accuracy_v_src",
	"gst_rms", "gst_lat_sd", "gst_lon_sd", "gst_alt_sd", "diff_age_s", "diff_station",
	"rx_rate_hz", "rx_bytes_per_s", "rx_model", "rx_fw", "rx_hw", "rx_protver", "rx_battery_pct",
	"logfile_rx", "logfile_rx_n_bytes", "logfile_location", "logfile_location_n_bytes", "logfile_paused", "logfile_files", "logfile_files_n_bytes",
	"gnss_week_rollover",
	"ANY_alt", "ANY_ellipsoidal_height", "ANY_geoidal_height", "ANY_pdop",
	"hdop", "vdop",
];

fn absent_is_unknown() -> impl Iterator<Item = &'static str> {
	ABSENT_IS_UNKNOWN.iter().copied()
}

pub fn is_fix_event(ev: &Map<String, Value>) -> bool {
	ev.contains_key("lat") || ev.contains_key("fix_status") || ev.contains_key("pvt_source")
}

/// status_logic.dart fixQualityOf.
fn fix_quality_of(ev: &Map<String, Value>) -> Option<&Value> {
	let a = ev.get("ANY_fix_quality");
	if matches!(a, Some(Value::String(s)) if !s.is_empty()) || is_int(a).is_some() {
		return a;
	}
	ev.get("fix_quality")
}

/// mock_options_logic.dart holdKmhOf: a number of [0, 1, 2, 3, 5], else 0.
fn hold_kmh_of(v: Option<&Value>) -> i64 {
	let n = match v {
		Some(Value::Number(n)) => n.as_f64(),
		// num.tryParse: an int form first (hex included), then a double
		Some(Value::String(s)) => dart_int_parse(s).map(|i| i as f64).or_else(|| dart_trim(s).parse::<f64>().ok().filter(|_| dart_num_parse_ok(s))),
		None | Some(Value::Null) => None,
		Some(other) => other.to_string().parse::<f64>().ok(),
	};
	match n {
		Some(x) if [0.0, 1.0, 2.0, 3.0, 5.0].contains(&x) => x as i64,
		_ => 0,
	}
}
/// num.tryParse takes decimal, hex ("0x") and exponent forms; the hold choices are plain small numbers,
/// so only the plain decimal forms matter here.
fn dart_num_parse_ok(s: &str) -> bool {
	let t = dart_trim(s);
	!t.is_empty() && t.bytes().all(|c| c.is_ascii_digit() || c == b'.' || c == b'-' || c == b'+' || c == b'e' || c == b'E')
}

// ---------------------------------------------------------------- track, samples, trip (plot_logic.dart, trip_logic.dart)

pub const TRACK_MAX: usize = 3600;
pub const TRACK_MIN_GAP_MS: i64 = 1000;
pub const TRACK_MIN_MOVE_M: f64 = 1.0;
pub const TRACK_STILL_MS: i64 = 30000;
pub const TRACK_BREAK_MS: i64 = 5000;
pub const FIX_RHYTHM_MAX_MS: i64 = 30000;
pub const SAMPLES_MAX: usize = 36000;
pub const EARTH_RADIUS_M: f64 = 6371008.8;
pub const FIX_NAMES: usize = 9;
pub const FIX_TIME_STUCK_MS: i64 = 3000;
pub const FIX_TIME_JUMP_MS: i64 = 86400000;

pub fn fix_break_for(prev: i64, prev2: i64) -> i64 {
	let mut r = 0;
	for d in [prev, prev2] {
		if d > 0 && d <= FIX_RHYTHM_MAX_MS && (r == 0 || d < r) {
			r = d;
		}
	}
	let slow = 2 * r + 1000;
	if r > 0 && slow > TRACK_BREAK_MS {
		slow
	} else {
		TRACK_BREAK_MS
	}
}

/// plot_logic.dart fixIndex: 0..8, -1 = unknown.
pub fn fix_index(q: Option<&Value>) -> i64 {
	if let Some(i) = is_int(q) {
		return if (0..FIX_NAMES as i64).contains(&i) { i } else { -1 };
	}
	let Some(s) = is_str(q) else { return -1 };
	if s.is_empty() {
		return -1;
	}
	if let Some(n) = dart_int_parse(s) {
		return if (0..FIX_NAMES as i64).contains(&n) { n } else { -1 };
	}
	match dart_lower(s).as_str() {
		"invalid" => 0,
		"gps" => 1,
		"dgps" => 2,
		"pps" => 3,
		"rtk" => 4,
		"floatrtk" => 5,
		"estimated" => 6,
		"manual" => 7,
		"simulation" => 8,
		_ => -1,
	}
}
/// Dart's String.trim (and int / double.tryParse): Unicode White_Space plus U+FEFF (R2-V1).
fn dart_trim(s: &str) -> &str {
	s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}
/// Dart's String.toLowerCase: U+0130 is "i" (Rust's full mapping adds U+0307, R2-V2); the only
/// character whose full lowercase mapping is more than one character.
fn dart_lower(s: &str) -> String {
	s.chars().flat_map(|c| if c == '\u{130}' { 'i'.to_lowercase() } else { c.to_lowercase() }).collect()
}
/// int.tryParse: surrounding blanks, an optional sign, decimal digits or 0x hex.
fn dart_int_parse(s: &str) -> Option<i64> {
	let s = dart_trim(s); // int.tryParse takes surrounding blanks
	let (neg, body) = match s.strip_prefix('-') {
		Some(b) => (true, b),
		None => (false, s.strip_prefix('+').unwrap_or(s)),
	};
	let v = if let Some(h) = body.strip_prefix("0x").or_else(|| body.strip_prefix("0X")) {
		if h.is_empty() || !h.bytes().all(|c| c.is_ascii_hexdigit()) {
			return None;
		}
		i64::from_str_radix(h, 16).ok()?
	} else {
		if body.is_empty() || !body.bytes().all(|c| c.is_ascii_digit()) {
			return None;
		}
		body.parse::<i64>().ok()?
	};
	Some(if neg { -v } else { v })
}

pub fn en_of(lat: f64, lon: f64, lat0: f64, lon0: f64) -> (f64, f64) {
	let k = EARTH_RADIUS_M * std::f64::consts::PI / 180.0;
	let mut dlon = lon - lon0;
	if dlon > 180.0 {
		dlon -= 360.0;
	} else if dlon < -180.0 {
		dlon += 360.0;
	}
	(dlon * k * (lat0 * std::f64::consts::PI / 180.0).cos(), (lat - lat0) * k)
}

fn is_lat_lon(lat: f64, lon: f64) -> bool {
	lat.is_finite() && lon.is_finite() && lat.abs() <= 90.0 && lon.abs() <= 180.0 && !(lat == 0.0 && lon == 0.0)
}

#[derive(Clone, Debug, PartialEq)]
pub struct TrackPt {
	pub lat: f64,
	pub lon: f64,
	pub ms: i64,
	pub new_seg: bool,
}

#[derive(Clone, Debug)]
pub struct Track {
	pub pts: VecDeque<TrackPt>,
	last_fix_ms: i64,
	prev_dt: i64,
	prev2_dt: i64,
	no_fix_since: bool,
}

fn track_new() -> Track {
	Track { pts: VecDeque::new(), last_fix_ms: -1, prev_dt: 0, prev2_dt: 0, no_fix_since: false }
}

fn track_add(s: &mut Track, lat: f64, lon: f64, ms: i64) -> bool {
	if !is_lat_lon(lat, lon) {
		return false;
	}
	let step = if s.last_fix_ms >= 0 && ms > s.last_fix_ms { ms.wrapping_sub(s.last_fix_ms) } else { 0 };
	let gap = s.last_fix_ms < 0 || ms < s.last_fix_ms || step > fix_break_for(s.prev_dt, s.prev2_dt);
	s.last_fix_ms = ms;
	s.prev2_dt = s.prev_dt;
	s.prev_dt = if s.no_fix_since { 0 } else { step };
	s.no_fix_since = false;
	if !gap {
		if let Some(last) = s.pts.back() {
			let dt = ms.wrapping_sub(last.ms);
			if dt < TRACK_MIN_GAP_MS {
				return false;
			}
			let (e, n) = en_of(lat, lon, last.lat, last.lon);
			if dt < TRACK_STILL_MS && e * e + n * n < TRACK_MIN_MOVE_M * TRACK_MIN_MOVE_M {
				return false;
			}
		}
	}
	s.pts.push_back(TrackPt { lat, lon, ms, new_seg: gap });
	while s.pts.len() > TRACK_MAX {
		s.pts.pop_front();
	}
	true
}

pub fn track_segments(pts: &VecDeque<TrackPt>) -> usize {
	let mut n = 0;
	for (i, p) in pts.iter().enumerate() {
		if p.new_seg || i == 0 {
			n += 1;
		}
	}
	n
}

/// plot_logic.dart FixClock / fixClockStep: one timeline for the track, Trip and samples.
#[derive(Clone, Debug, Default)]
struct FixClock {
	raw: i64,
	since: i64,
	phone: bool,
	any: bool,
	off: i64,
	last_use: i64,
	last_now: i64,
}

fn fix_time_step(raw: i64, since: i64, ts: i64, now: i64) -> (i64, i64, i64) {
	if ts <= 0 {
		return (ts, now, now);
	}
	if ts != raw {
		return (ts, now, ts);
	}
	(raw, since, if now.wrapping_sub(since) >= FIX_TIME_STUCK_MS { now } else { ts })
}

fn fix_clock_step(c: &mut FixClock, ts: i64, now: i64) -> i64 {
	let (raw, since, use_) = fix_time_step(c.raw, c.since, ts, now);
	let phone = ts <= 0 || use_ != ts;
	let first = since == now;
	c.raw = raw;
	c.since = since;
	let passed = if now > c.last_now { now.wrapping_sub(c.last_now) } else { 0 };
	if c.any && (phone != c.phone || (!phone && first && use_.wrapping_add(c.off).wrapping_sub(c.last_use) > passed.wrapping_add(FIX_TIME_JUMP_MS))) {
		c.off = c.last_use.wrapping_add(passed).wrapping_sub(use_);
	}
	c.phone = phone;
	c.any = true;
	let out = use_.wrapping_add(c.off);
	if phone || first {
		c.last_use = out;
		c.last_now = now;
	}
	out
}

#[derive(Clone, Debug)]
pub struct Samples {
	ms: Vec<f64>,
	lat: Vec<f64>,
	lon: Vec<f64>,
	alt: Vec<f64>,
	fix: Vec<i8>,
	start: usize,
	pub len: usize,
}

fn samples_new() -> Samples {
	Samples { ms: vec![0.0; SAMPLES_MAX], lat: vec![0.0; SAMPLES_MAX], lon: vec![0.0; SAMPLES_MAX], alt: vec![0.0; SAMPLES_MAX], fix: vec![0; SAMPLES_MAX], start: 0, len: 0 }
}
fn s_at(r: &Samples, i: usize) -> usize {
	(r.start + i) % SAMPLES_MAX
}

fn sample_add(r: &mut Samples, lat: f64, lon: f64, alt: f64, fix: i64, ms: i64) -> bool {
	if !is_lat_lon(lat, lon) {
		return false;
	}
	if r.len > 0 {
		let newest = r.ms[s_at(r, r.len - 1)];
		if ms as f64 == newest {
			return false;
		}
		if (ms as f64) < newest {
			r.start = 0;
			r.len = 0;
		}
	}
	let i = if r.len < SAMPLES_MAX { s_at(r, r.len) } else { r.start };
	if r.len < SAMPLES_MAX {
		r.len += 1;
	} else {
		r.start = (r.start + 1) % SAMPLES_MAX;
	}
	r.ms[i] = ms as f64;
	r.lat[i] = lat;
	r.lon[i] = lon;
	r.alt[i] = if alt.is_finite() { alt } else { f64::NAN };
	r.fix[i] = if fix < 0 || fix >= FIX_NAMES as i64 { -1 } else { fix as i8 };
	true
}

/// Sample `i` (0 = oldest) as (lat, lon, alt, fix, ms); None past the end (view_rows).
pub fn samples_get(r: &Samples, i: usize) -> Option<(f64, f64, f64, i8, f64)> {
	if i >= r.len {
		return None;
	}
	let j = s_at(r, i);
	Some((r.lat[j], r.lon[j], r.alt[j], r.fix[j], r.ms[j]))
}

/// The newest sample: lat, lon, alt (NaN = none), fix (-1 = unknown), ms.
pub fn samples_last(r: &Samples) -> Option<(f64, f64, f64, i8, f64)> {
	if r.len == 0 {
		return None;
	}
	let j = s_at(r, r.len - 1);
	Some((r.lat[j], r.lon[j], r.alt[j], r.fix[j], r.ms[j]))
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlotStats {
	pub n: usize,
	pub span_ms: i64,
	pub mean_lat: f64,
	pub mean_lon: f64,
	pub mean_alt: Option<f64>,
	pub n_alt: usize,
	pub sd_e: Option<f64>,
	pub sd_n: Option<f64>,
	pub sd_u: Option<f64>,
	pub drms: Option<f64>,
	pub cep50: Option<f64>,
	pub cep95: Option<f64>,
	pub max_h: f64,
	pub ell_a: Option<f64>,
	pub ell_b: Option<f64>,
	pub ell_deg: Option<f64>,
	pub by_fix: Vec<i64>,
}

fn rank_of(sorted: &[f64], p: f64) -> f64 {
	let k = ((p * sorted.len() as f64).ceil() as i64).clamp(1, sorted.len() as i64);
	sorted[(k - 1) as usize]
}

/// plotStats: the samples within [window_ms] of the newest (0 = all), of fix [only_fix] when >= 0.
pub fn plot_stats(r: &Samples, window_ms: i64, only_fix: i64) -> Option<PlotStats> {
	if r.len == 0 {
		return None;
	}
	let newest = r.ms[s_at(r, r.len - 1)];
	let mut idx = Vec::new();
	for i in 0..r.len {
		let j = s_at(r, i);
		if window_ms > 0 && newest - r.ms[j] > window_ms as f64 {
			continue;
		}
		if only_fix >= 0 && r.fix[j] as i64 != only_fix {
			continue;
		}
		idx.push(j);
	}
	let n = idx.len();
	if n == 0 {
		return None;
	}
	let (lat0, lon0) = (r.lat[idx[0]], r.lon[idx[0]]);
	let mut e = vec![0.0; n];
	let mut nn = vec![0.0; n];
	let mut u = vec![0.0; n];
	let mut ms = vec![0.0; n];
	let (mut se, mut sn, mut su) = (0.0, 0.0, 0.0);
	let mut n_alt = 0usize;
	let mut by_fix = vec![0i64; FIX_NAMES + 1];
	for k in 0..n {
		let j = idx[k];
		let (de, dn) = en_of(r.lat[j], r.lon[j], lat0, lon0);
		e[k] = de;
		nn[k] = dn;
		se += de;
		sn += dn;
		u[k] = r.alt[j];
		if !u[k].is_nan() {
			su += u[k];
			n_alt += 1;
		}
		ms[k] = r.ms[j];
		by_fix[if r.fix[j] < 0 { FIX_NAMES } else { r.fix[j] as usize }] += 1;
	}
	let me = se / n as f64;
	let mn = sn / n as f64;
	let mu = if n_alt > 0 { su / n_alt as f64 } else { f64::NAN };
	let (mut cee, mut cnn, mut cen, mut cuu) = (0.0, 0.0, 0.0, 0.0);
	let mut dist = vec![0.0; n];
	let mut max_h = 0.0;
	for k in 0..n {
		e[k] -= me;
		nn[k] -= mn;
		cee += e[k] * e[k];
		cnn += nn[k] * nn[k];
		cen += e[k] * nn[k];
		if !u[k].is_nan() {
			u[k] -= mu;
			cuu += u[k] * u[k];
		}
		dist[k] = (e[k] * e[k] + nn[k] * nn[k]).sqrt();
		if dist[k] > max_h {
			max_h = dist[k];
		}
	}
	dist.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
	let kk = EARTH_RADIUS_M * std::f64::consts::PI / 180.0;
	let mean_lat = lat0 + mn / kk;
	let mut mean_lon = lon0 + me / (kk * (lat0 * std::f64::consts::PI / 180.0).cos());
	if mean_lon > 180.0 {
		mean_lon -= 360.0;
	} else if mean_lon < -180.0 {
		mean_lon += 360.0;
	}
	let mut st = PlotStats {
		n,
		span_ms: dround(ms[n - 1] - ms[0]),
		mean_lat,
		mean_lon,
		mean_alt: if n_alt > 0 { Some(mu) } else { None },
		n_alt,
		sd_e: None,
		sd_n: None,
		sd_u: None,
		drms: None,
		cep50: None,
		cep95: None,
		max_h,
		ell_a: None,
		ell_b: None,
		ell_deg: None,
		by_fix,
	};
	if n >= 2 {
		let d = (n - 1) as f64;
		let (vee, vnn, ven) = (cee / d, cnn / d, cen / d);
		st.sd_e = Some(vee.sqrt());
		st.sd_n = Some(vnn.sqrt());
		st.drms = Some((vee + vnn).sqrt());
		let tr = vee + vnn;
		let det = vee * vnn - ven * ven;
		let disc = dmax(0.0, tr * tr / 4.0 - det).sqrt();
		let l1 = tr / 2.0 + disc;
		let l2 = dmax(0.0, tr / 2.0 - disc);
		st.ell_a = Some(l1.sqrt());
		st.ell_b = Some(l2.sqrt());
		let deg = 0.5 * (2.0 * ven).atan2(vnn - vee) * 180.0 / std::f64::consts::PI;
		st.ell_deg = Some(dart_mod(deg + 180.0, 180.0));
		st.cep50 = Some(rank_of(&dist, 0.5));
		st.cep95 = Some(rank_of(&dist, 0.95));
	}
	if n_alt >= 2 {
		st.sd_u = Some((cuu / (n_alt - 1) as f64).sqrt());
	}
	Some(st)
}
/// Dart's % on doubles: the result has the sign of the divisor.
fn dart_mod(a: f64, b: f64) -> f64 {
	let r = a % b;
	if r < 0.0 {
		r + b.abs()
	} else {
		r
	}
}

pub const TRIP_MIN_STEP_M: f64 = 1.0;
pub const TRIP_MAX_STEP_M: f64 = 25.0;
pub const TRIP_MIN_CLIMB_M: f64 = 3.0;
pub const TRIP_MAX_CLIMB_M: f64 = 20.0;
pub const TRIP_MOVING_MS: f64 = 0.5;
pub const TRIP_SPEED_MAX: f64 = 500.0;

#[derive(Clone, Debug)]
pub struct Trip {
	pub distance_m: f64,
	pub session_ms: i64,
	last_ms: i64,
	pub moving_ms: i64,
	pub max_speed: f64,
	pub ascent_m: f64,
	pub descent_m: f64,
	a_lat: Option<f64>,
	a_lon: Option<f64>,
	a_alt: Option<f64>,
	prev_speed: Option<f64>,
	pend_ms: i64,
	prev_dt: i64,
	prev2_dt: i64,
	no_fix: bool,
}

fn trip_new() -> Trip {
	Trip { distance_m: 0.0, session_ms: 0, last_ms: -1, moving_ms: 0, max_speed: 0.0, ascent_m: 0.0, descent_m: 0.0, a_lat: None, a_lon: None, a_alt: None, prev_speed: None, pend_ms: 0, prev_dt: 0, prev2_dt: 0, no_fix: false }
}

fn ok(v: Option<f64>) -> Option<f64> {
	v.filter(|x| x.is_finite())
}

pub fn trip_distance(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
	let r = 6371008.8;
	let pi = std::f64::consts::PI;
	let p1 = lat1 * pi / 180.0;
	let p2 = lat2 * pi / 180.0;
	let dp = p2 - p1;
	let dl = (lon2 - lon1) * pi / 180.0;
	let a = (dp / 2.0).sin() * (dp / 2.0).sin() + p1.cos() * p2.cos() * (dl / 2.0).sin() * (dl / 2.0).sin();
	2.0 * r * dmin(1.0, a.sqrt()).asin()
}

#[allow(clippy::too_many_arguments)]
fn trip_step(s: &mut Trip, t: i64, lat: f64, lon: f64, alt: Option<f64>, speed: Option<f64>, acc_h: Option<f64>, acc_v: Option<f64>) {
	if !lat.is_finite() || !lon.is_finite() || lat.abs() > 90.0 || lon.abs() > 180.0 {
		return;
	}
	if t == s.last_ms {
		return;
	}
	let step_ms = if s.last_ms >= 0 && t > s.last_ms { t.wrapping_sub(s.last_ms) } else { 0 };
	let gap = s.last_ms < 0 || t < s.last_ms || step_ms > fix_break_for(s.prev_dt, s.prev2_dt);
	s.prev2_dt = s.prev_dt;
	s.prev_dt = if s.no_fix { 0 } else { step_ms };
	s.no_fix = false;
	if s.last_ms >= 0 && t > s.last_ms {
		s.session_ms = s.session_ms.wrapping_add(t.wrapping_sub(s.last_ms));
	}
	let dt = if gap { 0 } else { t.wrapping_sub(s.last_ms) };
	s.last_ms = t;
	let sp = ok(speed).filter(|v| *v >= 0.0 && *v <= TRIP_SPEED_MAX);
	if gap {
		s.a_lat = Some(lat);
		s.a_lon = Some(lon);
		s.a_alt = ok(alt);
		s.prev_speed = sp;
		s.pend_ms = 0;
		return;
	}
	let step = dmax(TRIP_MIN_STEP_M, dmin(TRIP_MAX_STEP_M, ok(acc_h).filter(|v| *v > 0.0).unwrap_or(TRIP_MIN_STEP_M)));
	let d = trip_distance(s.a_lat.unwrap_or(f64::NAN), s.a_lon.unwrap_or(f64::NAN), lat, lon);
	let mut counted = false;
	if d > step {
		s.distance_m += d;
		s.a_lat = Some(lat);
		s.a_lon = Some(lon);
		counted = true;
	}
	if let Some(sp) = sp {
		s.pend_ms = 0;
		if sp > TRIP_MOVING_MS {
			s.moving_ms = s.moving_ms.wrapping_add(dt);
		}
	} else {
		s.pend_ms = s.pend_ms.wrapping_add(dt);
		if counted {
			s.moving_ms = s.moving_ms.wrapping_add(if d * 1000.0 > TRIP_MOVING_MS * s.pend_ms as f64 { s.pend_ms } else { dt });
			s.pend_ms = 0;
		}
	}
	if let (Some(sp), Some(prev)) = (sp, s.prev_speed) {
		s.max_speed = dmax(s.max_speed, dmin(sp, prev));
	}
	s.prev_speed = sp;
	if let Some(alt) = ok(alt) {
		match s.a_alt {
			None => s.a_alt = Some(alt),
			Some(a0) => {
				let climb = dmax(TRIP_MIN_CLIMB_M, dmin(TRIP_MAX_CLIMB_M, ok(acc_v).filter(|v| *v > 0.0).unwrap_or(TRIP_MIN_CLIMB_M)));
				let dh = alt - a0;
				if dh > climb {
					s.ascent_m += dh;
					s.a_alt = Some(alt);
				} else if dh < -climb {
					s.descent_m -= dh;
					s.a_alt = Some(alt);
				}
			}
		}
	}
}

/// trip_logic.dart tripFigures: avg moving speed is None before any moving time.
pub fn trip_avg_moving_speed(s: &Trip) -> Option<f64> {
	if s.moving_ms <= 0 {
		None
	} else {
		Some(s.distance_m / (s.moving_ms as f64 / 1000.0))
	}
}

// ---------------------------------------------------------------- the view

pub const SATS_STALE_SECS: i64 = 10;
pub const RATE_STALE_MS: i64 = 5000;
pub const NO_RMC_STALE_MS: i64 = 10000;
pub const NO_GSV_AFTER_SECS: i64 = 10;

/// Everything channels.dart and session_plot.dart hold between events.
#[derive(Clone, Debug)]
pub struct View {
	pub send: (SendState, f64),
	pub mock_line: MockLine,
	pub held_kmh: i64,
	pub pvt_off: String,
	pub sats: Vec<Sat>,
	pub sats_stale: bool,
	pub used_prns: Vec<(String, Vec<i64>)>,
	pub no_gsv: bool,
	pub pos_by_sys: BTreeMap<String, (f64, f64)>,
	pub marker: Option<(f64, f64)>,
	pub antenna: Option<(f64, f64)>,
	/// paramMap: every key seen, with the value the screen would show ("" = reset, null = unknown)
	pub params: BTreeMap<String, Value>,
	pub track: Track,
	pub trip: Trip,
	pub samples: Samples,
	/// bumped at every clear / reset of the track or the samples: a reader's cursor is void then (view_rows)
	pub track_gen: u64,
	pub samples_gen: u64,
	last_mock_ev: Map<String, Value>,
	sent_at: i64,
	sent_gap: i64,
	sent_judge: Option<i64>,
	sats_at: i64,
	sats_gap: i64,
	sats_judge: Option<i64>,
	no_rmc_at: i64,
	no_rmc_gap: i64,
	no_rmc_judge: Option<i64>,
	rate_at: i64,
	fix_run_at: i64,
	fix_last_at: i64,
	fix_run_n: i64,
	gsv_seen: bool,
	fix_clock: FixClock,
}

const FIXED_KEYS: [&str; 4] = ["ALL_GGA_count", "ALL_RMC_count", "rx_rate_hz", "rx_bytes_per_s"];

pub fn view_new() -> View {
	let mut params = BTreeMap::new();
	for k in FIXED_KEYS.iter().copied().chain(absent_is_unknown()) {
		params.insert(k.to_string(), Value::String(String::new()));
	}
	View {
		send: (SendState::Waiting, 0.0),
		mock_line: MockLine::Waiting,
		held_kmh: 0,
		pvt_off: String::new(),
		sats: Vec::new(),
		sats_stale: false,
		used_prns: Vec::new(),
		no_gsv: false,
		pos_by_sys: BTreeMap::new(),
		marker: None,
		antenna: None,
		params,
		track: track_new(),
		trip: trip_new(),
		samples: samples_new(),
		last_mock_ev: Map::new(),
		sent_at: 0,
		sent_gap: 0,
		sent_judge: None,
		sats_at: 0,
		sats_gap: 0,
		sats_judge: None,
		no_rmc_at: 0,
		no_rmc_gap: 0,
		no_rmc_judge: None,
		rate_at: 0,
		fix_run_at: 0,
		fix_last_at: 0,
		fix_run_n: 0,
		gsv_seen: false,
		fix_clock: FixClock::default(),
		track_gen: 0,
		samples_gen: 0,
	}
}

/// _setSend: the age is kept only when the shown second or the state changes.
fn set_send(v: &mut View, s: (SendState, f64)) {
	if v.send.0 != s.0 || dround(v.send.1) != dround(s.1) {
		v.send = s;
	}
}

fn send_gap_of(v: &mut View, ev: &Map<String, Value>, now: i64) -> Option<i64> {
	let ts = is_int(ev.get("mock_location_set_ts"));
	let sys = is_int(ev.get("mock_location_system_ts"));
	let local = is_true(ev.get("mock_send_off")) || is_true(ev.get("mock_demo_not_sent"));
	let no_pos = status_invalid(ev) || matches!(ts, Some(t) if t <= 0 && !local);
	if !no_pos && (ts.is_none() || (sys.is_none() && !local)) {
		return None;
	}
	let at = if !no_pos { sys.unwrap_or(now) } else { now };
	let (a, g, j) = send_gap_step(v.sent_at, v.sent_gap, at, v.sent_judge);
	v.sent_at = a;
	v.sent_gap = g;
	v.sent_judge = j;
	j
}

pub fn no_rmc_stale_for(gap: Option<i64>) -> i64 {
	fresh_for_opt(gap).max(NO_RMC_STALE_MS)
}
pub fn sats_stale_for(gap: Option<i64>) -> i64 {
	fresh_for_opt(gap).max(SATS_STALE_SECS * 1000)
}
pub fn no_gsv_after_for(gap: Option<i64>) -> i64 {
	fresh_for_opt(gap).max(NO_GSV_AFTER_SECS * 1000)
}
/// rateStaleFor(Object? hz).
pub fn rate_stale_for(hz: Option<&Value>) -> i64 {
	let Some(h) = is_num(hz) else { return RATE_STALE_MS };
	if !h.is_finite() || h <= 0.0 || 1000.0 / h > SEND_RHYTHM_MAX_MS as f64 {
		return RATE_STALE_MS;
	}
	let slow = dround(2000.0 / h) + 1000;
	slow.max(RATE_STALE_MS)
}

pub fn no_gsv_step(run_at: i64, n: i64, fix: bool, gsv_seen: bool, now: i64, gap: Option<i64>) -> (i64, i64, i64, bool) {
	if gsv_seen || !fix {
		return (0, 0, 0, false);
	}
	if run_at == 0 || now < run_at {
		return (now, now, 1, false);
	}
	(run_at, now, n.wrapping_add(1), n.wrapping_add(1) >= 3 && now.wrapping_sub(run_at) >= no_gsv_after_for(gap))
}

fn plot_feed(v: &mut View, ev: &Map<String, Value>, now: i64) {
	if status_invalid(ev) {
		v.track.no_fix_since = true;
		v.trip.no_fix = true;
		return;
	}
	let Some(raw) = is_int(ev.get("ANY_rmc_ts")) else { return };
	let (Some(lat), Some(lon)) = (num_d(ev.get("lat")), num_d(ev.get("lon"))) else { return };
	let ts = fix_clock_step(&mut v.fix_clock, raw, now);
	let t_last = v.track.pts.back().map(|p| p.ms);
	if track_add(&mut v.track, lat, lon, ts) && t_last.is_some_and(|m| ts < m) {
		v.track_gen = v.track_gen.wrapping_add(1); // time went back: a reader's cursor would skip the new points
	}
	let b_lat = num_d(ev.get("mock_location_base_lat")).unwrap_or(lat);
	let b_lon = num_d(ev.get("mock_location_base_lon")).unwrap_or(lon);
	let alt = num_d(ev.get("mock_location_base_alt")).or_else(|| num_d(ev.get("alt"))).unwrap_or(f64::NAN);
	trip_step(
		&mut v.trip,
		ts,
		b_lat,
		b_lon,
		if alt.is_nan() { None } else { Some(alt) },
		num_d(ev.get("speed_m_s")),
		num_d(ev.get("accuracy_h_m")).or_else(|| num_d(ev.get("mock_location_set_accuracy"))),
		num_d(ev.get("accuracy_v_m")),
	);
	let s_last = samples_last(&v.samples).map(|x| x.4);
	if sample_add(&mut v.samples, b_lat, b_lon, alt, fix_index(fix_quality_of(ev)), ts) && s_last.is_some_and(|m| (ts as f64) < m) {
		v.samples_gen = v.samples_gen.wrapping_add(1); // sample_add started again
	}
}

/// One engine event (channels.dart handleEngineEvent, the non-message branch).
pub fn view_event(v: &mut View, ev: &Map<String, Value>, now: i64) {
	if ev.contains_key("is_dev_msg_map") {
		return;
	}
	for k in ev.keys() {
		v.params.entry(k.clone()).or_insert_with(|| Value::String(String::new()));
	}
	let gap = send_gap_of(v, ev, now);
	if let Some(status) = mock_status_for(ev, now, Some(gap)) {
		v.mock_line = status;
		let mut m = Map::new();
		for k in ["status", "mock_location_set_ts", "mock_location_system_ts", "mock_demo_not_sent", "mock_send_off", "mock_held"] {
			m.insert(k.to_string(), ev.get(k).cloned().unwrap_or(Value::Null));
		}
		m.insert("send_gap_ms".to_string(), gap.map(Value::from).unwrap_or(Value::Null));
		m.insert("shown_ms".to_string(), Value::from(now));
		v.last_mock_ev = m;
		held_from(v, ev);
		let s = send_state(&v.last_mock_ev, now);
		set_send(v, s);
	}
	if let Some(sats) = parse_sats(ev.get("sats")) {
		v.sats = sats;
		let (a, g, j) = send_gap_step(v.sats_at, v.sats_gap, now, v.sats_judge);
		v.sats_at = a;
		v.sats_gap = g;
		v.sats_judge = j;
		v.sats_stale = false;
	}
	if !is_true(ev.get("gga_only")) {
		let used = parse_used_prns(ev.get("used_prns"));
		if used != v.used_prns {
			v.used_prns = used;
		}
	}
	let by = shift_pos_by_sys(parse_pos_by_sys(ev.get("pos_by_sys")).unwrap_or_default(), ev);
	if !by.is_empty() || !v.pos_by_sys.is_empty() {
		v.pos_by_sys = by;
	}
	if let (Some(la), Some(lo)) = (is_double(ev.get("lat")), is_double(ev.get("lon"))) {
		v.marker = Some((la, lo));
	}
	if let (Some(la), Some(lo)) = (is_double(ev.get("mock_location_base_lat")), is_double(ev.get("mock_location_base_lon"))) {
		v.antenna = Some((la, lo));
	}
	plot_feed(v, ev, now);
	let (mut gga, mut rmc) = (0i64, 0i64);
	let (mut has_gga, mut has_rmc, mut has_gsv) = (false, false, false);
	for (k, val) in ev {
		if let Some(i) = is_int(Some(val)) {
			if k.ends_with("_GGA_count") {
				gga = gga.wrapping_add(i);
				has_gga = true;
			} else if k.ends_with("_RMC_count") {
				rmc = rmc.wrapping_add(i);
				has_rmc = true;
			} else if i > 0 && k.ends_with("_GSV_count") {
				has_gsv = true;
			}
		}
		set_param(&mut v.params, k, val.clone());
	}
	// _noGsvEvent
	if has_gsv || v.sats_at > 0 {
		v.gsv_seen = true;
	}
	let fix = !status_invalid(ev) && is_double(ev.get("lat")).is_some() && is_double(ev.get("lon")).is_some() && !is_true(ev.get("gga_only"));
	let (a, l, n, verdict) = no_gsv_step(v.fix_run_at, v.fix_run_n, fix, v.gsv_seen, now, v.sent_judge);
	v.fix_run_at = a;
	v.fix_last_at = l;
	v.fix_run_n = n;
	v.no_gsv = verdict;
	if present(ev.get("rx_rate_hz")) || present(ev.get("rx_bytes_per_s")) {
		v.rate_at = now;
	}
	if is_fix_event(ev) {
		for k in absent_is_unknown() {
			if !ev.contains_key(k) {
				if let Some(p) = v.params.get_mut(k) {
					*p = Value::Null;
				}
			}
		}
	}
	if has_gga {
		set_param(&mut v.params, "ALL_GGA_count", Value::from(gga));
	}
	if has_rmc {
		set_param(&mut v.params, "ALL_RMC_count", Value::from(rmc));
	}
	let pvt_off = is_str(ev.get("pvt_off")).filter(|s| !s.is_empty()).map(str::to_string);
	let gga_only = gga > 0 && rmc == 0;
	if (gga_only || pvt_off.is_some()) && status_invalid(&v.last_mock_ev) && send_state(&v.last_mock_ev, now).0 == SendState::Waiting {
		v.last_mock_ev = Map::new();
		v.mock_line = MockLine::Waiting;
	}
	if v.last_mock_ev.is_empty() && pvt_off.is_some() {
		no_rmc_seen(v, now);
		v.pvt_off = pvt_off.unwrap_or_default();
		set_send(v, (SendState::NoRmc, 0.0));
	} else if v.last_mock_ev.is_empty() && gga_only {
		no_rmc_seen(v, now);
		v.pvt_off = String::new();
		set_send(v, (SendState::NoRmc, 0.0));
	}
}

/// paramMap's ValueNotifier: a new value == the old one (Dart: 1 == 1.0) leaves the old one, type included.
fn set_param(p: &mut BTreeMap<String, Value>, k: &str, val: Value) {
	if let (Some(Value::Number(o)), Value::Number(n)) = (p.get(k), &val) {
		if o.as_f64().is_some() && o.as_f64() == n.as_f64() && (o.is_f64() || n.is_f64() || o.as_i64() == n.as_i64()) {
			return;
		}
	}
	p.insert(k.to_string(), val);
}

fn no_rmc_seen(v: &mut View, now: i64) {
	let (a, g, j) = send_gap_step(v.no_rmc_at, v.no_rmc_gap, now, v.no_rmc_judge);
	v.no_rmc_at = a;
	v.no_rmc_gap = g;
	v.no_rmc_judge = j;
}

fn held_from(v: &mut View, ev: &Map<String, Value>) {
	let held = is_true(ev.get("mock_held"));
	let k = if held { hold_kmh_of(ev.get("mock_hold_kmh")) } else { 0 };
	v.held_kmh = if held && k == 0 { 1 } else { k };
}

/// The 2 s state check (mockStatusTick).
pub fn view_tick(v: &mut View, now: i64) {
	// satsTick
	let st = v.sats_at > 0 && now.wrapping_sub(v.sats_at) > sats_stale_for(v.sats_judge);
	v.sats_stale = st;
	// rateTick
	if v.rate_at != 0 && now.wrapping_sub(v.rate_at) > rate_stale_for(v.params.get("rx_rate_hz")) {
		v.rate_at = 0;
		for k in ["rx_rate_hz", "rx_bytes_per_s"] {
			if let Some(p) = v.params.get_mut(k) {
				*p = Value::Null;
			}
		}
	}
	// noGsvTick
	if v.no_gsv && now.wrapping_sub(v.fix_last_at) > fresh_for_opt(v.sent_judge) {
		v.fix_run_at = 0;
		v.fix_last_at = 0;
		v.fix_run_n = 0;
		v.no_gsv = false;
	}
	if v.last_mock_ev.is_empty() {
		let (s, age) = v.send;
		if (s == SendState::NoRmc && now.wrapping_sub(v.no_rmc_at) > no_rmc_stale_for(v.no_rmc_judge)) || (s == SendState::Waiting && age > 0.0) {
			let a = if v.sent_at > 0 && now > v.no_rmc_at { now.wrapping_sub(v.no_rmc_at) as f64 / 1000.0 } else { 0.0 };
			set_send(v, (SendState::Waiting, a));
			v.pvt_off = String::new();
		}
		return;
	}
	if let Some(line) = mock_status_for(&v.last_mock_ev, now, None) {
		v.mock_line = line;
	}
	let s = send_state(&v.last_mock_ev, now);
	set_send(v, s);
}

/// The map's Clear track (session_plot.dart sessionTrackClear).
pub fn view_clear_track(v: &mut View) {
	v.track = track_new();
	v.track_gen = v.track_gen.wrapping_add(1);
}

/// The position plot's Clear (sessionSamplesClear).
pub fn view_clear_samples(v: &mut View) {
	v.samples.start = 0;
	v.samples.len = 0;
	v.samples_gen = v.samples_gen.wrapping_add(1);
}

/// The Trip section's "Start the trip figures again" (trip_logic.dart tripClear); the next fix starts it.
pub fn view_clear_trip(v: &mut View) {
	v.trip = trip_new();
}

fn stats_json(s: Option<PlotStats>) -> Value {
	let Some(s) = s else { return Value::Null };
	serde_json::json!({
		"n": s.n, "span_ms": s.span_ms, "mean_lat": s.mean_lat, "mean_lon": s.mean_lon, "mean_alt": opt_f(s.mean_alt), "n_alt": s.n_alt,
		"sd_e": opt_f(s.sd_e), "sd_n": opt_f(s.sd_n), "sd_u": opt_f(s.sd_u), "drms": opt_f(s.drms), "cep50": opt_f(s.cep50), "cep95": opt_f(s.cep95),
		"max_h": s.max_h, "ell_a": opt_f(s.ell_a), "ell_b": opt_f(s.ell_b), "ell_deg": opt_f(s.ell_deg), "by_fix": s.by_fix,
	})
}

/// The plot's statistics, asked for while the plot is open (36000 samples: not part of every
/// view state): the whole session ("all") and the last minute ("min1"), each null without samples.
pub fn view_stats_json(v: &View) -> Value {
	serde_json::json!({"all": stats_json(plot_stats(&v.samples, 0, -1)), "min1": stats_json(plot_stats(&v.samples, 60000, -1))})
}

/// mockStatusReset: connect, link lost.
pub fn view_reset_status(v: &mut View) {
	v.sats = Vec::new();
	v.sats_at = 0;
	v.sats_gap = 0;
	v.sats_judge = None;
	v.no_rmc_at = 0;
	v.no_rmc_gap = 0;
	v.no_rmc_judge = None;
	v.sats_stale = false;
	v.used_prns = Vec::new();
	v.no_gsv = false;
	v.fix_run_at = 0;
	v.fix_last_at = 0;
	v.fix_run_n = 0;
	v.gsv_seen = false;
	v.pos_by_sys = BTreeMap::new();
	v.marker = None;
	v.antenna = None;
	set_send(v, (SendState::Waiting, 0.0));
	v.pvt_off = String::new();
	for p in v.params.values_mut() {
		*p = Value::String(String::new());
	}
	v.rate_at = 0;
	v.sent_at = 0;
	v.sent_gap = 0;
	v.sent_judge = None;
	if v.last_mock_ev.is_empty() && v.mock_line == MockLine::Waiting {
		return;
	}
	v.last_mock_ev = Map::new();
	v.held_kmh = 0;
	v.mock_line = MockLine::Waiting;
}

/// sessionPlotReset: a new session.
pub fn view_reset_plot(v: &mut View) {
	v.fix_clock = FixClock::default();
	v.track = track_new();
	v.samples.start = 0;
	v.samples.len = 0;
	v.track_gen = v.track_gen.wrapping_add(1);
	v.samples_gen = v.samples_gen.wrapping_add(1);
	v.trip = trip_new();
}

fn mock_line_json(m: &MockLine) -> Value {
	match m {
		MockLine::Waiting => serde_json::json!({"kind": "waiting"}),
		MockLine::NoFix => serde_json::json!({"kind": "noFix"}),
		MockLine::DemoLocal => serde_json::json!({"kind": "demoLocal"}),
		MockLine::Off => serde_json::json!({"kind": "off"}),
		MockLine::NotTaken => serde_json::json!({"kind": "notTaken"}),
		MockLine::Sent { ago_s, expired, held } => serde_json::json!({"kind": "sent", "ago_s": ago_s, "expired": expired, "held": held}),
	}
}

fn opt_f(v: Option<f64>) -> Value {
	match v {
		Some(x) if x.is_finite() => Value::from(x),
		_ => Value::Null,
	}
}

/// The view state (v1): values and keys, no sentences. Plot statistics are not in it: they are
/// asked for with [view_stats_json] while the plot is open.
pub fn view_json(v: &View) -> Value {
	let (s, age) = v.send;
	let sats: Vec<Value> = v
		.sats
		.iter()
		.map(|x| serde_json::json!({"sys": x.sys, "prn": x.prn, "el": opt_f(x.el), "az": opt_f(x.az), "cn0": opt_f(x.cn0), "used": x.used, "sigs": x.sigs.iter().map(|g| serde_json::json!([g.0, g.1])).collect::<Vec<_>>()}))
		.collect();
	let last = v.track.pts.back().map(|p| serde_json::json!([p.lat, p.lon, p.ms, p.new_seg]));
	serde_json::json!({
		"view_v": VIEW_V,
		"send": {"state": s.name(), "age_s": age, "live": send_is_live(s), "values_live": values_live(s, age), "fix_word_live": fix_word_live(s, age), "pvt_off": v.pvt_off},
		"mock_line": mock_line_json(&v.mock_line),
		"held_kmh": v.held_kmh,
		"position_live": position_is_live(s, age),
		"sats": {"list": sats, "stale": v.sats_stale, "used_prns": v.used_prns.iter().map(|(s, l)| serde_json::json!([s, l])).collect::<Vec<_>>(), "no_gsv": v.no_gsv},
		"pos": {
			"marker": v.marker.map(|p| serde_json::json!([p.0, p.1])),
			"antenna": v.antenna.map(|p| serde_json::json!([p.0, p.1])),
			"by_sys": v.pos_by_sys.iter().map(|(k, p)| (k.clone(), serde_json::json!([p.0, p.1]))).collect::<Map<String, Value>>(),
		},
		"params": v.params.iter().map(|(k, x)| (k.clone(), x.clone())).collect::<Map<String, Value>>(),
		"track": {"n": v.track.pts.len(), "segments": track_segments(&v.track.pts), "last": last},
		"trip": {"distance_m": v.trip.distance_m, "session_ms": v.trip.session_ms, "moving_ms": v.trip.moving_ms, "avg_moving_speed": trip_avg_moving_speed(&v.trip), "max_speed": v.trip.max_speed, "ascent_m": v.trip.ascent_m, "descent_m": v.trip.descent_m},
		"samples": {"n": v.samples.len, "last": samples_last(&v.samples).map(|(a, b, c, d, e)| serde_json::json!([a, b, opt_f(Some(c)), d, e]))},
	})
}
