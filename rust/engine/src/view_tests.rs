// The view-state vectors (vectors/view/*.ndjson.gz, recorded from Bluetooth GNSS's Dart code by its
// test/view_vectors_test.dart): every input replayed through the view module must give the snapshot
// the Dart code gave, value and type (int / double) alike. The snapshot's "mock_line" is Dart's text:
// [english_mock_line] writes it from the view state, as the panels will.
use crate::view::*;
use serde_json::{Map, Value};

/// A JSON value that keeps int and double apart and can hold NaN (the files tag them).
#[derive(Clone, Debug)]
enum T {
	Null,
	B(bool),
	I(i64),
	F(f64),
	S(String),
	L(Vec<T>),
	M(Vec<(String, T)>),
}

fn untag(v: &Value) -> T {
	match v {
		Value::Null => T::Null,
		Value::Bool(b) => T::B(*b),
		Value::Number(n) if n.is_f64() => T::F(n.as_f64().unwrap()),
		Value::Number(n) => T::I(n.as_i64().expect("an int that fits i64")),
		Value::String(s) => T::S(s.clone()),
		Value::Array(a) => T::L(a.iter().map(untag).collect()),
		Value::Object(m) => {
			if m.len() == 1 {
				if let Some(f) = m.get("$f") {
					return T::F(match f {
						Value::String(s) if s == "nan" => f64::NAN,
						Value::String(s) if s == "inf" => f64::INFINITY,
						Value::String(s) if s == "-inf" => f64::NEG_INFINITY,
						x => x.as_f64().expect("$f number"),
					});
				}
			}
			T::M(m.iter().map(|(k, x)| (k.clone(), untag(x))).collect())
		}
	}
}

/// An input event for the module: the tags removed into serde_json numbers (a whole double stays
/// a double: serde_json keeps 5.0 as an f64).
fn to_value(t: &T) -> Value {
	match t {
		T::Null => Value::Null,
		T::B(b) => Value::Bool(*b),
		T::I(i) => Value::from(*i),
		T::F(f) => serde_json::Number::from_f64(*f).map(Value::Number).unwrap_or(Value::Null),
		T::S(s) => Value::String(s.clone()),
		T::L(l) => Value::Array(l.iter().map(to_value).collect()),
		T::M(m) => Value::Object(m.iter().map(|(k, x)| (k.clone(), to_value(x))).collect()),
	}
}

fn from_value(v: &Value) -> T {
	untag(v)
}

fn get<'a>(t: &'a T, k: &str) -> &'a T {
	match t {
		T::M(m) => m.iter().find(|(x, _)| x == k).map(|(_, v)| v).unwrap_or(&T::Null),
		_ => &T::Null,
	}
}

fn opt(v: Option<f64>) -> T {
	v.map(T::F).unwrap_or(T::Null)
}

fn m(pairs: Vec<(&str, T)>) -> T {
	T::M(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

/// Dart's double.toStringAsFixed(1): the exact binary value, rounded half away from zero.
pub fn dart_fixed1(v: f64) -> String {
	if v.is_nan() {
		return "NaN".into();
	}
	let neg = v.is_sign_negative();
	let digits = format!("{:.60}", v.abs());
	let (int_part, frac) = digits.split_once('.').unwrap();
	let mut int: Vec<u8> = int_part.bytes().collect();
	let first = frac.as_bytes()[0];
	let rest = &frac.as_bytes()[1..];
	let mut d1 = first - b'0';
	let up = rest[0] >= b'5';
	if up {
		d1 += 1;
		if d1 == 10 {
			d1 = 0;
			let mut i = int.len();
			loop {
				if i == 0 {
					int.insert(0, b'1');
					break;
				}
				i -= 1;
				if int[i] == b'9' {
					int[i] = b'0';
				} else {
					int[i] += 1;
					break;
				}
			}
		}
	}
	format!("{}{}.{}", if neg { "-" } else { "" }, String::from_utf8(int).unwrap(), d1)
}

/// channels.dart mockStatusFor's text for a [MockLine].
pub fn english_mock_line(l: &MockLine) -> String {
	match l {
		MockLine::Waiting => "No data".into(),
		MockLine::NoFix => "NOT SENT - receiver has no fix".into(),
		MockLine::DemoLocal => "DEMO - shown here only, not sent".into(),
		MockLine::Off => "OFF - sending to Android is turned off in Settings".into(),
		MockLine::NotTaken => "NOT SENT - Android did not take the position".into(),
		MockLine::Sent { ago_s, expired, held } => {
			let mut s = format!("location sent {} s ago", dart_fixed1(*ago_s));
			if *expired {
				s += " (expired)";
			} else if *held {
				s += " (held while stopped)";
			}
			format!("{} - {s}", if *expired { "NOT SENT" } else { "OK" })
		}
	}
}

fn stats(s: Option<PlotStats>) -> T {
	let Some(s) = s else { return T::Null };
	m(vec![
		("n", T::I(s.n as i64)),
		("span_ms", T::I(s.span_ms)),
		("mean_lat", T::F(s.mean_lat)),
		("mean_lon", T::F(s.mean_lon)),
		("mean_alt", opt(s.mean_alt)),
		("n_alt", T::I(s.n_alt as i64)),
		("sd_e", opt(s.sd_e)),
		("sd_n", opt(s.sd_n)),
		("sd_u", opt(s.sd_u)),
		("drms", opt(s.drms)),
		("cep50", opt(s.cep50)),
		("cep95", opt(s.cep95)),
		("max_h", T::F(s.max_h)),
		("ell_a", opt(s.ell_a)),
		("ell_b", opt(s.ell_b)),
		("ell_deg", opt(s.ell_deg)),
		("by_fix", T::L(s.by_fix.iter().map(|x| T::I(*x)).collect())),
	])
}

/// The snapshot test/support/view_recorder.dart viewSnapshot takes, from the view.
fn snapshot(v: &View) -> T {
	let (s, age) = v.send;
	let last = v.track.pts.back().map(|p| T::L(vec![T::F(p.lat), T::F(p.lon), T::I(p.ms), T::B(p.new_seg)])).unwrap_or(T::Null);
	let sl = samples_last(&v.samples).map(|(a, b, c, d, e)| T::L(vec![T::F(a), T::F(b), T::F(c), T::I(d as i64), T::F(e)])).unwrap_or(T::Null);
	m(vec![
		("send", m(vec![("state", T::S(s.name().into())), ("age_s", T::F(age)), ("live", T::B(send_is_live(s))), ("values_live", T::B(values_live(s, age))), ("fix_word_live", T::B(fix_word_live(s, age))), ("pvt_off", T::S(v.pvt_off.clone()))])),
		("mock_line", T::S(english_mock_line(&v.mock_line))),
		("held_kmh", T::I(v.held_kmh)),
		("position_live", T::B(position_is_live(s, age))),
		(
			"sats",
			m(vec![
				(
					"list",
					T::L(v.sats.iter().map(|x| m(vec![("sys", T::S(x.sys.clone())), ("prn", T::I(x.prn)), ("el", opt(x.el)), ("az", opt(x.az)), ("cn0", opt(x.cn0)), ("used", T::B(x.used)), ("sigs", T::L(x.sigs.iter().map(|g| T::L(vec![T::I(g.0), T::F(g.1)])).collect()))])).collect()),
				),
				("stale", T::B(v.sats_stale)),
				("used_prns", T::L(v.used_prns.iter().map(|(s, l)| T::L(vec![T::S(s.clone()), T::L(l.iter().map(|x| T::I(*x)).collect())])).collect())),
				("no_gsv", T::B(v.no_gsv)),
			]),
		),
		(
			"pos",
			m(vec![
				("marker", v.marker.map(|p| T::L(vec![T::F(p.0), T::F(p.1)])).unwrap_or(T::Null)),
				("antenna", v.antenna.map(|p| T::L(vec![T::F(p.0), T::F(p.1)])).unwrap_or(T::Null)),
				("by_sys", T::M(v.pos_by_sys.iter().map(|(k, p)| (k.clone(), T::L(vec![T::F(p.0), T::F(p.1)]))).collect())),
			]),
		),
		("params", T::M(v.params.iter().map(|(k, x)| (k.clone(), from_value(x))).collect())),
		("track", m(vec![("n", T::I(v.track.pts.len() as i64)), ("segments", T::I(track_segments(&v.track.pts) as i64)), ("last", last)])),
		(
			"trip",
			m(vec![
				("distance_m", T::F(v.trip.distance_m)),
				("session_ms", T::I(v.trip.session_ms)),
				("moving_ms", T::I(v.trip.moving_ms)),
				("avg_moving_speed", opt(trip_avg_moving_speed(&v.trip))),
				("max_speed", T::F(v.trip.max_speed)),
				("ascent_m", T::F(v.trip.ascent_m)),
				("descent_m", T::F(v.trip.descent_m)),
			]),
		),
		("samples", m(vec![("n", T::I(v.samples.len as i64)), ("last", sl), ("all", stats(plot_stats(&v.samples, 0, -1))), ("min1", stats(plot_stats(&v.samples, 60000, -1)))])),
	])
}

/// Libm-backed figures (the plot statistics) may differ in the last bits between Dart and Rust.
fn loose(path: &str) -> bool {
	path.starts_with(".samples.all.") || path.starts_with(".samples.min1.")
}

fn diff(want: &T, got: &T, path: &str, out: &mut Vec<String>) {
	match (want, got) {
		(T::M(a), T::M(b)) => {
			let mut keys: Vec<&String> = a.iter().map(|x| &x.0).chain(b.iter().map(|x| &x.0)).collect();
			keys.sort();
			keys.dedup();
			for k in keys {
				diff(get(want, k), get(got, k), &format!("{path}.{k}"), out);
			}
		}
		(T::L(a), T::L(b)) => {
			if a.len() != b.len() {
				out.push(format!("{path}: length {} != {}", a.len(), b.len()));
				return;
			}
			for (i, (x, y)) in a.iter().zip(b).enumerate() {
				diff(x, y, &format!("{path}[{i}]"), out);
			}
		}
		(T::F(a), T::F(b)) => {
			let same = (a.is_nan() && b.is_nan()) || a.to_bits() == b.to_bits() || a == b || (loose(path) && (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1e-300));
			if !same {
				out.push(format!("{path}: want {a:?}, got {b:?}"));
			}
		}
		(T::I(a), T::I(b)) if a == b => {}
		(T::B(a), T::B(b)) if a == b => {}
		(T::S(a), T::S(b)) if a == b => {}
		(T::Null, T::Null) => {}
		_ => out.push(format!("{path}: want {want:?}, got {got:?}")),
	}
}

fn replay_file(path: &std::path::Path) -> Result<usize, String> {
	let mut text = String::new();
	std::io::Read::read_to_string(&mut flate2::read::GzDecoder::new(std::fs::File::open(path).map_err(|e| format!("{e}"))?), &mut text).map_err(|e| format!("{e}"))?;
	let mut v = view_new();
	let mut n = 0;
	for (i, line) in text.lines().filter(|l| !l.is_empty()).enumerate() {
		let row: Value = serde_json::from_str(line).map_err(|e| format!("line {}: {e}", i + 1))?;
		let input = untag(&row["in"]);
		let now = match get(&input, "now") {
			T::I(x) => *x,
			_ => return Err(format!("line {}: no now", i + 1)),
		};
		match get(&input, "kind") {
			T::S(k) if k == "event" => {
				let Value::Object(ev) = to_value(get(&input, "ev")) else { return Err(format!("line {}: no ev", i + 1)) };
				view_event(&mut v, &ev, now);
			}
			T::S(k) if k == "tick" => view_tick(&mut v, now),
			T::S(k) if k == "reset_status" => view_reset_status(&mut v),
			T::S(k) if k == "reset_plot" => view_reset_plot(&mut v),
			other => return Err(format!("line {}: kind {other:?}", i + 1)),
		}
		let want = untag(&row["out"]);
		let mut out = Vec::new();
		diff(&want, &snapshot(&v), "", &mut out);
		if !out.is_empty() {
			return Err(format!("line {} ({:?}):\n{}", i + 1, get(&input, "kind"), out.into_iter().take(10).collect::<Vec<_>>().join("\n")));
		}
		n += 1;
	}
	Ok(n)
}

fn vector_files() -> Vec<std::path::PathBuf> {
	let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/view");
	let mut f: Vec<_> = std::fs::read_dir(dir).map(|d| d.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.to_string_lossy().ends_with(".ndjson.gz")).collect()).unwrap_or_default();
	f.sort();
	f
}

#[test]
fn view_vectors_replay_as_dart_gave_them() {
	let files = vector_files();
	assert!(files.len() > std::env::var("VIEW_MIN_FILES").ok().and_then(|x| x.parse().ok()).unwrap_or(50), "vectors/view holds {} files", files.len());
	let mut fails = Vec::new();
	let mut lines = 0;
	for f in &files {
		match replay_file(f) {
			Ok(n) => lines += n,
			Err(e) => fails.push(format!("{}: {e}", f.file_name().unwrap().to_string_lossy())),
		}
	}
	assert!(fails.is_empty(), "{} of {} files differ:\n{}", fails.len(), files.len(), fails.join("\n\n"));
	assert!(lines > 1000, "{lines} lines");
}

#[test]
fn dart_fixed1_rounds_the_exact_value_half_away_from_zero() {
	for (v, s) in [(0.25, "0.3"), (1.25, "1.3"), (1.45, "1.4"), (0.04, "0.0"), (-0.04, "-0.0"), (-0.25, "-0.3"), (9.95, "9.9"), (9.96, "10.0"), (99.95, "100.0"), (0.0, "0.0"), (12.0, "12.0")] {
		assert_eq!(dart_fixed1(v), s, "{v}");
	}
}

#[test]
fn view_json_is_versioned_and_has_every_part() {
	let mut v = view_new();
	let mut ev = Map::new();
	ev.insert("lat".into(), Value::from(48.1));
	ev.insert("lon".into(), Value::from(11.5));
	ev.insert("ANY_rmc_ts".into(), Value::from(1_700_000_000_000i64));
	ev.insert("mock_location_set_ts".into(), Value::from(1_700_000_000_000i64));
	ev.insert("mock_location_system_ts".into(), Value::from(1_700_000_000_000i64));
	view_event(&mut v, &ev, 1_700_000_000_100);
	let j = view_json(&v);
	assert_eq!(j["view_v"], 1);
	for k in ["send", "mock_line", "held_kmh", "position_live", "sats", "pos", "params", "track", "trip", "samples"] {
		assert!(j.get(k).is_some(), "{k}");
	}
	assert_eq!(j["send"]["state"], "sending");
	assert_eq!(j["mock_line"]["kind"], "sent");
}
