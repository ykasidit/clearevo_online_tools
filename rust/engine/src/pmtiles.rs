// PMTiles v3 (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md): read a file's header
// and directories, plan the byte ranges a region needs, and lay out a smaller file of that region
// (batray_merge phase 7, "Download for offline"; as `pmtiles extract`). Pure: the shell does every
// read (HTTP range requests or a file) and every write; nothing here holds tile data, so a region of
// hundreds of MB costs only its directory in memory. Internal compression: none or gzip.
use std::collections::BTreeMap;
use std::io::{Read, Write};

pub const HEADER_LEN: usize = 127;
/// The first read of a file: the header and, by the spec, the whole root directory.
pub const FIRST_READ: usize = 16384;
/// A region bigger than this many tiles is refused (a planet's z0-14 is over 350 million).
pub const TILES_MAX: u64 = 500_000;
/// Two wanted byte ranges closer than this are fetched as one (fewer requests, a little more data).
pub const MERGE_GAP: u64 = 64 * 1024;
/// A directory may not inflate past this (a damaged or hostile file).
pub const DIR_MAX: usize = 16 * 1024 * 1024;

pub const COMP_NONE: u8 = 1;
pub const COMP_GZIP: u8 = 2;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Header {
    pub root_offset: u64,
    pub root_length: u64,
    pub metadata_offset: u64,
    pub metadata_length: u64,
    pub leaf_offset: u64,
    pub leaf_length: u64,
    pub data_offset: u64,
    pub data_length: u64,
    pub addressed_tiles: u64,
    pub tile_entries: u64,
    pub tile_contents: u64,
    pub clustered: bool,
    pub internal_compression: u8,
    pub tile_compression: u8,
    pub tile_type: u8,
    pub min_zoom: u8,
    pub max_zoom: u8,
    pub min_lon_e7: i32,
    pub min_lat_e7: i32,
    pub max_lon_e7: i32,
    pub max_lat_e7: i32,
    pub center_zoom: u8,
    pub center_lon_e7: i32,
    pub center_lat_e7: i32,
}

fn u64_at(b: &[u8], i: usize) -> u64 {
    let mut a = [0u8; 8];
    a.copy_from_slice(&b[i..i + 8]);
    u64::from_le_bytes(a)
}
fn i32_at(b: &[u8], i: usize) -> i32 {
    let mut a = [0u8; 4];
    a.copy_from_slice(&b[i..i + 4]);
    i32::from_le_bytes(a)
}

pub fn header_parse(b: &[u8]) -> Result<Header, String> {
    if b.len() < HEADER_LEN {
        return Err(format!("a header is {HEADER_LEN} bytes, got {}", b.len()));
    }
    if &b[0..7] != b"PMTiles" {
        return Err("not a PMTiles file".into());
    }
    if b[7] != 3 {
        return Err(format!("PMTiles version {} (only 3 is read)", b[7]));
    }
    Ok(Header {
        root_offset: u64_at(b, 8),
        root_length: u64_at(b, 16),
        metadata_offset: u64_at(b, 24),
        metadata_length: u64_at(b, 32),
        leaf_offset: u64_at(b, 40),
        leaf_length: u64_at(b, 48),
        data_offset: u64_at(b, 56),
        data_length: u64_at(b, 64),
        addressed_tiles: u64_at(b, 72),
        tile_entries: u64_at(b, 80),
        tile_contents: u64_at(b, 88),
        clustered: b[96] == 1,
        internal_compression: b[97],
        tile_compression: b[98],
        tile_type: b[99],
        min_zoom: b[100],
        max_zoom: b[101],
        min_lon_e7: i32_at(b, 102),
        min_lat_e7: i32_at(b, 106),
        max_lon_e7: i32_at(b, 110),
        max_lat_e7: i32_at(b, 114),
        center_zoom: b[118],
        center_lon_e7: i32_at(b, 119),
        center_lat_e7: i32_at(b, 123),
    })
}

pub fn header_bytes(h: &Header) -> Vec<u8> {
    let mut b = Vec::with_capacity(HEADER_LEN);
    b.extend_from_slice(b"PMTiles");
    b.push(3);
    for v in [
        h.root_offset,
        h.root_length,
        h.metadata_offset,
        h.metadata_length,
        h.leaf_offset,
        h.leaf_length,
        h.data_offset,
        h.data_length,
        h.addressed_tiles,
        h.tile_entries,
        h.tile_contents,
    ] {
        b.extend_from_slice(&v.to_le_bytes());
    }
    b.extend_from_slice(&[
        h.clustered as u8,
        h.internal_compression,
        h.tile_compression,
        h.tile_type,
        h.min_zoom,
        h.max_zoom,
    ]);
    for v in [h.min_lon_e7, h.min_lat_e7, h.max_lon_e7, h.max_lat_e7] {
        b.extend_from_slice(&v.to_le_bytes());
    }
    b.push(h.center_zoom);
    b.extend_from_slice(&h.center_lon_e7.to_le_bytes());
    b.extend_from_slice(&h.center_lat_e7.to_le_bytes());
    debug_assert_eq!(b.len(), HEADER_LEN);
    b
}

// ---------------------------------------------------------------- tile ids (Hilbert order)

/// The zoom level of a tile id (ids of zoom z start at (4^z - 1) / 3).
pub fn zoom_of(id: u64) -> u8 {
    let mut z = 0u8;
    let mut start = 0u64;
    while z < 31 {
        let next = start.saturating_add(1u64 << (2 * z as u32));
        if id < next {
            break;
        }
        start = next;
        z += 1;
    }
    z
}

pub fn zxy_to_tileid(z: u8, x: u32, y: u32) -> Option<u64> {
    if z > 31 || (x as u64) >= (1u64 << z) || (y as u64) >= (1u64 << z) {
        return None;
    }
    let mut acc: u64 = ((1u64 << (2 * z as u32)) - 1) / 3;
    let (mut x, mut y) = (x as u64, y as u64);
    let mut s: u64 = if z == 0 { 0 } else { 1 << (z - 1) };
    while s > 0 {
        let rx = if x & s != 0 { 1 } else { 0 };
        let ry = if y & s != 0 { 1 } else { 0 };
        acc += s * s * ((3 * rx) ^ ry);
        if ry == 0 {
            if rx == 1 {
                x = s - 1 - (x & (s - 1));
                y = s - 1 - (y & (s - 1));
            }
            std::mem::swap(&mut x, &mut y);
        }
        x &= s - 1;
        y &= s - 1;
        s >>= 1;
    }
    Some(acc)
}

// ---------------------------------------------------------------- directories

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Entry {
    pub tile_id: u64,
    /// Relative to the tile data (a tile) or to the leaf directories (run_length 0: a leaf).
    pub offset: u64,
    pub length: u32,
    pub run_length: u32,
}

fn varint(b: &[u8], i: &mut usize) -> Result<u64, String> {
    let mut v: u64 = 0;
    for shift in (0..64).step_by(7) {
        let Some(&c) = b.get(*i) else {
            return Err("directory ends inside a number".into());
        };
        *i += 1;
        v |= ((c & 0x7f) as u64) << shift;
        if c & 0x80 == 0 {
            return Ok(v);
        }
    }
    Err("a number longer than 64 bits".into())
}

fn put_varint(out: &mut Vec<u8>, mut v: u64) {
    while v >= 0x80 {
        out.push((v as u8) | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

pub fn decompress(b: &[u8], comp: u8) -> Result<Vec<u8>, String> {
    match comp {
        // a stored directory is bounded as an inflated one is (R4-P1): the header's compression is the server's
        COMP_NONE | 0 if b.len() > DIR_MAX => Err("a directory over 16 MB".into()),
        COMP_NONE | 0 => Ok(b.to_vec()),
        COMP_GZIP => {
            let mut out = Vec::new();
            flate2::read::GzDecoder::new(b)
                .take(DIR_MAX as u64 + 1)
                .read_to_end(&mut out)
                .map_err(|e| format!("gzip: {e}"))?;
            if out.len() > DIR_MAX {
                return Err("a directory over 16 MB".into());
            }
            Ok(out)
        }
        c => Err(format!("compression {c} is not read (only none and gzip)")),
    }
}

fn gzip(b: &[u8]) -> Vec<u8> {
    let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
    e.write_all(b).expect("writes into memory");
    e.finish().expect("writes into memory")
}

/// A directory from its stored bytes.
pub fn dir_parse(stored: &[u8], comp: u8) -> Result<Vec<Entry>, String> {
    let b = decompress(stored, comp)?;
    let mut i = 0;
    let n = varint(&b, &mut i)?;
    // an entry is at least four one-byte numbers: a larger count is refused before any allocation (R2-P1)
    if n > (b.len() as u64) / 4 {
        return Err(format!("a directory of {n} entries in {} bytes", b.len()));
    }
    let n = n as usize;
    let mut e = vec![
        Entry {
            tile_id: 0,
            offset: 0,
            length: 0,
            run_length: 0
        };
        n
    ];
    let mut last = 0u64;
    for x in e.iter_mut() {
        last = last
            .checked_add(varint(&b, &mut i)?)
            .ok_or("tile ids past 64 bits")?;
        x.tile_id = last;
    }
    for x in e.iter_mut() {
        x.run_length =
            u32::try_from(varint(&b, &mut i)?).map_err(|_| "a run length past 32 bits")?;
    }
    for x in e.iter_mut() {
        x.length = u32::try_from(varint(&b, &mut i)?).map_err(|_| "a length past 32 bits")?;
    }
    for k in 0..n {
        let v = varint(&b, &mut i)?;
        e[k].offset = if v == 0 && k > 0 {
            e[k - 1]
                .offset
                .checked_add(e[k - 1].length as u64)
                .ok_or("offsets past 64 bits")?
        } else {
            v.checked_sub(1).ok_or("offset 0 in the first entry")?
        };
    }
    Ok(e)
}

pub fn dir_bytes(e: &[Entry]) -> Vec<u8> {
    let mut b = Vec::new();
    put_varint(&mut b, e.len() as u64);
    let mut last = 0;
    for x in e {
        put_varint(&mut b, x.tile_id - last);
        last = x.tile_id;
    }
    for x in e {
        put_varint(&mut b, x.run_length as u64);
    }
    for x in e {
        put_varint(&mut b, x.length as u64);
    }
    for (k, x) in e.iter().enumerate() {
        if k > 0 && x.offset == e[k - 1].offset + e[k - 1].length as u64 {
            put_varint(&mut b, 0);
        } else {
            put_varint(&mut b, x.offset + 1);
        }
    }
    b
}

/// The entry that holds `id`: a tile entry whose run covers it, or the leaf whose range can.
pub fn find(e: &[Entry], id: u64) -> Option<Entry> {
    let i = e.partition_point(|x| x.tile_id <= id);
    if i == 0 {
        return None;
    }
    let x = e[i - 1];
    if x.run_length == 0 {
        return Some(x); // a leaf: its directory says whether the tile is there
    }
    if id < x.tile_id + x.run_length as u64 {
        Some(x)
    } else {
        None
    }
}

// ---------------------------------------------------------------- the region

/// Tile x / y of a position at zoom z (Web Mercator, as every tile source).
pub fn tile_of(lon: f64, lat: f64, z: u8) -> (u32, u32) {
    let n = (1u64 << z) as f64;
    let lat = lat.clamp(-85.051_128_78, 85.051_128_78).to_radians();
    let x = ((lon.clamp(-180.0, 180.0) + 180.0) / 360.0 * n).floor();
    let y = ((1.0 - (lat.tan() + 1.0 / lat.cos()).ln() / std::f64::consts::PI) / 2.0 * n).floor();
    let max = n - 1.0;
    (x.clamp(0.0, max) as u32, y.clamp(0.0, max) as u32)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Region {
    pub min_lon: f64,
    pub min_lat: f64,
    pub max_lon: f64,
    pub max_lat: f64,
    pub min_zoom: u8,
    pub max_zoom: u8,
}

/// How many tiles the region asks for, or why it is refused.
pub fn region_tiles(r: &Region) -> Result<u64, String> {
    if !(r.min_lon.is_finite()
        && r.min_lat.is_finite()
        && r.max_lon.is_finite()
        && r.max_lat.is_finite())
    {
        return Err("the area is not a number".into());
    }
    if r.min_lon >= r.max_lon || r.min_lat >= r.max_lat {
        return Err("the area is empty".into());
    }
    if r.min_zoom > r.max_zoom || r.max_zoom > 24 {
        return Err("zoom levels 0 to 24, the first not above the last".into());
    }
    let mut n: u64 = 0;
    for z in r.min_zoom..=r.max_zoom {
        let (x0, y1) = tile_of(r.min_lon, r.min_lat, z);
        let (x1, y0) = tile_of(r.max_lon, r.max_lat, z);
        n = n.saturating_add((x1 - x0 + 1) as u64 * (y1 - y0 + 1) as u64);
        if n > TILES_MAX {
            return Err(format!(
                "more than {TILES_MAX} tiles: a smaller area or fewer zoom levels"
            ));
        }
    }
    Ok(n)
}

/// The tile ids of a region, ascending.
pub fn region_ids(r: &Region) -> Result<Vec<u64>, String> {
    region_tiles(r)?;
    let mut ids = Vec::new();
    for z in r.min_zoom..=r.max_zoom {
        let (x0, y1) = tile_of(r.min_lon, r.min_lat, z);
        let (x1, y0) = tile_of(r.max_lon, r.max_lat, z);
        for x in x0..=x1 {
            for y in y0..=y1 {
                if let Some(id) = zxy_to_tileid(z, x, y) {
                    ids.push(id);
                }
            }
        }
    }
    ids.sort_unstable();
    Ok(ids)
}

/// The leaf directories (absolute file ranges) the wanted ids fall in, ascending, each once.
/// A leaf entry's directory (absolute offset, length) when it lies inside the leaf section (R2-P2).
pub fn leaf_at(h: &Header, e: &Entry) -> Option<(u64, u64)> {
    let end = e.offset.checked_add(e.length as u64)?;
    if e.length == 0 || end > h.leaf_length {
        return None;
    }
    Some((h.leaf_offset.checked_add(e.offset)?, e.length as u64))
}

/// A tile entry's bytes (absolute offset, length) when they lie inside the data section; a length
/// of 0 (spec 4.1: MUST be > 0) or bytes outside it are a hole (R2-P2, R2-P5).
pub fn tile_at(h: &Header, e: &Entry) -> Option<(u64, u32)> {
    let end = e.offset.checked_add(e.length as u64)?;
    if e.length == 0 || end > h.data_length {
        return None;
    }
    Some((h.data_offset.checked_add(e.offset)?, e.length))
}

pub fn leaves_needed(h: &Header, dir: &[Entry], ids: &[u64]) -> Vec<(u64, u64)> {
    let mut out: Vec<(u64, u64)> = Vec::new();
    for &id in ids {
        if let Some(e) = find(dir, id) {
            if e.run_length == 0 {
                if let Some(r) = leaf_at(h, &e) {
                    if out.last() != Some(&r) {
                        out.push(r);
                    }
                }
            }
        }
    }
    out.sort_unstable();
    out.dedup();
    out
}

/// One tile of the region: its id and where its bytes are in the source (absolute).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Want {
    pub tile_id: u64,
    pub src_offset: u64,
    pub length: u32,
}

/// The region's tiles found in the directories (`leaves`: each leaf's absolute offset and its
/// entries; a leaf may hold leaves again, they are followed when given). Tiles the file lacks are
/// left out (holes).
pub fn resolve(
    h: &Header,
    root: &[Entry],
    leaves: &BTreeMap<u64, Vec<Entry>>,
    ids: &[u64],
) -> Vec<Want> {
    let mut out = Vec::new();
    for &id in ids {
        let mut dir = root;
        for _depth in 0..4 {
            match find(dir, id) {
                Some(e) if e.run_length == 0 => {
                    match leaf_at(h, &e).and_then(|(o, _)| leaves.get(&o)) {
                        Some(l) => dir = l,
                        None => break,
                    }
                }
                Some(e) => {
                    if let Some((o, l)) = tile_at(h, &e) {
                        out.push(Want {
                            tile_id: id,
                            src_offset: o,
                            length: l,
                        });
                    }
                    break;
                }
                None => break,
            }
        }
    }
    out
}

/// The byte ranges to fetch for the tiles' data: each source blob once, near ones merged.
pub fn fetch_ranges(want: &[Want]) -> Vec<(u64, u64)> {
    let mut blobs: Vec<(u64, u64)> = want
        .iter()
        .map(|w| (w.src_offset, w.length as u64))
        .collect();
    blobs.sort_unstable();
    blobs.dedup();
    let mut out: Vec<(u64, u64)> = Vec::new();
    for (o, l) in blobs {
        if let Some(last) = out.last_mut() {
            let end = last.0.saturating_add(last.1);
            if o <= end.saturating_add(MERGE_GAP) {
                last.1 = o.saturating_add(l).max(end) - last.0;
                continue;
            }
        }
        out.push((o, l));
    }
    out
}

/// The new file: `head` (header, root directory, metadata, leaf directories) then the source blobs
/// in `data`, each once, in this order (the shell copies them from its fetched ranges).
#[derive(Debug)]
pub struct Layout {
    pub head: Vec<u8>,
    pub data: Vec<(u64, u32)>,
    pub tiles: u64,
}

/// Entries per leaf directory when the root does not hold them all.
pub const LEAF_ENTRIES: usize = 4096;

pub fn layout(
    src: &Header,
    metadata_stored: &[u8],
    want: &[Want],
    r: &Region,
) -> Result<Layout, String> {
    // spec 4.1 / 4.2: a tile's length and a directory's entry count MUST be > 0 (R2-P3, R2-P5)
    let want: Vec<Want> = want.iter().copied().filter(|w| w.length > 0).collect();
    let want = want.as_slice();
    if want.is_empty() {
        return Err("the area holds no tile of this map".into());
    }
    if src.internal_compression != COMP_GZIP && src.internal_compression != COMP_NONE {
        return Err(format!(
            "compression {} is not written",
            src.internal_compression
        ));
    }
    let mut w: Vec<Want> = want.to_vec();
    w.sort_by_key(|x| x.tile_id);
    w.dedup_by_key(|x| x.tile_id);
    // one copy of each source blob, in tile order (clustered)
    let mut new_off: BTreeMap<(u64, u32), u64> = BTreeMap::new();
    let mut data: Vec<(u64, u32)> = Vec::new();
    let mut next: u64 = 0;
    let mut entries: Vec<Entry> = Vec::new();
    for x in &w {
        let key = (x.src_offset, x.length);
        let off = *new_off.entry(key).or_insert_with(|| {
            let o = next;
            data.push(key);
            next += x.length as u64;
            o
        });
        if let Some(last) = entries.last_mut() {
            if last.offset == off
                && last.length == x.length
                && last.tile_id + last.run_length as u64 == x.tile_id
                && last.run_length < u32::MAX
            {
                last.run_length += 1;
                continue;
            }
        }
        entries.push(Entry {
            tile_id: x.tile_id,
            offset: off,
            length: x.length,
            run_length: 1,
        });
    }
    // distinct blobs that overlap are a damaged or hostile file: written apart they could be far more
    // bytes than were fetched (R3-P1)
    let mut spans: Vec<(u64, u32)> = data.clone();
    spans.sort_unstable();
    for p in spans.windows(2) {
        if p[0].0.saturating_add(p[0].1 as u64) > p[1].0 {
            return Err("tiles overlap in this file".into());
        }
    }
    let comp = src.internal_compression;
    let pack = |b: Vec<u8>| if comp == COMP_GZIP { gzip(&b) } else { b };
    let mut root = pack(dir_bytes(&entries));
    let mut leaf_blob = Vec::new();
    if HEADER_LEN + root.len() > FIRST_READ {
        let mut leaf_entries = Vec::new();
        for chunk in entries.chunks(LEAF_ENTRIES) {
            let b = pack(dir_bytes(chunk));
            leaf_entries.push(Entry {
                tile_id: chunk[0].tile_id,
                offset: leaf_blob.len() as u64,
                length: b.len() as u32,
                run_length: 0,
            });
            leaf_blob.extend_from_slice(&b);
        }
        root = pack(dir_bytes(&leaf_entries));
        if HEADER_LEN + root.len() > FIRST_READ {
            return Err("the region's directory does not fit one level of leaves".into());
        }
    }
    let e7 = |v: f64| (v * 1e7).round() as i32;
    let mut h = src.clone();
    h.root_offset = HEADER_LEN as u64;
    h.root_length = root.len() as u64;
    h.metadata_offset = h.root_offset + h.root_length;
    h.metadata_length = metadata_stored.len() as u64;
    h.leaf_offset = h.metadata_offset + h.metadata_length;
    h.leaf_length = leaf_blob.len() as u64;
    h.data_offset = h.leaf_offset + h.leaf_length;
    h.data_length = next;
    h.addressed_tiles = w.len() as u64;
    h.tile_entries = entries.len() as u64;
    h.tile_contents = data.len() as u64;
    h.clustered = true;
    // the region met with the source's own claims; where they do not meet (a source whose header bounds
    // are off), the region's own: min <= max always (R2-P3)
    // the zoom of the tiles written, never the source's claim (a writer that left 0/0: R8S-1); w is sorted by id and
    // ids grow with zoom
    h.min_zoom = zoom_of(w[0].tile_id);
    h.max_zoom = zoom_of(w[w.len() - 1].tile_id);
    if h.min_zoom > h.max_zoom {
        (h.min_zoom, h.max_zoom) = (r.min_zoom, r.max_zoom);
    }
    // a source box that is empty or outside the world on an axis (a writer that left 0/0/0/0) is unknown: the
    // region's own box is used for that axis (R7S-1)
    let lon_known = src.min_lon_e7 < src.max_lon_e7
        && src.min_lon_e7 >= -1_800_000_000
        && src.max_lon_e7 <= 1_800_000_000;
    let lat_known = src.min_lat_e7 < src.max_lat_e7
        && src.min_lat_e7 >= -900_000_000
        && src.max_lat_e7 <= 900_000_000;
    h.min_lon_e7 = if lon_known {
        e7(r.min_lon).max(src.min_lon_e7)
    } else {
        e7(r.min_lon)
    };
    h.max_lon_e7 = if lon_known {
        e7(r.max_lon).min(src.max_lon_e7)
    } else {
        e7(r.max_lon)
    };
    if h.min_lon_e7 >= h.max_lon_e7 {
        (h.min_lon_e7, h.max_lon_e7) = (e7(r.min_lon), e7(r.max_lon));
    }
    h.min_lat_e7 = if lat_known {
        e7(r.min_lat).max(src.min_lat_e7)
    } else {
        e7(r.min_lat)
    };
    h.max_lat_e7 = if lat_known {
        e7(r.max_lat).min(src.max_lat_e7)
    } else {
        e7(r.max_lat)
    };
    if h.min_lat_e7 >= h.max_lat_e7 {
        (h.min_lat_e7, h.max_lat_e7) = (e7(r.min_lat), e7(r.max_lat));
    }
    h.center_zoom = h.min_zoom.max(src.center_zoom.min(h.max_zoom));
    h.center_lon_e7 = ((h.min_lon_e7 as i64 + h.max_lon_e7 as i64) / 2) as i32;
    h.center_lat_e7 = ((h.min_lat_e7 as i64 + h.max_lat_e7 as i64) / 2) as i32;
    let mut head = header_bytes(&h);
    head.extend_from_slice(&root);
    head.extend_from_slice(metadata_stored);
    head.extend_from_slice(&leaf_blob);
    Ok(Layout {
        head,
        data,
        tiles: w.len() as u64,
    })
}

// ---------------------------------------------------------------- one extract, step by step

/// One region extract as the shell runs it: `extract_open` with the file's first FIRST_READ bytes,
/// then fetch `extract_leaves_needed` and give each to `extract_add_leaf` until none are left (a leaf
/// can point at leaves again), then fetch `extract_ranges` and write `extract_layout`'s head followed
/// by its data blobs. Holds the directories and the wanted tiles, never tile data.
#[derive(Debug)]
pub struct Extract {
    pub header: Header,
    pub region: Region,
    root: Vec<Entry>,
    ids: Vec<u64>,
    leaves: BTreeMap<u64, Vec<Entry>>,
    asked: std::collections::BTreeSet<(u64, u64)>,
    kept: usize,
}

/// How deep leaves may nest (the spec writers use one level; a file that nests more is refused).
pub const LEAF_DEPTH_MAX: usize = 4;

pub fn extract_open(first: &[u8], r: Region) -> Result<Extract, String> {
    let header = header_parse(first)?;
    if header
        .root_offset
        .checked_add(header.root_length)
        .is_none_or(|end| end > first.len() as u64)
    {
        return Err("the root directory is not within the first read".into());
    }
    let root = dir_parse(
        &first[header.root_offset as usize..(header.root_offset + header.root_length) as usize],
        header.internal_compression,
    )?;
    let ids = region_ids(&r)?;
    Ok(Extract {
        header,
        region: r,
        root,
        ids,
        leaves: BTreeMap::new(),
        asked: std::collections::BTreeSet::new(),
        kept: 0,
    })
}

/// The leaf directories still to fetch (absolute ranges), none already given.
pub fn extract_leaves_needed(x: &Extract) -> Vec<(u64, u64)> {
    let mut need = Vec::new();
    for &id in &x.ids {
        let mut dir = &x.root;
        for _ in 0..LEAF_DEPTH_MAX {
            match find(dir, id) {
                Some(e) if e.run_length == 0 => {
                    let Some(r) = leaf_at(&x.header, &e) else {
                        break;
                    };
                    match x.leaves.get(&r.0) {
                        Some(l) => dir = l,
                        None => {
                            if !x.asked.contains(&r) {
                                need.push(r);
                            }
                            break;
                        }
                    }
                }
                _ => break,
            }
        }
    }
    need.sort_unstable();
    need.dedup(); // collected then deduplicated: never a scan per tile (R3-P3)
    need
}

/// Entries one extract keeps over all its leaves (only those its wanted ids reach: R3-P2).
pub const EXTRACT_ENTRIES_MAX: usize = 4 * TILES_MAX as usize;

/// The entries of a directory that a wanted id can reach: an entry covers ids from its own up to the
/// next entry's (a leaf) or its run (a tile). `ids` sorted.
fn reached(e: Vec<Entry>, ids: &[u64]) -> Vec<Entry> {
    let mut out = Vec::new();
    for (i, x) in e.iter().enumerate() {
        let hi = if x.run_length == 0 {
            e.get(i + 1).map_or(u64::MAX, |n| n.tile_id)
        } else {
            x.tile_id.saturating_add(x.run_length as u64)
        };
        let j = ids.partition_point(|&id| id < x.tile_id);
        if j < ids.len() && ids[j] < hi {
            out.push(*x);
        }
    }
    out
}

pub fn extract_add_leaf(x: &mut Extract, offset: u64, stored: &[u8]) -> Result<(), String> {
    if x.leaves.len() >= 100_000 {
        return Err("more than 100000 leaf directories".into());
    }
    let e = reached(dir_parse(stored, x.header.internal_compression)?, &x.ids);
    x.kept = x.kept.saturating_add(e.len());
    if x.kept > EXTRACT_ENTRIES_MAX {
        return Err(format!(
            "more than {EXTRACT_ENTRIES_MAX} directory entries for one area"
        ));
    }
    x.asked.insert((offset, stored.len() as u64));
    x.leaves.insert(offset, e);
    Ok(())
}

pub fn extract_wants(x: &Extract) -> Vec<Want> {
    resolve(&x.header, &x.root, &x.leaves, &x.ids)
}

pub fn extract_ranges(x: &Extract) -> Vec<(u64, u64)> {
    fetch_ranges(&extract_wants(x))
}

pub fn extract_layout(x: &Extract, metadata_stored: &[u8]) -> Result<Layout, String> {
    layout(&x.header, metadata_stored, &extract_wants(x), &x.region)
}

// ---------------------------------------------------------------- reading a local file

/// A file being read tile by tile: the shell reads the bytes `reader_step` names.
pub struct Reader {
    pub header: Header,
    root: Vec<Entry>,
    pub(crate) leaves: BTreeMap<u64, Vec<Entry>>,
    order: std::collections::VecDeque<u64>,
}

/// Leaf directories kept per open file (oldest dropped first).
pub const READER_LEAVES_MAX: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// The tile's bytes, as stored (absolute offset, length).
    Tile(u64, u32),
    /// Read this leaf directory (absolute offset, length), give it to `reader_add_leaf`, step again.
    Leaf(u64, u64),
    /// The file has no such tile.
    Missing,
}

pub fn reader_open(first: &[u8]) -> Result<Reader, String> {
    let header = header_parse(first)?;
    if header
        .root_offset
        .checked_add(header.root_length)
        .is_none_or(|end| end > first.len() as u64)
    {
        return Err("the root directory is not within the first read".into());
    }
    let root = dir_parse(
        &first[header.root_offset as usize..(header.root_offset + header.root_length) as usize],
        header.internal_compression,
    )?;
    Ok(Reader {
        header,
        root,
        leaves: BTreeMap::new(),
        order: std::collections::VecDeque::new(),
    })
}

pub fn reader_step(r: &Reader, z: u8, x: u32, y: u32) -> Step {
    if z < r.header.min_zoom || z > r.header.max_zoom {
        return Step::Missing;
    }
    let Some(id) = zxy_to_tileid(z, x, y) else {
        return Step::Missing;
    };
    let mut dir = &r.root;
    for _ in 0..LEAF_DEPTH_MAX {
        match find(dir, id) {
            None => return Step::Missing,
            Some(e) if e.run_length == 0 => {
                let Some((off, len)) = leaf_at(&r.header, &e) else {
                    return Step::Missing;
                };
                match r.leaves.get(&off) {
                    Some(l) => dir = l,
                    None => return Step::Leaf(off, len),
                }
            }
            Some(e) => {
                return match tile_at(&r.header, &e) {
                    Some((off, len)) => Step::Tile(off, len),
                    None => Step::Missing,
                };
            }
        }
    }
    Step::Missing
}

pub fn reader_add_leaf(r: &mut Reader, offset: u64, stored: &[u8]) -> Result<(), String> {
    let e = dir_parse(stored, r.header.internal_compression)?;
    if r.leaves.insert(offset, e).is_none() {
        r.order.push_back(offset);
    }
    while r.order.len() > READER_LEAVES_MAX {
        if let Some(old) = r.order.pop_front() {
            r.leaves.remove(&old);
        }
    }
    Ok(())
}
