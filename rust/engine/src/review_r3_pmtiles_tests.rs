// Review round 3 (Fable) of pmtiles.rs (batray_merge phase 7): the step-by-step extract against a hostile
// or damaged source. Each test fails on de2c5ba for the reason its comment gives.
use crate::pmtiles::*;

fn header(root_len: u64, leaf_len: u64, data_len: u64) -> Header {
	Header {
		root_offset: HEADER_LEN as u64,
		root_length: root_len,
		metadata_offset: HEADER_LEN as u64 + root_len,
		metadata_length: 0,
		leaf_offset: HEADER_LEN as u64 + root_len,
		leaf_length: leaf_len,
		data_offset: HEADER_LEN as u64 + root_len + leaf_len,
		data_length: data_len,
		addressed_tiles: 0,
		tile_entries: 0,
		tile_contents: 0,
		clustered: true,
		internal_compression: COMP_GZIP,
		tile_compression: COMP_NONE,
		tile_type: 2,
		min_zoom: 0,
		max_zoom: 14,
		min_lon_e7: -1_800_000_000,
		min_lat_e7: -850_000_000,
		max_lon_e7: 1_800_000_000,
		max_lat_e7: 850_000_000,
		center_zoom: 0,
		center_lon_e7: 0,
		center_lat_e7: 0,
	}
}

fn gz(b: &[u8]) -> Vec<u8> {
	use std::io::Write;
	let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
	e.write_all(b).unwrap();
	e.finish().unwrap()
}

/// The first read of a file whose root directory is `root` (gzip, as the writers make it).
fn first_read(root: &[Entry], leaf_len: u64, data_len: u64) -> Vec<u8> {
	let r = gz(&dir_bytes(root));
	let mut b = header_bytes(&header(r.len() as u64, leaf_len, data_len));
	b.extend_from_slice(&r);
	assert!(b.len() <= FIRST_READ, "the test's root does not fit the first read: {}", b.len());
	b
}

/// R3-P1: the new file's tile data can be far larger than everything that was fetched. layout() keeps one
/// copy per distinct (offset, length); a directory whose entries overlap (each tile: the same megabyte, one
/// byte further on) passes tile_at (every blob lies inside the data section) and fetch_ranges merges them into
/// one range of about a megabyte, but the layout asks the shell to write that megabyte once per tile. The
/// shell's space check is made on the fetched ranges (offline_map_logic.room_for: 2 x ranges + 200 MB) and
/// its write loop looks at Cancel once per 4096 blobs: a 10 MB download whose directory names 500000
/// overlapping 10 MB tiles writes until the phone's storage is full. No honest file has overlapping tiles
/// (a blob is inside the ranges that were fetched for it, each blob once), so: the data a layout writes is
/// never more than the ranges fetched.
#[test]
fn r3_p1_the_new_files_data_is_never_larger_than_the_ranges_fetched() {
	let r = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 6, max_zoom: 6 };
	let ids = region_ids(&r).unwrap();
	assert!(ids.len() >= 20, "premise: a region of some tiles: {}", ids.len());
	let blob: u32 = 1_000_000;
	let data_len = blob as u64 + ids.len() as u64;
	let root: Vec<Entry> = ids.iter().enumerate().map(|(k, &id)| Entry { tile_id: id, offset: k as u64, length: blob, run_length: 1 }).collect();
	let x = extract_open(&first_read(&root, 0, data_len), r).unwrap();
	assert!(extract_leaves_needed(&x).is_empty());
	let fetched: u64 = extract_ranges(&x).iter().map(|(_, l)| l).sum();
	assert!(fetched <= data_len, "premise: the ranges are within the file's data: {fetched}");
	match extract_layout(&x, &[]) {
		Err(_) => {} // refused: nothing is written
		Ok(lay) => {
			let written: u64 = lay.data.iter().map(|(_, l)| *l as u64).sum();
			assert!(written <= fetched, "{} tiles: {fetched} bytes fetched, {written} bytes of tile data to write ({} times as much)", ids.len(), written / fetched.max(1));
		}
	}
}

fn rss_bytes() -> Option<u64> {
	let s = std::fs::read_to_string("/proc/self/statm").ok()?;
	Some(s.split_whitespace().nth(1)?.parse::<u64>().ok()? * 4096)
}

/// R3-P2: DIR_MAX bounds one directory (16 MB inflated, which dir_parse turns into up to 4 million entries of
/// 24 bytes: 96 MB), nothing bounds what one extract keeps: extract_add_leaf keeps every entry of every leaf
/// it is given (up to 100000 leaves), wanted or not. A source whose root sends each wanted tile to its own
/// leaf, each leaf a gzip of a few KB that inflates to a directory of a million entries, makes the app hold
/// gigabytes for a region of a few tiles (the allocation failure is an abort, not a panic pm_guard catches).
/// Here: 16 tiles, 16 leaves of a million entries each. Either a leaf is refused, or the extract keeps what
/// its 16 tiles need (measured as the process's resident memory: 16 such leaves are 384 MB today).
#[test]
fn r3_p2_an_extract_of_a_few_tiles_does_not_keep_millions_of_directory_entries() {
	let Some(rss0) = rss_bytes() else { return }; // no /proc: not measured here
	let r = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 5, max_zoom: 5 };
	let ids = region_ids(&r).unwrap();
	assert!((8..=16).contains(&ids.len()), "premise: a region of a few tiles: {}", ids.len());
	// one leaf directory of a million tile entries (ids 1.., one byte each), stored without compression
	const N: usize = 1_000_000;
	let mut leaf = Vec::with_capacity(4 * N + 4);
	leaf.extend_from_slice(&[0xc0, 0x84, 0x3d]); // varint 1000000
	leaf.resize(3 + 3 * N, 1); // id deltas, run lengths, lengths: all 1
	leaf.push(1); // the first offset: 0
	leaf.resize(3 + 4 * N, 0); // the rest: each after the one before
	let stored = gz(&leaf);
	assert!(stored.len() < 64 * 1024, "premise: a small download per leaf: {}", stored.len());
	assert_eq!(dir_parse(&stored, COMP_GZIP).unwrap().len(), N);
	let l = stored.len() as u32;
	let root: Vec<Entry> = ids.iter().enumerate().map(|(k, &id)| Entry { tile_id: id, offset: k as u64 * l as u64, length: l, run_length: 0 }).collect();
	let mut x = extract_open(&first_read(&root, ids.len() as u64 * l as u64, 1 << 30), r).unwrap();
	let need = extract_leaves_needed(&x);
	assert_eq!(need.len(), ids.len(), "premise: one leaf per tile");
	let mut refused = false;
	for (o, _) in need {
		if extract_add_leaf(&mut x, o, &stored).is_err() {
			refused = true;
			break;
		}
	}
	let grown = rss_bytes().unwrap_or(rss0).saturating_sub(rss0);
	drop(x);
	assert!(refused || grown < 100 << 20, "an extract of {n} tiles holds about {} MB of directories ({n} leaves of {N} entries, none refused)", grown >> 20, n = ids.len());
}

/// R3-P3: extract_leaves_needed() (and leaves_needed()) look every wanted leaf up with Vec::contains in the
/// list being built: tiles x leaves comparisons. With an honest file the same leaf repeats and `need` stays
/// short; a root that sends every wanted tile to its own leaf (a gzip root of a few KB inflates to that many
/// entries) makes it quadratic: at TILES_MAX about 10^11 comparisons, half a minute of one core on a desktop
/// (more on a tablet) inside pm_open, where Cancel cannot reach: the download's thread is in native code and
/// holds the PM mutex, and "already_running" is answered until it returns. Measured as growth: 16 times
/// the tiles (zoom 0-6 against 0-8) take about 256 times as long today; 64 times is the test's limit.
fn leaves_time(max_zoom: u8) -> (usize, f64) {
	let r = Region { min_lon: -179.9, min_lat: -85.0, max_lon: 179.9, max_lat: 85.0, min_zoom: 0, max_zoom };
	let ids = region_ids(&r).unwrap();
	let root: Vec<Entry> = ids.iter().enumerate().map(|(k, &id)| Entry { tile_id: id, offset: k as u64 * 10, length: 10, run_length: 0 }).collect();
	let x = extract_open(&first_read(&root, ids.len() as u64 * 10, 1 << 30), r).unwrap();
	let mut best = f64::MAX;
	for _ in 0..(if max_zoom < 8 { 7 } else { 2 }) {
		let t = std::time::Instant::now();
		let need = extract_leaves_needed(&x);
		best = best.min(t.elapsed().as_secs_f64());
		assert_eq!(need.len(), ids.len(), "premise: one leaf per tile");
	}
	(ids.len(), best)
}

#[test]
fn r3_p3_the_leaves_of_a_region_are_found_in_time_that_does_not_grow_with_the_square() {
	let (n6, t6) = leaves_time(6);
	let (n8, t8) = leaves_time(8);
	assert!(n8 > 80_000 && (n8 as u64) < TILES_MAX && n8 / n6 == 16, "premise: 16 times the tiles, a region the engine takes: {n6} {n8}");
	assert!(t8 < 64.0 * t6.max(0.0005), "{n6} wanted leaves listed in {:.4} s, {n8} in {:.3} s: {:.0} times as long for 16 times the tiles (at TILES_MAX {} tiles: about {:.0} s)",
		t6, t8, t8 / t6, TILES_MAX, t8 * (TILES_MAX as f64 / n8 as f64).powi(2));
}
