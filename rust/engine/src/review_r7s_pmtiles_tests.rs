// Review round 7 (Sonnet) of pmtiles.rs (batray_merge phase 7). Each test fails on 5d3d886 for the reason its
// comment gives.
use crate::pmtiles::*;

const FIX: &[u8] = include_bytes!("../fixtures/region.pmtiles");

/// R7S-1: a source whose header leaves the bounds at 0 / 0 / 0 / 0 (a writer that never filled them: the spec gives
/// no "unknown" value) is no source of bounds. layout() meets the region with the source's own claim, so the saved
/// file says its bounds are a line at longitude 0: the page hands those bounds to MapLibre, which requests no tile
/// outside them, and the whole downloaded map shows nothing. The region the person asked for is the only claim a
/// download can make when the source's box is empty (min >= max on an axis).
#[test]
fn r7s_1_an_unset_source_bounds_do_not_shrink_the_saved_maps_box() {
    let mut src = header_parse(FIX).unwrap();
    src.min_lon_e7 = 0;
    src.min_lat_e7 = 0;
    src.max_lon_e7 = 0;
    src.max_lat_e7 = 0;
    let r = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 0, max_zoom: 2 };
    let want = [Want { tile_id: 0, src_offset: src.data_offset, length: 4 }];
    let lay = layout(&src, b"{}", &want, &r).unwrap();
    let h = header_parse(&lay.head).unwrap();
    assert!(
        h.min_lon_e7 < h.max_lon_e7 && h.min_lat_e7 < h.max_lat_e7,
        "bounds written: lon {}..{} lat {}..{} (e7): an empty box",
        h.min_lon_e7, h.max_lon_e7, h.min_lat_e7, h.max_lat_e7
    );
}
