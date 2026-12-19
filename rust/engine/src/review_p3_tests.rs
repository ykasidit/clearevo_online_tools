// Phase 3 review (Fable; bluetooth_gnss docs/phase3_spec.md). Inputs the recorded drives never carry.
// Each file in vectors/view/ was written by Bluetooth GNSS's Dart code
// (its test/review_p3_view_test.dart feeds the inputs through the real handler and records what the
// Dart view state gives); the view module must give the same. Findings P3-1..P3-7 fail today, P3-8
// (the rings at their caps) and the fuzz pass. P3-11 is about view_json itself.
use crate::view::*;
use crate::view_replay::replay_file;
use serde_json::{Map, Value};

fn replay(name: &str) {
	let p = std::path::PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/view")).join(format!("{name}.ndjson.gz"));
	if let Err(e) = replay_file(&p) {
		panic!("{name}: Dart gave another view state:\n{e}");
	}
}

/// P3-1: more than 32 satellites with one (system, number) twice. Dart's List.sort is not stable
/// above 32 entries, Rust's sort_by is: the twins come out in another order (other el / az / cn0).
#[test]
fn p3_1_sats_with_a_repeated_number_are_in_darts_order() {
	replay("p3_1_sats_dups");
}

/// P3-2: a key sent as the int 1, then as the double 1.0 (and 0.0 then 0). Dart's ValueNotifier
/// keeps its value when the new one is == (1 == 1.0), so the screen's value keeps its first type.
#[test]
fn p3_2_a_param_keeps_its_value_when_the_new_one_is_equal() {
	replay("p3_2_param_retype");
}

/// P3-3: fix quality " 4" / "5\n": Dart's int.tryParse takes blanks around the digits
/// (dart_int_parse says "no blanks").
#[test]
fn p3_3_a_fix_quality_text_with_blanks_is_its_number() {
	replay("p3_3_fixq_blank");
}

/// P3-4: mock_hold_kmh "0x5": Dart's num.tryParse takes hex, hold_kmh_of parses a decimal only.
#[test]
fn p3_4_a_hold_speed_in_hex_is_its_number() {
	replay("p3_4_hold_hex");
}

/// P3-5: Dart's int arithmetic wraps. Two talkers' counts whose sum passes i64 and a send time far
/// from the clock panic here in a debug build ("attempt to add / subtract with overflow") and
/// wrap in a release one: garbage input must never be a crash.
#[test]
fn p3_5a_counts_that_overflow_wrap_as_in_dart() {
	replay("p3_5a_count_overflow");
}
#[test]
fn p3_5b_a_send_time_far_from_the_clock_wraps_as_in_dart() {
	replay("p3_5b_ts_overflow");
}

/// P3-6: a NaN double is still "is double" in Dart: the marker moves to it and its key shows NaN.
/// serde_json has no NaN, so view_event cannot be given one (the replay turns it into null).
#[test]
fn p3_6_a_nan_double_is_a_double() {
	replay("p3_6_nan_input");
}

/// P3-7: a per-system position under a key of one character outside the BMP: Dart's
/// String.length is 2 (UTF-16 units), chars().count() is 1.
#[test]
fn p3_7_a_position_key_is_measured_in_utf16_units() {
	replay("p3_7_by_sys_astral");
}

/// P3-8 (passes): the track ring at its cap of 3600 (the recorded drives hold at most 100 points).
#[test]
fn p3_8_the_track_ring_at_its_cap() {
	replay("p3_8_track_wrap");
}

fn num(v: &Value) -> f64 {
	match v {
		Value::Object(m) => m["$f"].as_f64().unwrap(),
		x => x.as_f64().unwrap(),
	}
}
fn near(a: f64, b: f64, what: &str) {
	assert!((a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1e-300), "{what}: Dart {a}, here {b}");
}

/// P3-8 (passes): the samples ring past its cap of 36000 (the recorded drives hold at most 178
/// samples). The same 36100 fixes as Dart's test; its last snapshot is p3_8_samples_wrap.json.
#[test]
fn p3_8_the_samples_ring_past_its_cap() {
	let want: Value = serde_json::from_str(include_str!("../vectors/view/p3_8_samples_wrap.json")).unwrap();
	let t0 = 1_700_000_000_000i64;
	let mut v = view_new();
	for i in 0..36100i64 {
		let mut ev = Map::new();
		ev.insert("status".into(), Value::from("Valid"));
		ev.insert("lat".into(), Value::from(10.0 + i as f64 * 1e-6));
		ev.insert("lon".into(), Value::from(20.0 + (i % 7) as f64 * 1e-6));
		ev.insert("alt".into(), Value::from(100.0 + (i % 5) as f64));
		ev.insert("speed_m_s".into(), Value::from(1.0));
		ev.insert("fix_quality".into(), Value::from(if i % 3 == 0 { 4 } else { 1 }));
		for k in ["ANY_rmc_ts", "mock_location_set_ts", "mock_location_system_ts"] {
			ev.insert(k.into(), Value::from(t0 + i * 100));
		}
		view_event(&mut v, &ev, t0 + i * 100 + 5);
	}
	assert_eq!(v.samples.len as i64, want["samples"]["n"].as_i64().unwrap());
	let last = samples_last(&v.samples).unwrap();
	let wl = &want["samples"]["last"];
	assert_eq!((last.0, last.1, last.2, last.3 as i64, last.4), (num(&wl[0]), num(&wl[1]), num(&wl[2]), wl[3].as_i64().unwrap(), num(&wl[4])));
	for (key, win) in [("all", 0), ("min1", 60000)] {
		let s = plot_stats(&v.samples, win, -1).unwrap();
		let w = &want["samples"][key];
		assert_eq!(s.n as i64, w["n"].as_i64().unwrap(), "{key} n");
		assert_eq!(s.span_ms, w["span_ms"].as_i64().unwrap(), "{key} span");
		assert_eq!(s.n_alt as i64, w["n_alt"].as_i64().unwrap(), "{key} n_alt");
		assert_eq!(Value::from(s.by_fix.clone()), w["by_fix"], "{key} by_fix");
		near(num(&w["mean_lat"]), s.mean_lat, "mean_lat");
		near(num(&w["mean_lon"]), s.mean_lon, "mean_lon");
		near(num(&w["mean_alt"]), s.mean_alt.unwrap(), "mean_alt");
		near(num(&w["sd_n"]), s.sd_n.unwrap(), "sd_n");
		near(num(&w["sd_u"]), s.sd_u.unwrap(), "sd_u");
		near(num(&w["drms"]), s.drms.unwrap(), "drms");
		near(num(&w["cep50"]), s.cep50.unwrap(), "cep50");
		near(num(&w["cep95"]), s.cep95.unwrap(), "cep95");
		near(num(&w["max_h"]), s.max_h, "max_h");
	}
	assert_eq!(v.track.pts.len() as i64, want["track"]["n"].as_i64().unwrap());
	let p = v.track.pts.back().unwrap();
	assert_eq!((p.lat, p.lon, p.ms), (num(&want["track"]["last"][0]), num(&want["track"]["last"][1]), want["track"]["last"][2].as_i64().unwrap()));
	near(num(&want["trip"]["distance_m"]), v.trip.distance_m, "trip distance");
	assert_eq!(v.trip.session_ms, want["trip"]["session_ms"].as_i64().unwrap());
	assert_eq!(v.trip.moving_ms, want["trip"]["moving_ms"].as_i64().unwrap());
	assert_eq!((v.trip.ascent_m, v.trip.descent_m), (num(&want["trip"]["ascent_m"]), num(&want["trip"]["descent_m"])));
}

/// P3-11: the vectors compare a snapshot the test code builds from the View's fields
/// (view_replay::snapshot), never view_json, the contract's output. The spec's view state v1 has
/// "samples: count and the statistics of the plot's windows", every field present or null;
/// view_json carries only the count, so a panel cannot draw the plot from it.
#[test]
fn p3_11_view_json_carries_the_samples_the_spec_names() {
	let mut v = view_new();
	let mut ev = Map::new();
	ev.insert("lat".into(), Value::from(48.1));
	ev.insert("lon".into(), Value::from(11.5));
	ev.insert("ANY_rmc_ts".into(), Value::from(1_700_000_000_000i64));
	view_event(&mut v, &ev, 1_700_000_000_100);
	let j = view_json(&v);
	assert_eq!(j["samples"]["n"], 1);
	let s = j["samples"].as_object().unwrap();
	assert!(s.contains_key("last"), "view_json's samples has no \"last\": {}", j["samples"]);
	// fixed after review: the window statistics are asked for while the plot is open (36000
	// samples are not summed for every view state at 10 Hz): view_stats_json, compared by the replay
	let st = view_stats_json(&v);
	for k in ["all", "min1"] {
		assert!(st[k].is_object(), "view_stats_json has no \"{k}\": {st}");
	}
}

/// P3-12: what the 95 recorded files hold. 32 of 47 single-rule changes to view.rs (a constant
/// moved, a branch removed: the trip rules, the hold, pvt_off, the datum shift, the per-band
/// signals, the no-GSV count, the rate's age...) still replay every file: the drives never feed
/// those rules. This names the inputs and states no file carries; the review's fuzz
/// (bluetooth_gnss test/review_p3_fuzz_test.dart) writes files that do.
#[test]
fn p3_12_the_recorded_vectors_carry_what_the_view_reads() {
	use std::io::Read;
	let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/view");
	let mut seen: std::collections::BTreeMap<&str, bool> = [
		"ev.pvt_off (a binary position with its feature off)",
		"ev.mock_held true",
		"ev.mock_datum",
		"ev.sats[].sigs (per-band levels)",
		"ev.speed_m_s",
		"ev.pvt_source or ev.fix_status (a fix event without lat)",
		"out.held_kmh > 0",
		"out.trip.ascent_m > 0",
		"out.trip.max_speed > 0",
		"out.track.n at its cap 3600",
		"out.samples.n at its cap 36000",
		"out.samples.all.by_fix with an RTK fix",
	]
	.into_iter()
	.map(|k| (k, false))
	.collect();
	for f in std::fs::read_dir(dir).unwrap().filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.to_string_lossy().ends_with(".ndjson.gz")) {
		let mut text = String::new();
		flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
		for line in text.lines().filter(|l| !l.is_empty()) {
			let row: Value = serde_json::from_str(line).unwrap();
			let (ev, out) = (&row["in"]["ev"], &row["out"]);
			let f64_of = |v: &Value| match v {
				Value::Object(m) => m.get("$f").and_then(Value::as_f64).unwrap_or(0.0),
				x => x.as_f64().unwrap_or(0.0),
			};
			let mut hit = |k: &str, yes: bool| {
				if yes {
					*seen.iter_mut().find(|(n, _)| n.starts_with(k)).unwrap().1 = true;
				}
			};
			hit("ev.pvt_off", ev["pvt_off"].as_str().is_some_and(|s| !s.is_empty()));
			hit("ev.mock_held", ev["mock_held"] == true);
			hit("ev.mock_datum", !ev["mock_datum"].is_null());
			hit("ev.sats[].sigs", ev["sats"].as_array().is_some_and(|l| l.iter().any(|s| s["sigs"].as_array().is_some_and(|g| !g.is_empty()))));
			hit("ev.speed_m_s", !ev["speed_m_s"].is_null());
			hit("ev.pvt_source", !ev["pvt_source"].is_null() || !ev["fix_status"].is_null());
			hit("out.held_kmh", out["held_kmh"].as_i64().unwrap_or(0) > 0);
			hit("out.trip.ascent_m", f64_of(&out["trip"]["ascent_m"]) > 0.0);
			hit("out.trip.max_speed", f64_of(&out["trip"]["max_speed"]) > 0.0);
			hit("out.track.n", out["track"]["n"] == 3600);
			hit("out.samples.n", out["samples"]["n"] == 36000);
			hit("out.samples.all.by_fix", out["samples"]["all"]["by_fix"][4].as_i64().unwrap_or(0) > 0);
		}
	}
	// the ring past its cap is Dart's last snapshot of 36100 fixes (a file of every snapshot would be
	// hundreds of MB), compared by p3_8_the_samples_ring_past_its_cap
	let wrap: Value = serde_json::from_str(include_str!("../vectors/view/p3_8_samples_wrap.json")).unwrap();
	if wrap["samples"]["n"] == 36000 {
		seen.insert("out.samples.n at its cap 36000", true);
	}
	let missing: Vec<&str> = seen.iter().filter(|(_, v)| !**v).map(|(k, _)| *k).collect();
	assert!(missing.is_empty(), "no recorded vector carries:\n{}", missing.join("\n"));
}

/// Scratch for more fuzz rounds: vector files written by bluetooth_gnss
/// test/review_p3_fuzz_test.dart (--dart-define=P3_FUZZ_OUT=dir), replayed from $P3_FUZZ_DIR.
#[test]
fn p3_fuzz_dir() {
	let Ok(dir) = std::env::var("P3_FUZZ_DIR") else { return };
	let mut files: Vec<_> = std::fs::read_dir(dir).unwrap().filter_map(|e| e.ok()).map(|e| e.path()).collect();
	files.sort();
	let mut fails = Vec::new();
	for f in &files {
		match std::panic::catch_unwind(|| replay_file(f)) {
			Ok(Ok(_)) => {}
			Ok(Err(e)) => fails.push(format!("{}: {e}", f.display())),
			Err(_) => fails.push(format!("{}: panic", f.display())),
		}
	}
	assert!(fails.is_empty(), "{}", fails.join("\n\n"));
}
