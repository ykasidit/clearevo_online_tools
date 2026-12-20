// Review round 2 (Fable) of pmtiles.rs (batray_merge phase 7). Each test fails on a843d3b for the
// reason its comment gives. The test plays the shell as pmtiles_tests.rs does.
use crate::pmtiles::*;
use std::collections::BTreeMap;

const FIX: &[u8] = include_bytes!("../fixtures/region.pmtiles");

fn range(b: &[u8], o: u64, l: u64) -> &[u8] {
	&b[o as usize..(o + l) as usize]
}

fn extract_from(src: &[u8], r: &Region) -> Result<(Vec<u8>, Layout), String> {
	let h = header_parse(&src[..FIRST_READ.min(src.len())])?;
	let root = dir_parse(range(src, h.root_offset, h.root_length), h.internal_compression)?;
	let ids = region_ids(r)?;
	let mut leaves = BTreeMap::new();
	for (o, l) in leaves_needed(&h, &root, &ids) {
		leaves.insert(o, dir_parse(range(src, o, l), h.internal_compression)?);
	}
	let want = resolve(&h, &root, &leaves, &ids);
	let lay = layout(&h, range(src, h.metadata_offset, h.metadata_length), &want, r)?;
	let mut out = lay.head.clone();
	for &(o, l) in &lay.data {
		out.extend_from_slice(range(src, o, l as u64));
	}
	Ok((out, lay))
}

/// Scratch: files for the reference reader (R2_PMTILES_OUT=/abs/dir cargo test r2_dump).
#[test]
fn r2_dump() {
	let Ok(dir) = std::env::var("R2_PMTILES_OUT") else { return };
	for (name, r) in [
		("europe", Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 2, max_zoom: 8 }),
		("world", Region { min_lon: -179.0, min_lat: -84.0, max_lon: 179.0, max_lat: 84.0, min_zoom: 0, max_zoom: 8 }),
		("same", Region { min_lon: -179.9, min_lat: 60.0, max_lon: -100.0, max_lat: 85.0, min_zoom: 8, max_zoom: 8 }),
		("deep", Region { min_lon: 10.0, min_lat: 10.0, max_lon: 11.0, max_lat: 11.0, min_zoom: 9, max_zoom: 12 }),
		("one", Region { min_lon: 10.0, min_lat: 10.0, max_lon: 10.001, max_lat: 10.001, min_zoom: 0, max_zoom: 0 }),
	] {
		let (out, _) = extract_from(FIX, &r).unwrap();
		std::fs::write(format!("{dir}/{name}.pmtiles"), out).unwrap();
	}
}

fn fix_header() -> Header {
	header_parse(FIX).unwrap()
}

/// R2-P2: a directory entry whose offset is past the tile data (a damaged or hostile file; a
/// varint holds any u64). resolve() adds it to the data offset unchecked: in a debug build that
/// is a panic ("attempt to add with overflow"), in a release build the sum wraps and the "tile"
/// is some bytes near the start of the file. A tile that is not inside the file's data section
/// (header: data_offset, data_length) must be left out like a hole, and nothing may panic.
#[test]
fn r2_p2_a_tile_past_the_data_section_is_a_hole_not_a_panic() {
	let h = fix_header();
	let id = zxy_to_tileid(3, 1, 1).unwrap();
	for (what, off, len) in [
		("an offset that overflows", u64::MAX - 10, 100u32),
		("an offset past the data", h.data_length + 1_000_000, 100),
		("a length that runs past the data", h.data_length - 10, 100),
	] {
		let root = vec![Entry { tile_id: id, offset: off, length: len, run_length: 1 }];
		let got = std::panic::catch_unwind(|| resolve(&fix_header(), &root, &BTreeMap::new(), &[id]));
		let Ok(want) = got else { panic!("{what}: resolve panicked") };
		for w in &want {
			let inside = w.src_offset >= h.data_offset && w.src_offset.checked_add(w.length as u64).is_some_and(|e| e <= h.data_offset + h.data_length);
			assert!(inside, "{what}: a tile outside the file's data section is asked for: {w:?} (data {}+{})", h.data_offset, h.data_length);
		}
	}
}

/// R2-P2, the leaf side: a root entry that points a leaf past the leaf section.
#[test]
fn r2_p2_a_leaf_past_the_leaf_section_is_not_asked_for() {
	let h = fix_header();
	let id = zxy_to_tileid(3, 1, 1).unwrap();
	for (what, off, len) in [("an offset that overflows", u64::MAX - 10, 100u32), ("an offset past the leaves", h.leaf_length + 5, 100), ("a length past the leaves", h.leaf_length - 1, 100)] {
		let root = vec![Entry { tile_id: 0, offset: off, length: len, run_length: 0 }];
		let got = std::panic::catch_unwind(|| leaves_needed(&fix_header(), &root, &[id]));
		let Ok(l) = got else { panic!("{what}: leaves_needed panicked") };
		for (o, n) in l {
			assert!(o >= h.leaf_offset && o.checked_add(n).is_some_and(|e| e <= h.leaf_offset + h.leaf_length), "{what}: a leaf outside the leaf section is asked for: {o}+{n}");
		}
	}
}

/// R2-P2: the ranges of wants at the end of the address space (fetch_ranges is public and sums).
#[test]
fn r2_p2_fetch_ranges_does_not_overflow() {
	let w = [Want { tile_id: 1, src_offset: u64::MAX - 5, length: 10 }, Want { tile_id: 2, src_offset: u64::MAX - 3, length: 10 }];
	let Ok(r) = std::panic::catch_unwind(|| fetch_ranges(&w)) else { panic!("fetch_ranges panicked on offsets near u64::MAX") };
	// a release build wraps instead: a range whose end is before its start
	assert!(r.iter().all(|&(o, l)| o.checked_add(l).is_some()), "a range past the end of the address space: {r:?}");
}

/// R2-P3: a region that does not meet the file (other zoom levels, an area the file does not
/// cover, only holes) is laid out as a file all the same: a root directory of 0 entries (the
/// spec, 4.2: "The number of entries contained in the directory (MUST be greater than 0)") under
/// a header whose minimum is above its maximum (3.2: Max Zoom "must be greater than or equal to
/// the min zoom"; the bounds). "Download for offline" would keep an empty file as a map.
#[test]
fn r2_p3_a_region_without_a_tile_is_refused_not_written_as_an_empty_file() {
	// the fixture holds z0-8
	let r = Region { min_lon: 10.0, min_lat: 10.0, max_lon: 11.0, max_lat: 11.0, min_zoom: 9, max_zoom: 12 };
	if let Ok((out, lay)) = extract_from(FIX, &r) {
		let h = header_parse(&out).unwrap();
		let root = dir_parse(range(&out, h.root_offset, h.root_length), h.internal_compression).unwrap();
		panic!("a file was laid out for a region with {} tiles: root directory of {} entries, min_zoom {} max_zoom {}", lay.tiles, root.len(), h.min_zoom, h.max_zoom);
	}
}

/// R2-P3, the bounds: a region partly or wholly outside the source's own bounds.
#[test]
fn r2_p3_the_bounds_written_are_a_box() {
	// a source that covers 0..10 E, the region 20..30 E; one tile found all the same (z0)
	let mut src = fix_header();
	src.min_lon_e7 = 0;
	src.max_lon_e7 = 100_000_000;
	let r = Region { min_lon: 20.0, min_lat: 10.0, max_lon: 30.0, max_lat: 11.0, min_zoom: 0, max_zoom: 2 };
	let want = [Want { tile_id: 0, src_offset: src.data_offset, length: 4 }];
	if let Ok(lay) = layout(&src, b"{}", &want, &r) {
		let h = header_parse(&lay.head).unwrap();
		assert!(h.min_lon_e7 <= h.max_lon_e7, "bounds: west {} is east of east {}", h.min_lon_e7, h.max_lon_e7);
		assert!(h.min_lon_e7 <= h.center_lon_e7 && h.center_lon_e7 <= h.max_lon_e7);
	}
}

/// R2-P5: the spec, 4.1: a tile's "length MUST be greater than 0". A source entry of length 0
/// (damaged file) is copied into the new file as a tile of length 0; it holds nothing: a hole.
#[test]
fn r2_p5_a_tile_of_length_0_is_a_hole() {
	let h = fix_header();
	let id = zxy_to_tileid(3, 1, 1).unwrap();
	let root = vec![Entry { tile_id: id, offset: 10, length: 0, run_length: 1 }, Entry { tile_id: id + 1, offset: 10, length: 4, run_length: 1 }];
	let want = resolve(&h, &root, &BTreeMap::new(), &[id, id + 1]);
	let r = Region { min_lon: -179.0, min_lat: -84.0, max_lon: 179.0, max_lat: 84.0, min_zoom: 3, max_zoom: 3 };
	let lay = layout(&h, b"{}", &want, &r).unwrap();
	let hh = header_parse(&lay.head).unwrap();
	let dir = dir_parse(&lay.head[hh.root_offset as usize..(hh.root_offset + hh.root_length) as usize], hh.internal_compression).unwrap();
	assert!(dir.iter().all(|e| e.length > 0), "the new file's directory has an entry of length 0: {dir:?}");
}

/// Scratch (passes): tile ids against the reference writer's for 20000 random tiles of z 0-31
/// (R2_HILBERT=/abs/file of "z x y id" lines from pmtiles.tile.zxy_to_tileid), and an extract of
/// an extract is the extract.
#[test]
fn r2_scratch_ids_and_an_extract_of_an_extract() {
	if let Ok(p) = std::env::var("R2_HILBERT") {
		let mut n = 0;
		for l in std::fs::read_to_string(p).unwrap().lines() {
			let f: Vec<i128> = l.split(' ').map(|x| x.parse().unwrap()).collect();
			let got = zxy_to_tileid(f[0] as u8, f[1] as u32, f[2] as u32).map(|v| v as i128).unwrap_or(-1);
			assert_eq!(got, f[3], "{l}");
			n += 1;
		}
		assert!(n >= 20000);
	}
	let world = Region { min_lon: -179.0, min_lat: -84.0, max_lon: 179.0, max_lat: 84.0, min_zoom: 0, max_zoom: 8 };
	let europe = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 2, max_zoom: 8 };
	let (w, _) = extract_from(FIX, &world).unwrap();
	let (a, _) = extract_from(FIX, &europe).unwrap();
	let (b, _) = extract_from(&w, &europe).unwrap();
	assert!(header_parse(&w).unwrap().leaf_length > 0, "premise: the first extract has leaf directories");
	assert_eq!(a, b, "an extract of our own extract (leaf directories we wrote) is the extract of the source");
}
