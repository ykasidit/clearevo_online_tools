// The view-state vectors (vectors/view/*.ndjson.gz, recorded from Bluetooth GNSS's Dart code by its
// test/view_vectors_test.dart): every input replayed through the view module must give the snapshot
// the Dart code gave, value and type (int / double) alike.
use crate::view::*;
use crate::view_replay::{dart_fixed1, replay_file};
use serde_json::{Map, Value};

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
