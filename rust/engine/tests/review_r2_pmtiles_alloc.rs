// Review round 2 (Fable), R2-P1: pmtiles::dir_parse and memory. The entry count is checked only
// against the inflated size in BYTES (n <= len), and the entries are allocated before any is read:
// 24 bytes each. An entry needs at least 4 bytes (four varints), so a directory that inflates to
// L bytes holds at most L/4 entries; a hostile count costs 24 x L, six times what any real
// directory of that size can need. With DIR_MAX (64 MB inflated; a gzip of zeros of that size is
// 64 KB on the wire) that is 1.5 GB asked for on a phone before the parse fails: the app is killed,
// not an error returned. Here: 4 MB of zeros claiming 4 million entries (the parse fails, as it
// must) may not cost more than a real 4 MB directory could (1M entries, 24 MB) plus the bytes.
use clearevo_engine::pmtiles::{dir_parse, COMP_GZIP};
use std::alloc::{GlobalAlloc, Layout, System};
use std::io::Write;
use std::sync::atomic::{AtomicUsize, Ordering};

struct Counting;
static NOW: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

// the test's allocator: System, with the bytes in use counted
unsafe impl GlobalAlloc for Counting {
	unsafe fn alloc(&self, l: Layout) -> *mut u8 {
		let n = NOW.fetch_add(l.size(), Ordering::Relaxed) + l.size();
		PEAK.fetch_max(n, Ordering::Relaxed);
		unsafe { System.alloc(l) }
	}
	unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
		NOW.fetch_sub(l.size(), Ordering::Relaxed);
		unsafe { System.dealloc(p, l) }
	}
}

#[global_allocator]
static A: Counting = Counting;

#[test]
fn r2_p1_a_hostile_entry_count_does_not_cost_more_than_a_real_directory() {
	const LEN: usize = 4 * 1024 * 1024;
	let mut raw = vec![0u8; LEN];
	// the count: LEN - 16 as a varint (below the byte length, so the present check lets it by)
	let mut n = (LEN - 16) as u64;
	let mut i = 0;
	while n >= 0x80 {
		raw[i] = (n as u8) | 0x80;
		n >>= 7;
		i += 1;
	}
	raw[i] = n as u8;
	let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
	e.write_all(&raw).unwrap();
	let gz = e.finish().unwrap();
	drop(raw);
	assert!(gz.len() < 16 * 1024, "premise: it fits a root directory: {} bytes", gz.len());
	let before = NOW.load(Ordering::Relaxed);
	PEAK.store(before, Ordering::Relaxed);
	let r = dir_parse(&gz, COMP_GZIP);
	let cost = PEAK.load(Ordering::Relaxed) - before;
	assert!(r.is_err(), "premise: 4 million entries are not in 4 MB");
	// inflating (a Vec that doubles: up to 2 x LEN) + the entries a real directory of LEN bytes can hold
	let bound = 2 * LEN + LEN / 4 * 24;
	assert!(cost <= bound, "a {} byte directory cost {} MB to refuse (bound {} MB)", gz.len(), cost >> 20, bound >> 20);
}

/// Scratch (passes; prints with --nocapture): what the largest region the module allows
/// (TILES_MAX tiles, each its own blob) costs in layout(), beyond the wants themselves.
#[test]
fn r2_scratch_layout_at_the_tile_cap() {
	use clearevo_engine::pmtiles::*;
	let fix = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/region.pmtiles")).unwrap();
	let h = header_parse(&fix).unwrap();
	let want: Vec<Want> = (0..TILES_MAX).map(|i| Want { tile_id: 1_000_000 + 2 * i, src_offset: h.data_offset + i * 1000, length: 900 }).collect();
	let r = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 0, max_zoom: 8 };
	let before = NOW.load(Ordering::Relaxed);
	PEAK.store(before, Ordering::Relaxed);
	let lay = layout(&h, b"{}", &want, &r).unwrap();
	let cost = PEAK.load(Ordering::Relaxed) - before;
	println!("layout of {} tiles: peak {} MB beyond {} MB of wants; head {} KB", lay.tiles, cost >> 20, (want.len() * std::mem::size_of::<Want>()) >> 20, lay.head.len() >> 10);
}
