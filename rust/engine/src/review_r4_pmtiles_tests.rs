// Review round 4 (Fable) of pmtiles.rs (batray_merge phase 7) at 43bac0c.
//
// R4-P1 fails on 43bac0c for the reason its comment gives. The two `r4_checked_*` tests are what the round
// checked and found right (they pass): kept as regression tests of the round-3 pruning.
use crate::pmtiles::*;
use std::collections::BTreeMap;

fn header(comp: u8, root_len: u64, leaf_len: u64, data_len: u64) -> Header {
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
		internal_compression: comp,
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

fn first_read(comp: u8, root: &[Entry], leaf_len: u64, data_len: u64) -> Vec<u8> {
	let r = dir_bytes(root);
	assert_eq!(comp, COMP_NONE);
	let mut b = header_bytes(&header(comp, r.len() as u64, leaf_len, data_len));
	b.extend_from_slice(&r);
	assert!(b.len() <= FIRST_READ, "the test's root does not fit the first read: {}", b.len());
	b
}

/// A stored directory of `n` entries without compression: 4 bytes an entry (ids 1.., run 1, length 1, offsets
/// each after the one before).
fn plain_dir(n: usize) -> Vec<u8> {
	let mut d = Vec::with_capacity(4 * n + 8);
	let mut v = n as u64;
	while v >= 0x80 {
		d.push((v as u8) | 0x80);
		v >>= 7;
	}
	d.push(v as u8);
	let at = d.len();
	d.resize(at + 3 * n, 1);
	d.push(1); // the first offset: 0
	d.resize(at + 4 * n, 0);
	d
}

/// R4-P1: DIR_MAX ("a directory may not inflate past this", 16 MB; CLAUDE.md: "`DIR_MAX` 16 MB") is applied
/// only inside the gzip arm of decompress(). A file whose header says internal_compression 1 (none: the
/// header is the server's) has its directories taken at any size: `COMP_NONE | 0 => Ok(b.to_vec())`. The shell
/// fetches a leaf of up to 64 MB (offline_map.run: `len > 64L << 20` is its only bound) and dir_parse turns
/// it into up to len / 4 entries of 24 bytes: 16.7 million entries, 400 MB in one allocation, beside the
/// 64 MB copy made by to_vec and the JNI copy of the bytes. On a phone that allocation fails, and a failed
/// allocation is an abort, not a panic pm_guard catches: the app dies in pm_leaf. (reached() prunes only
/// after the whole directory was parsed.) Here: a 17 MB directory of 4.3 million entries, stored as it is. (Until this is fixed these two tests hold about
/// 100 MB each for a moment: run beside r3_p2, which measures the process's resident memory, they can fail it.)
#[test]
fn r4_p1_a_directory_stored_without_compression_is_bounded_by_dir_max_too() {
	let n = 4_300_000;
	let stored = plain_dir(n);
	assert!(stored.len() > DIR_MAX, "premise: larger than DIR_MAX as stored: {}", stored.len());
	// premise: the same directory, gzip-compressed, is refused for its size
	{
		use std::io::Write;
		let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
		e.write_all(&stored).unwrap();
		let z = e.finish().unwrap();
		assert!(dir_parse(&z, COMP_GZIP).is_err(), "premise: over DIR_MAX is refused when it comes as gzip");
	}
	let got = dir_parse(&stored, COMP_NONE);
	assert!(
		got.is_err(),
		"a directory of {} bytes (DIR_MAX is {}) stored without compression was taken: {} entries, {} MB of entries",
		stored.len(),
		DIR_MAX,
		got.as_ref().map_or(0, |e| e.len()),
		got.as_ref().map_or(0, |e| e.len() * std::mem::size_of::<Entry>()) >> 20
	);
}

/// The same through the extract the shell drives: a leaf the root names, larger than DIR_MAX, is refused.
#[test]
fn r4_p1_an_extract_refuses_an_uncompressed_leaf_over_dir_max() {
	let r = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 5, max_zoom: 5 };
	let stored = plain_dir(4_300_000);
	let root = [Entry { tile_id: 0, offset: 0, length: stored.len() as u32, run_length: 0 }];
	let mut x = extract_open(&first_read(COMP_NONE, &root, stored.len() as u64, 1 << 30), r).unwrap();
	let need = extract_leaves_needed(&x);
	assert_eq!(need.len(), 1, "premise: the region needs the one leaf");
	assert_eq!(need[0].1, stored.len() as u64);
	assert!(extract_add_leaf(&mut x, need[0].0, &stored).is_err(), "a {} MB leaf directory (DIR_MAX {} MB) was taken", stored.len() >> 20, DIR_MAX >> 20);
}

// ---- checked and found right ----

struct Rng(u64);
impl Rng {
	fn next(&mut self) -> u64 {
		self.0 ^= self.0 << 13;
		self.0 ^= self.0 >> 7;
		self.0 ^= self.0 << 17;
		self.0
	}
	fn below(&mut self, n: u64) -> u64 {
		self.next() % n
	}
}

/// A well-formed directory tree over tile ids 0..span: tile entries with runs and holes, cut into leaves, the
/// leaves' entries cut again (nested) with probability; returns (root, every directory by its leaf offset).
fn tree(rng: &mut Rng, span: u64, comp: u8) -> (Vec<Entry>, BTreeMap<u64, Vec<u8>>, u64) {
	let mut tiles = Vec::new();
	let mut id = rng.below(4);
	let mut off = 0u64;
	while id < span {
		let run = 1 + if rng.below(4) == 0 { rng.below(40) } else { 0 };
		let len = 1 + rng.below(50) as u32;
		// one blob in six is shared with the entry before (as a writer's deduplication)
		let o = if rng.below(6) == 0 && !tiles.is_empty() {
			let p: &Entry = tiles.last().unwrap();
			(p.offset, p.length)
		} else {
			off += len as u64;
			(off - len as u64, len)
		};
		tiles.push(Entry { tile_id: id, offset: o.0, length: o.1, run_length: run as u32 });
		id += run + if rng.below(3) == 0 { rng.below(30) } else { 0 };
	}
	let data_len = off;
	let mut stored: BTreeMap<u64, Vec<u8>> = BTreeMap::new();
	let mut leaf_off = 0u64;
	let mut level = tiles;
	let depth = 1 + rng.below(3);
	for _ in 0..depth {
		let mut up = Vec::new();
		let mut i = 0;
		while i < level.len() {
			let n = (1 + rng.below(60) as usize).min(level.len() - i);
			let chunk = &level[i..i + n];
			// one directory in five stays in its parent as it is (a directory that mixes tiles and leaves)
			if rng.below(5) == 0 && chunk.len() < 4 {
				up.extend_from_slice(chunk);
			} else {
				let b = dir_bytes(chunk);
				assert_eq!(comp, COMP_NONE);
				up.push(Entry { tile_id: chunk[0].tile_id, offset: leaf_off, length: b.len() as u32, run_length: 0 });
				leaf_off += b.len() as u64;
				stored.insert(leaf_off - b.len() as u64, b);
			}
			i += n;
		}
		level = up;
		if dir_bytes(&level).len() + HEADER_LEN <= 4000 {
			break;
		}
	}
	(level, stored, data_len)
}

/// Checked: reached() (R3-P2) keeps exactly what find() needs. For well-formed trees (runs, holes, shared
/// blobs, leaves nested up to 3 deep, directories that mix tile and leaf entries) the extract driven as the
/// shell drives it resolves every wanted id to the tile the unpruned directories give, hole for hole.
#[test]
fn r4_checked_pruned_leaves_resolve_every_wanted_id_as_the_whole_directories_do() {
	let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
	let mut leaves_seen = 0usize;
	let mut wants_seen = 0usize;
	let mut holes_seen = 0usize;
	for round in 0..1500 {
		let z0 = rng.below(5) as u8;
		let z1 = z0 + rng.below(3) as u8;
		let lon0 = -180.0 + rng.below(300) as f64;
		let lat0 = -80.0 + rng.below(120) as f64;
		let r = Region { min_lon: lon0, min_lat: lat0, max_lon: lon0 + 1.0 + rng.below(60) as f64, max_lat: lat0 + 1.0 + rng.below(40) as f64, min_zoom: z0, max_zoom: z1 };
		let span = ((1u64 << (2 * (z1 as u32 + 1))) - 1) / 3 + 5;
		let (root, stored, data_len) = tree(&mut rng, span, COMP_NONE);
		let leaf_len = stored.iter().map(|(o, b)| o + b.len() as u64).max().unwrap_or(0);
		let first = first_read(COMP_NONE, &root, leaf_len, data_len);
		let mut x = extract_open(&first, r).unwrap();
		let h = x.header.clone();
		let mut passes = 0;
		loop {
			let need = extract_leaves_needed(&x);
			if need.is_empty() {
				break;
			}
			passes += 1;
			assert!(passes <= LEAF_DEPTH_MAX, "round {round}: leaves still needed after {passes} passes");
			for (o, l) in need {
				let b = &stored[&(o - h.leaf_offset)];
				assert_eq!(b.len() as u64, l);
				extract_add_leaf(&mut x, o, b).unwrap();
				leaves_seen += 1;
			}
		}
		// the truth: every directory whole
		let full: BTreeMap<u64, Vec<Entry>> = stored.iter().map(|(o, b)| (o + h.leaf_offset, dir_parse(b, COMP_NONE).unwrap())).collect();
		let ids = region_ids(&r).unwrap();
		let want_full = resolve(&h, &root, &full, &ids);
		let want = extract_wants(&x);
		assert_eq!(want, want_full, "round {round}: the pruned extract resolves other tiles than the whole directories");
		wants_seen += want.len();
		holes_seen += ids.len() - want.len();
		// and no leaf is asked for again once every wanted id is resolved
		assert!(extract_leaves_needed(&x).is_empty());
		if !want.is_empty() {
			let lay = extract_layout(&x, b"").unwrap();
			assert_eq!(lay.tiles as usize, want.len());
		}
	}
	assert!(leaves_seen > 1000 && wants_seen > 4000 && holes_seen > 2000, "premise: the rounds met leaves, tiles and holes: {leaves_seen} {wants_seen} {holes_seen}");
}

/// Checked: the leaves lists carry each leaf once, also when two root entries name the same directory.
#[test]
fn r4_checked_a_leaf_named_twice_is_asked_for_once() {
	let r = Region { min_lon: -179.0, min_lat: -80.0, max_lon: 179.0, max_lat: 80.0, min_zoom: 3, max_zoom: 3 };
	let leaf = dir_bytes(&[Entry { tile_id: 21, offset: 0, length: 5, run_length: 64 }]);
	let l = leaf.len() as u32;
	let root = [Entry { tile_id: 0, offset: 0, length: l, run_length: 0 }, Entry { tile_id: 40, offset: 0, length: l, run_length: 0 }];
	let mut x = extract_open(&first_read(COMP_NONE, &root, l as u64, 100), r).unwrap();
	let need = extract_leaves_needed(&x);
	assert_eq!(need.len(), 1);
	assert_eq!(leaves_needed(&x.header, &root, &region_ids(&r).unwrap()).len(), 1);
	extract_add_leaf(&mut x, need[0].0, &leaf).unwrap();
	assert!(extract_leaves_needed(&x).is_empty());
}
