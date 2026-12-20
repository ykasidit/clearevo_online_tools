// PMTiles region extract (phase 7) against fixtures/region.pmtiles, written by the reference
// Python writer (fixtures/make_pmtiles_fixture.py: leaf directories, runs, holes, random order,
// gzip directories). The test plays the shell: it reads the byte ranges the plan asks for.
use crate::pmtiles::*;
use std::collections::BTreeMap;

const FIX: &[u8] = include_bytes!("../fixtures/region.pmtiles");

fn range(b: &[u8], o: u64, l: u64) -> &[u8] {
    &b[o as usize..(o + l) as usize]
}

/// A full lookup (the test's reader, independent of the plan's code paths where it can be).
fn get(b: &[u8], z: u8, x: u32, y: u32) -> Option<Vec<u8>> {
    let h = header_parse(b).unwrap();
    let id = zxy_to_tileid(z, x, y).unwrap();
    let mut dir = dir_parse(
        range(b, h.root_offset, h.root_length),
        h.internal_compression,
    )
    .unwrap();
    for _ in 0..4 {
        let e = find(&dir, id)?;
        if e.run_length == 0 {
            dir = dir_parse(
                range(b, h.leaf_offset + e.offset, e.length as u64),
                h.internal_compression,
            )
            .unwrap();
            continue;
        }
        return Some(range(b, h.data_offset + e.offset, e.length as u64).to_vec());
    }
    None
}

/// What the fixture script wrote for z/x/y: None for a hole.
fn expected(z: u8, x: u32, y: u32) -> Option<Vec<u8>> {
    if (z, x, y) == (5, 3, 3) {
        return None;
    }
    if z == 8 && x < 64 && y < 64 {
        return Some(b"same".to_vec());
    }
    if z == 8 && (x * 256 + y) % 7 == 3 {
        return None;
    }
    Some(format!("{z}/{x}/{y}|").into_bytes()) // + padding: compared by prefix
}

fn matches(got: &Option<Vec<u8>>, want: &Option<Vec<u8>>) -> bool {
    match (got, want) {
        (None, None) => true,
        (Some(g), Some(w)) if w == b"same" => g == w,
        (Some(g), Some(w)) => g.starts_with(w) && g[w.len()..].iter().all(|c| *c == b'.'),
        _ => false,
    }
}

#[test]
fn tile_ids_are_the_reference_writers() {
    // from pmtiles.tile.zxy_to_tileid (pip pmtiles)
    for (z, x, y, id) in [
        (0u8, 0u32, 0u32, 0u64),
        (1, 0, 0, 1),
        (1, 1, 0, 4),
        (1, 0, 1, 2),
        (1, 1, 1, 3),
        (2, 3, 1, 17),
        (5, 17, 9, 1213),
        (12, 3456, 1234, 18771707),
        (20, 1000000, 500000, 1194873097215),
        (26, 67108863, 67108863, 4503599627370495),
        (7, 33, 94, 12972),
        (19, 497081, 68711, 361862973737),
        (19, 13807, 492025, 182981580393),
        (8, 119, 98, 32390),
        (22, 3944856, 3995940, 17547887394095),
        (12, 1233, 1899, 8700699),
        (20, 317975, 817756, 782285760548),
        (23, 254120, 1074269, 24623449125510),
        (5, 2, 19, 606),
        (24, 1040581, 9040626, 164840861727346),
    ] {
        assert_eq!(zxy_to_tileid(z, x, y), Some(id), "{z}/{x}/{y}");
    }
    assert_eq!(zxy_to_tileid(3, 8, 0), None);
    assert_eq!(zxy_to_tileid(32, 0, 0), None);
}

#[test]
fn the_reference_file_reads_back_every_tile_and_hole() {
    let h = header_parse(FIX).unwrap();
    assert_eq!(h.internal_compression, COMP_GZIP);
    assert!(
        h.leaf_length > 0,
        "premise: the fixture has leaf directories"
    );
    for z in 0..=8u8 {
        for x in (0..(1u32 << z)).step_by(if z > 6 { 5 } else { 1 }) {
            for y in (0..(1u32 << z)).step_by(if z > 6 { 3 } else { 1 }) {
                assert!(
                    matches(&get(FIX, z, x, y), &expected(z, x, y)),
                    "{z}/{x}/{y}"
                );
            }
        }
    }
    assert_eq!(
        header_bytes(&h),
        FIX[..HEADER_LEN].to_vec(),
        "a header writes back byte for byte"
    );
}

fn extract(r: &Region) -> (Vec<u8>, Vec<u64>, usize) {
    let src = FIX;
    let h = header_parse(&src[..FIRST_READ]).unwrap();
    let root = dir_parse(
        range(src, h.root_offset, h.root_length),
        h.internal_compression,
    )
    .unwrap();
    let ids = region_ids(r).unwrap();
    let mut leaves = BTreeMap::new();
    for (o, l) in leaves_needed(&h, &root, &ids) {
        leaves.insert(
            o,
            dir_parse(range(src, o, l), h.internal_compression).unwrap(),
        );
    }
    let want = resolve(&h, &root, &leaves, &ids);
    let ranges = fetch_ranges(&want);
    // the shell fetches the ranges, then copies each blob out of them
    let fetched: Vec<(u64, Vec<u8>)> = ranges
        .iter()
        .map(|&(o, l)| (o, range(src, o, l).to_vec()))
        .collect();
    let blob = |o: u64, l: u32| -> Vec<u8> {
        let (start, bytes) = fetched
            .iter()
            .find(|(s, b)| *s <= o && o + l as u64 <= *s + b.len() as u64)
            .expect("a blob outside the fetched ranges");
        bytes[(o - start) as usize..(o - start) as usize + l as usize].to_vec()
    };
    let meta = range(src, h.metadata_offset, h.metadata_length);
    let lay = layout(&h, meta, &want, r).unwrap();
    let mut out = lay.head.clone();
    for &(o, l) in &lay.data {
        out.extend(blob(o, l));
    }
    (out, ids, ranges.len())
}

#[test]
fn a_region_extract_holds_exactly_its_tiles() {
    let r = Region {
        min_lon: -10.0,
        min_lat: 35.0,
        max_lon: 30.0,
        max_lat: 60.0,
        min_zoom: 2,
        max_zoom: 8,
    };
    let (out, ids, n_ranges) = extract(&r);
    let h = header_parse(&out).unwrap();
    assert_eq!((h.min_zoom, h.max_zoom), (2, 8));
    assert!(h.clustered);
    assert_eq!(
        h.data_offset + h.data_length,
        out.len() as u64,
        "the file ends with its data"
    );
    assert!(
        n_ranges < ids.len() / 4,
        "near blobs are fetched together: {n_ranges} ranges for {} tiles",
        ids.len()
    );
    let mut seen = 0;
    for z in 0..=8u8 {
        for x in 0..(1u32 << z) {
            for y in 0..(1u32 << z) {
                let id = zxy_to_tileid(z, x, y).unwrap();
                let inside = ids.binary_search(&id).is_ok();
                let got = get(&out, z, x, y);
                if inside {
                    assert!(
                        matches(&got, &expected(z, x, y)),
                        "{z}/{x}/{y} in the region"
                    );
                    seen += got.is_some() as u64;
                } else {
                    assert!(got.is_none(), "{z}/{x}/{y} is outside the region");
                }
            }
        }
    }
    assert_eq!(h.addressed_tiles, seen);
    // for a check with the reference reader: PMTILES_OUT=/abs/file.pmtiles cargo test region_extract
    if let Ok(p) = std::env::var("PMTILES_OUT") {
        std::fs::write(p, &out).unwrap();
    }
}

#[test]
fn a_region_with_many_tiles_writes_leaf_directories() {
    let r = Region {
        min_lon: -179.0,
        min_lat: -84.0,
        max_lon: 179.0,
        max_lat: 84.0,
        min_zoom: 0,
        max_zoom: 8,
    };
    let (out, _, _) = extract(&r);
    let h = header_parse(&out).unwrap();
    assert!(h.leaf_length > 0, "the whole world does not fit the root");
    for (z, x, y) in [
        (8u8, 10u32, 10u32),
        (8, 254, 200),
        (8, 3, 70),
        (5, 3, 3),
        (0, 0, 0),
        (7, 100, 20),
    ] {
        assert!(
            matches(&get(&out, z, x, y), &expected(z, x, y)),
            "{z}/{x}/{y}"
        );
    }
    // the shared z8 payload is one blob, run-length encoded
    assert!(h.tile_contents < h.addressed_tiles);
}

#[test]
fn bad_input_is_refused_not_a_crash() {
    assert!(header_parse(b"PMTiles").is_err());
    let mut b = FIX[..HEADER_LEN].to_vec();
    b[7] = 2;
    assert!(header_parse(&b).is_err());
    b[0] = b'X';
    assert!(header_parse(&b).is_err());
    let h = header_parse(FIX).unwrap();
    let root = range(FIX, h.root_offset, h.root_length);
    assert!(
        dir_parse(&root[..root.len() / 2], h.internal_compression).is_err(),
        "a cut gzip directory"
    );
    assert!(
        dir_parse(&[0x05, 0x01], COMP_NONE).is_err(),
        "five entries in two bytes"
    );
    assert!(
        dir_parse(
            &[0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01],
            COMP_NONE
        )
        .is_err(),
        "a varint past 64 bits"
    );
    assert!(
        dir_parse(&[1, 0, 1, 1, 0], COMP_NONE).is_err(),
        "offset 0 in the first entry"
    );
    assert!(dir_parse(b"x", 4).is_err(), "zstd is not read");
    for _ in 0..2000 {
        // garbage of every length never panics
        let n = (FIX[1000] as usize + 7) % 64;
        let _ = dir_parse(&FIX[2000..2000 + n], COMP_NONE);
    }
    let world = Region {
        min_lon: -180.0,
        min_lat: -85.0,
        max_lon: 180.0,
        max_lat: 85.0,
        min_zoom: 0,
        max_zoom: 14,
    };
    assert!(region_tiles(&world).unwrap_err().contains("more than"));
    for r in [
        Region {
            min_lon: 10.0,
            min_lat: 10.0,
            max_lon: 10.0,
            max_lat: 20.0,
            min_zoom: 0,
            max_zoom: 1,
        },
        Region {
            min_lon: f64::NAN,
            min_lat: 10.0,
            max_lon: 11.0,
            max_lat: 20.0,
            min_zoom: 0,
            max_zoom: 1,
        },
        Region {
            min_lon: 0.0,
            min_lat: 0.0,
            max_lon: 1.0,
            max_lat: 1.0,
            min_zoom: 5,
            max_zoom: 4,
        },
        Region {
            min_lon: 0.0,
            min_lat: 0.0,
            max_lon: 1.0,
            max_lat: 1.0,
            min_zoom: 0,
            max_zoom: 25,
        },
    ] {
        assert!(region_tiles(&r).is_err(), "{r:?}");
    }
}

#[test]
fn positions_map_to_their_tiles() {
    assert_eq!(tile_of(0.0, 0.0, 1), (1, 1));
    assert_eq!(tile_of(-180.0, 85.06, 3), (0, 0));
    assert_eq!(
        tile_of(180.0, -85.06, 3),
        (7, 7),
        "the edges clamp into the grid"
    );
    assert_eq!(tile_of(100.5018, 13.7563, 10), (797, 472)); // the slippy-map formula in Python: (797, 472)
}

#[test]
fn the_step_by_step_extract_gives_the_same_file() {
    let r = Region {
        min_lon: -10.0,
        min_lat: 35.0,
        max_lon: 30.0,
        max_lat: 60.0,
        min_zoom: 2,
        max_zoom: 8,
    };
    let (want, _, _) = extract(&r);
    let mut x = extract_open(&FIX[..FIRST_READ], r).unwrap();
    let mut rounds = 0;
    loop {
        let need = extract_leaves_needed(&x);
        if need.is_empty() {
            break;
        }
        for (o, l) in need {
            extract_add_leaf(&mut x, o, range(FIX, o, l)).unwrap();
        }
        rounds += 1;
        assert!(rounds < 5);
    }
    let h = x.header.clone();
    let lay = extract_layout(&x, range(FIX, h.metadata_offset, h.metadata_length)).unwrap();
    let mut out = lay.head;
    for (o, l) in lay.data {
        out.extend_from_slice(range(FIX, o, l as u64));
    }
    assert_eq!(out, want);
    assert!(
        extract_open(&FIX[..200], r).is_err(),
        "a first read without the root"
    );
}

/// The shell's loop over `reader_step`, reading from b.
fn read(r: &mut Reader, b: &[u8], z: u8, x: u32, y: u32) -> Option<Vec<u8>> {
    for _ in 0..8 {
        match reader_step(r, z, x, y) {
            Step::Tile(o, l) => return Some(range(b, o, l as u64).to_vec()),
            Step::Missing => return None,
            Step::Leaf(o, l) => reader_add_leaf(r, o, range(b, o, l)).unwrap(),
        }
    }
    panic!("no answer after 8 steps");
}

#[test]
fn the_reader_gives_every_tile_and_hole_as_the_reference_reader() {
    let mut r = reader_open(&FIX[..FIRST_READ.min(FIX.len())]).unwrap();
    let mut n = 0;
    for z in 0..=8u8 {
        let side = 1u32 << z;
        for x in (0..side).step_by(((side / 16).max(1)) as usize) {
            for y in (0..side).step_by(((side / 16).max(1)) as usize) {
                let got = read(&mut r, FIX, z, x, y);
                assert_eq!(got, get(FIX, z, x, y), "{z}/{x}/{y}");
                n += 1;
            }
        }
    }
    assert!(n > 500);
    assert!(
        r.leaves.len() <= READER_LEAVES_MAX,
        "the leaf cache is bounded"
    );
    assert_eq!(read(&mut r, FIX, 30, 0, 0), None, "a zoom the file lacks");
}

#[test]
fn the_reader_reads_an_extract_it_made() {
    let reg = Region {
        min_lon: -10.0,
        min_lat: 35.0,
        max_lon: 30.0,
        max_lat: 60.0,
        min_zoom: 2,
        max_zoom: 8,
    };
    let (out, _, _) = extract(&reg);
    let mut r = reader_open(&out[..FIRST_READ.min(out.len())]).unwrap();
    let mut found = 0;
    for z in 2..=8u8 {
        let (x0, y0) = tile_of(reg.min_lon, reg.max_lat, z);
        let (x1, y1) = tile_of(reg.max_lon, reg.min_lat, z);
        for x in x0..=x1 {
            for y in y0..=y1 {
                let want = get(FIX, z, x, y);
                assert_eq!(read(&mut r, &out, z, x, y), want, "{z}/{x}/{y}");
                found += want.is_some() as usize;
            }
        }
    }
    assert!(found > 100, "{found}");
    let (x, y) = tile_of(-120.0, 40.0, 6);
    assert_eq!(read(&mut r, &out, 6, x, y), None, "outside the region");
}

#[test]
fn a_bad_leaf_is_refused_and_a_short_first_read_too() {
    assert!(reader_open(&FIX[..50]).is_err());
    let mut r = reader_open(&FIX[..FIRST_READ]).unwrap();
    assert!(reader_add_leaf(&mut r, 1, b"\xff\xff\xff").is_err());
}
