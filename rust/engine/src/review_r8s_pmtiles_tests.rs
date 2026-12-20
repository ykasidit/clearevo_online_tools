// Review round 8 (Sonnet) of pmtiles.rs (batray_merge phase 7). Each test fails on e97633d for the reason its
// comment gives.
use crate::pmtiles::*;

const FIX: &[u8] = include_bytes!("../fixtures/region.pmtiles");

/// R8S-1: the saved file's zoom range is the SOURCE HEADER's claim met with the region's, never what the file
/// holds. A source whose header leaves min/max zoom at 0 / 0 (a writer that never filled them; as R7S-1's
/// bounds) while its directories hold tiles at z0..z2 gives a saved file whose header says zoom 0..0 although
/// tiles at z1 and z2 were written: reader_step answers Missing for every z > max_zoom (so the app serves 204
/// for all of them) and the page's source gets maxzoom 0, so the downloaded map shows only its world tile.
/// The zoom range a download can state is the one of the tiles it wrote.
#[test]
fn r8s_1_the_saved_zoom_range_is_the_zoom_of_the_tiles_written() {
    let mut src = header_parse(FIX).unwrap();
    src.min_zoom = 0;
    src.max_zoom = 0;
    let r = Region { min_lon: -10.0, min_lat: 35.0, max_lon: 30.0, max_lat: 60.0, min_zoom: 0, max_zoom: 2 };
    // tile ids: z0 = 0, z1 = 1..4, z2 = 5..20
    let want = [
        Want { tile_id: 0, src_offset: src.data_offset, length: 4 },
        Want { tile_id: 2, src_offset: src.data_offset + 4, length: 4 },
        Want { tile_id: 7, src_offset: src.data_offset + 8, length: 4 },
    ];
    let lay = layout(&src, b"{}", &want, &r).unwrap();
    let h = header_parse(&lay.head).unwrap();
    assert!(h.max_zoom >= 2, "header says zoom {}..{} but the file holds tiles at z0, z1 and z2", h.min_zoom, h.max_zoom);
}
