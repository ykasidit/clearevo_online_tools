// The engine's own checks; the browser's suites (test/dicom_vol*.test.js, test/review/) run against the
// WebAssembly build and compare it with the old JavaScript engine (test/dicom_vol_parity.test.js).
use super::*;

fn hdr(ipp: V3) -> Header {
    Header {
        iop: Some(vec![
            Some(1.0),
            Some(0.0),
            Some(0.0),
            Some(0.0),
            Some(1.0),
            Some(0.0),
        ]),
        ipp: Some(ipp.iter().map(|v| Some(*v)).collect()),
        spacing: Some(SpacingIn {
            r: Some(1.0),
            c: Some(1.0),
        }),
        thickness: Some(1.0),
        cols: Some(16.0),
        rows: Some(16.0),
        frame_uid: Some("1.2".into()),
        modality: Some("CT".into()),
        samples: Some(1.0),
        frames: Some(1.0),
    }
}
fn even(n: usize) -> Stack {
    stack_info(
        Some(&hdr([0.0; 3])),
        Some(&hdr([0.0, 0.0, n as f64 - 1.0])),
        n,
        None,
        None,
    )
    .unwrap()
}

#[test]
fn js_round_is_half_up() {
    assert_eq!(js_round(0.5), 1.0);
    assert_eq!(js_round(-0.5), 0.0);
    assert_eq!(js_round(-1.5), -1.0);
    assert_eq!(js_round(2.4999), 2.0);
}

#[test]
fn inverse_of_an_affine_and_a_flat_one() {
    let m = affine(
        [2.0, 0.0, 0.0],
        [0.0, 3.0, 0.0],
        [0.0, 1.0, 4.0],
        [5.0, 6.0, 7.0],
    );
    let i = inv_affine(&m).unwrap();
    let id = mul4(&m, &i);
    for (k, v) in id.iter().enumerate() {
        let want = if k % 5 == 0 { 1.0 } else { 0.0 };
        assert!((v - want).abs() < 1e-12, "{k}: {v}");
    }
    assert_eq!(inv_affine(&[0.0; 16]), Err(Singular));
}

#[test]
fn stacks_and_what_is_not_one() {
    let st = even(16);
    assert!(st.positioned && st.oriented && !st.uneven);
    assert_eq!(st.gap, 1.0);
    assert_eq!(slice_pos(&st, 3), [0.0, 0.0, 3.0]);
    // one image, a time series, a colour clip
    assert!(stack_info(Some(&hdr([0.0; 3])), Some(&hdr([0.0; 3])), 1, None, None).is_none());
    assert!(stack_info(Some(&hdr([0.0; 3])), Some(&hdr([0.0; 3])), 9, None, None).is_none());
    let mut colour = hdr([0.0; 3]);
    colour.samples = Some(3.0);
    assert!(stack_info(Some(&colour), Some(&hdr([0.0, 0.0, 9.0])), 10, None, None).is_none());
    // a second slice 3 mm on where the average step is 1 mm: uneven
    let un = stack_info(
        Some(&hdr([0.0; 3])),
        Some(&hdr([0.0, 0.0, 9.0])),
        10,
        Some(&hdr([0.0, 0.0, 3.0])),
        Some(&hdr([0.0, 0.0, 8.0])),
    )
    .unwrap();
    assert!(un.uneven);
}

#[test]
fn positions_drop_duplicates_and_keep_the_ends() {
    let st = even(5);
    let ipps = [
        Some([0.0, 0.0, 4.0]),
        Some([0.0, 0.0, 0.0]),
        Some([0.0, 0.0, 0.0]),
        None,
        Some([0.0, 0.0, 1.0]),
    ];
    let w = with_positions(&st, &ipps).unwrap();
    assert_eq!(w.used.as_ref().unwrap(), &vec![1, 1, 0, 0, 1]);
    assert_eq!(w.ends, [1, 0]);
    assert_eq!(w.gap, 1.0);
    assert_eq!(w.max_gap, Some(3.0));
    assert!(with_positions(&st, &[Some([0.0; 3]), None, None, None, None]).is_none());
    // no position tags anywhere: the stack stays as it was (placed by its slice thickness), never "not a stack"
    let bare = Header {
        ipp: None,
        iop: None,
        ..hdr([0.0; 3])
    };
    let un = stack_info(Some(&bare), Some(&bare), 5, Some(&bare), Some(&bare)).unwrap();
    assert!(!un.positioned);
    assert_eq!(with_positions(&un, &[None; 5]), Some(un.clone()));
    // a positioned stack whose positions could not be read again is still refused
    assert!(with_positions(&st, &[None; 5]).is_none());
}

#[test]
fn one_slice_lands_on_its_layer_and_ties_keep_the_own_slab() {
    let st = even(16);
    let g = plan_grid(
        std::slice::from_ref(&st),
        Budget {
            max_xy: 4096,
            max_z: 4096,
        },
    );
    assert_eq!(
        g.dims,
        Dims {
            nx: 16,
            ny: 16,
            nz: 16
        }
    );
    let mut buf = volume_buffers(g.dims).unwrap();
    let px = vec![100u16; 256];
    let r = Range { lo: 0.0, hi: 255.0 };
    assert_eq!(
        place_slice(
            &g,
            &mut buf,
            &st,
            slice_pos(&st, 5),
            &px,
            1.0,
            0.0,
            r,
            0.5,
            None,
            None
        ),
        Some((5, 6))
    );
    assert_eq!(buf.vol[(5 * 16 + 4) * 16 + 4], 100);
    assert_eq!(buf.qual[(4 * 16 + 4) * 16 + 4], 255);
    // padding only: no data, written by position
    let pad = vec![0u16; 256];
    place_slice(
        &g,
        &mut buf,
        &st,
        slice_pos(&st, 7),
        &pad,
        1.0,
        -1024.0,
        r,
        0.5,
        Some(CT_PAD),
        None,
    );
    assert_eq!(buf.vol[(7 * 16 + 4) * 16 + 4], 0);
    assert_ne!(buf.qual[(7 * 16 + 4) * 16 + 4], 255);
    // a short pixel buffer is padding where it lacks pixels, never a crash
    place_slice(
        &g,
        &mut buf,
        &st,
        slice_pos(&st, 9),
        &px[..10],
        1.0,
        0.0,
        r,
        0.5,
        None,
        None,
    );
    assert_eq!(buf.vol[(9 * 16) * 16 + 3], 100);
    assert_eq!(buf.vol[(9 * 16 + 4) * 16 + 4], 0);
    assert_eq!(finish_volume(&mut buf), 0);
}

#[test]
fn plan_is_coarse_to_fine_and_complete() {
    let lists = vec![(0..40).collect::<Vec<_>>(), vec![0, 1, 2]];
    let p = build_plan(&lists);
    assert_eq!(p.len(), 43);
    assert_eq!(
        p[0],
        PlanEntry {
            s: 0,
            j: 0,
            i: 0,
            reach: 8
        }
    );
    let mut seen: Vec<_> = p.iter().filter(|e| e.s == 0).map(|e| e.j).collect();
    seen.sort();
    assert_eq!(seen, (0..40).collect::<Vec<_>>());
}

#[test]
fn ds_nums_reads_like_parse_float() {
    assert_eq!(
        ds_nums(Some(" 1.5\\-2e1\\3x"), 3),
        Some(vec![1.5, -20.0, 3.0])
    );
    assert_eq!(ds_nums(Some("1\\\\3"), 3), None);
    assert_eq!(
        ds_nums(Some(".5\\5.\\-.25e-1"), 3),
        Some(vec![0.5, 5.0, -0.025])
    );
    assert_eq!(ds_nums(Some("Infinity\\1\\2"), 3), None);
    assert_eq!(ds_nums(None, 1), None);
}

#[test]
fn pick_and_view() {
    let st = even(16);
    let g = plan_grid(
        std::slice::from_ref(&st),
        Budget {
            max_xy: 4096,
            max_z: 4096,
        },
    );
    let mut vol = vec![0u8; 16 * 16 * 16];
    for z in 10..16 {
        for i in 0..256 {
            vol[z * 256 + i] = 200;
        }
    }
    let a = ray_matrix(
        &g,
        View {
            yaw: 0.0,
            pitch: -1.5,
            zoom: 1.0,
        },
    )
    .unwrap(); // from below: the feet side
    let opt = PickOpt {
        persp: 0.0,
        level2: None,
        slice: None,
        a3: 1.0,
        alphas: None,
        win: None,
        air: 0.0,
        mm_per_unit: 0.0,
        hu_span: 0.0,
        kind: "surface".into(),
        level: 0.5,
        step: 0.002,
        cut: false,
        plane: None,
        face_level: None,
    };
    let p = pick_point(&vol, g.dims, &a, 0.0, 0.0, &opt).unwrap();
    assert!((p[2] - 10.0 / 16.0).abs() < 0.02, "{p:?}");
    let pick = slice_pick(&[Some(st)], 0, tex_to_patient(&g, p), None, 0.0, None).unwrap();
    assert_eq!(pick, Pick { s: 0, i: 10 });
    assert_eq!(
        level_text(
            "surface",
            true,
            to_norm(
                -300.0,
                Range {
                    lo: CT_LO,
                    hi: CT_HI
                }
            )
        ),
        "-300 HU"
    );
    assert_eq!(
        axis_labels(View {
            yaw: 0.0,
            pitch: 0.0,
            zoom: 1.0
        })[4]
            .t,
        "H"
    );
}

fn ball() -> (Stack, Grid, Vec<u8>) {
    // a 32^3 scan with a hollow ball: tissue (200) between radius 6 and 12 voxels around the centre
    let st = stack_info(
        Some(&Header {
            cols: Some(32.0),
            rows: Some(32.0),
            ..hdr([0.0; 3])
        }),
        Some(&Header {
            cols: Some(32.0),
            rows: Some(32.0),
            ..hdr([0.0, 0.0, 31.0])
        }),
        32,
        None,
        None,
    )
    .unwrap();
    let g = plan_grid(
        std::slice::from_ref(&st),
        Budget {
            max_xy: 4096,
            max_z: 4096,
        },
    );
    let mut vol = vec![1u8; 32 * 32 * 32];
    for z in 0..32 {
        for y in 0..32 {
            for x in 0..32 {
                let r = js_hypot(&[x as f64 - 15.5, y as f64 - 15.5, z as f64 - 15.5]);
                if (6.0..12.0).contains(&r) {
                    vol[(z * 32 + y) * 32 + x] = 200;
                }
            }
        }
    }
    (st, g, vol)
}

#[test]
fn the_swimming_eye_sees_all_from_outside_and_passes_through_what_it_is_in() {
    let (_, g, vol) = ball();
    let cam = cam_default(&g, DEFAULT_VIEW);
    assert!(!cam_inside(&g, cam));
    let opt = |kind: &str| PickOpt {
        kind: kind.into(),
        level: 0.5,
        step: 0.002,
        cut: false,
        plane: None,
        face_level: None,
        persp: SWIM_PERSP,
        level2: None,
        slice: None,
        a3: 1.0,
        alphas: None,
        win: None,
        air: 0.0,
        mm_per_unit: 0.0,
        hu_span: 0.0,
    };
    let at = |p: V3| js_hypot(&[p[0] * 32.0 - 16.0, p[1] * 32.0 - 16.0, p[2] * 32.0 - 16.0]);
    let a = cam_matrix(&g, cam).unwrap();
    let hit = pick_point(&vol, g.dims, &a, 0.0, 0.0, &opt("surface")).unwrap();
    assert!(
        (at(hit) - 12.0).abs() < 1.0,
        "the outer shell first: {}",
        at(hit)
    );
    // the whole scan is in sight: the box corners are inside the view
    for c in [
        [0.0, 0.0, 0.0],
        [1.0, 1.0, 1.0],
        [1.0, 0.0, 1.0],
        [0.0, 1.0, 0.0],
    ] {
        let p = sub(tex_to_patient(&g, c), cam.pos);
        let r = view_rotation(cam.yaw, cam.pitch);
        let (x, y, z) = (dot(p, r[0]), dot(p, r[1]), -dot(p, r[2]));
        assert!(
            z > 0.0 && x.abs() / z < SWIM_PERSP && y.abs() / z < SWIM_PERSP,
            "{c:?}"
        );
    }
    // swim forward into the shell's wall: the eye is in tissue and sees the inner wall on the far side
    let mut c2 = cam;
    let d0 = len(sub(cam.pos, g.center)) / g.radius;
    c2 = cam_move(&g, c2, 0.0, 0.0, d0 - 9.0 / (g.radius / 1.0));
    assert!(cam_inside(&g, c2));
    let a2 = cam_matrix(&g, c2).unwrap();
    let e = apply4(&inv_affine(&g.m).unwrap(), c2.pos, 1.0);
    assert!((at(e) - 9.0).abs() < 1.0, "eye in the wall: {}", at(e));
    let hit2 = pick_point(&vol, g.dims, &a2, 0.0, 0.0, &opt("surface")).unwrap();
    assert!(
        at(hit2) < 7.0 && len(sub(hit2, e)) * 32.0 > 10.0,
        "the far inner wall, not the wall it is in"
    );
    // see-through: the first boundary along the ray, here leaving the wall the eye is in
    let hit3 = pick_point(&vol, g.dims, &a2, 0.0, 0.0, &opt("glass")).unwrap();
    assert!((at(hit3) - 6.0).abs() < 1.0, "{}", at(hit3));
    // never lost: the eye stays within CAM_FAR of a point that stays near the scan
    let far = cam_move(&g, cam, 0.0, 0.0, -100.0);
    assert!((far.dist - CAM_FAR * g.radius).abs() < 1e-9);
    let side = cam_move(&g, cam, 100.0, 0.0, 0.0);
    assert!((len(sub(side.target, g.center)) - CAM_TARGET_REACH * g.radius).abs() < 1e-9);
    // a turn goes around the point ahead: same distance to it, the pitch clamped
    let t = cam_turn(c2, 0.3, 9.0);
    assert_eq!(t.target, c2.target);
    assert!((len(sub(t.pos, t.target)) - c2.dist).abs() < 1e-9);
    assert_eq!(t.pitch, CAM_PITCH_MAX); // straight down from above at most
                                        // swimming on past the point ahead moves it along: the eye goes straight on, as far as asked
    let s1 = cam_move(&g, c2, 0.0, 0.0, 0.5);
    let r = view_rotation(c2.yaw, c2.pitch);
    assert!((dot(sub(c2.pos, s1.pos), r[2]) - 0.5 * g.radius).abs() < 1e-9);
    assert!((s1.dist - CAM_NEAR * g.radius).abs() < 1e-9);
}

#[test]
fn slice_map_finds_the_pixel_under_a_texture_point() {
    let (st, g, _) = ball();
    // slice 10: pixel (c, r) at ipp + c X + r Y; its centre must map to ((c + 0.5) / cols, (r + 0.5) / rows)
    let ipp = slice_pos(&st, 10);
    let m = slice_map(
        &g,
        ipp,
        st.x,
        st.y,
        st.dc,
        st.dr,
        st.cols as f64,
        st.rows as f64,
    );
    let mi = inv_affine(&g.m).unwrap();
    for (c, r) in [(0.0, 0.0), (5.0, 17.0), (31.0, 31.0)] {
        let p = apply4(
            &mi,
            add(add(ipp, scale(st.x, c * st.dc)), scale(st.y, r * st.dr)),
            1.0,
        );
        let u = m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3];
        let v = m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7];
        assert!(
            (u - (c + 0.5) / 32.0).abs() < 1e-9 && (v - (r + 0.5) / 32.0).abs() < 1e-9,
            "{c} {r}: {u} {v}"
        );
    }
}

#[test]
fn see_through_layers() {
    let ct = see_through(true, 0.0);
    assert_eq!(ct.look.kind, "glass");
    assert_eq!(ct.levels.len(), 2);
    assert!(ct.levels[0] < ct.levels[1]);
    assert_eq!(see_through(false, 90.0).levels, vec![90.0 / 255.0]);
    assert_eq!(glass_alpha(0.16, 0.5), 0.16);
    assert!(glass_alpha(0.5, 1.0) <= 0.95 && glass_alpha(0.5, 0.0) < 0.1);
}

#[test]
fn the_cut_takes_the_eyes_side() {
    let (st, g, _) = ball();
    let pos = slice_pos(&st, 16);
    let mi = inv_affine(&g.m).unwrap();
    for z in [5.0, 28.0] {
        let eye = [10.0, 10.0, z];
        let pl = slice_plane_eye(&g, pos, st.nrm, eye);
        let e = apply4(&mi, eye, 1.0);
        assert!(dot(pl.n, e) > pl.c, "the eye's side is the side that goes");
        let on = apply4(&mi, pos, 1.0);
        assert!((dot(pl.n, on) - pl.c).abs() < 1e-9);
    }
}

#[test]
fn a_tap_on_an_opaque_slice_image_is_on_the_slice() {
    let (st, g, vol) = ball();
    let cam = cam_default(&g, DEFAULT_VIEW);
    let a = cam_matrix(&g, cam).unwrap();
    let pos = slice_pos(&st, 16);
    let plane = slice_plane_eye(&g, pos, st.nrm, cam.pos);
    let map = slice_map(&g, pos, st.x, st.y, st.dc, st.dr, 32.0, 32.0);
    let mut opt = PickOpt {
        kind: "glass".into(),
        level: 0.5,
        step: 0.002,
        cut: false,
        plane: None,
        face_level: None,
        persp: SWIM_PERSP,
        level2: None,
        slice: Some(SliceLayer {
            plane,
            map,
            alpha: 1.0,
        }),
        a3: 1.0,
        alphas: None,
        win: None,
        air: 0.0,
        mm_per_unit: 0.0,
        hu_span: 0.0,
    };
    let mi = inv_affine(&g.m).unwrap();
    let on_slice = |q: V3| (dot(plane.n, q) - plane.c).abs() < 1e-9;
    assert!(pick_point(
        &vol,
        g.dims,
        &a,
        0.0,
        0.0,
        &PickOpt {
            slice: None,
            a3: 1.0,
            alphas: None,
            win: None,
            air: 0.0,
            mm_per_unit: 0.0,
            hu_span: 0.0,
            ..opt.clone()
        }
    )
    .is_some());
    // a ray to a corner of the slice image, past the ball: only the slice is there, the tap is on it
    let corner = apply4(
        &mi,
        add(add(pos, scale(st.x, 2.0 * st.dc)), scale(st.y, 2.0 * st.dr)),
        1.0,
    );
    let vq = apply4(&inv_affine(&a).unwrap(), corner, 1.0);
    let (sx, sy) = (vq[0] / -vq[2] / SWIM_PERSP, vq[1] / -vq[2] / SWIM_PERSP);
    let hit = pick_point(&vol, g.dims, &a, sx, sy, &opt).unwrap();
    assert!(on_slice(hit), "{hit:?}");
    let pick = slice_pick(
        &[Some(st.clone())],
        0,
        tex_to_patient(&g, hit),
        None,
        0.0,
        None,
    )
    .unwrap();
    assert_eq!(pick.i, 16);
    // a faint slice hides nothing: the 3D's own layer
    opt.slice = Some(SliceLayer {
        plane,
        map,
        alpha: 0.3,
    });
    let c = apply4(&mi, g.center, 1.0);
    let hit2 = pick_point(&vol, g.dims, &a, 0.0, 0.0, &opt).unwrap();
    assert!(
        !on_slice(hit2) && len(sub(hit2, c)) * 32.0 > 11.0,
        "the outer shell, in front of the slice"
    );
}

#[test]
fn swimming_on_at_the_reach_limit_stops_and_never_slides() {
    let (_, g, _) = ball();
    let mut c = cam_move(&g, cam_default(&g, DEFAULT_VIEW), 1.0, 0.0, 0.0);
    let r = view_rotation(c.yaw, c.pitch);
    let start = c.pos;
    for _ in 0..200 {
        c = cam_move(&g, c, 0.0, 0.0, 0.05);
        assert!(len(sub(c.target, g.center)) <= CAM_TARGET_REACH * g.radius + 1e-9);
    }
    let moved = sub(c.pos, start);
    assert!(
        dot(moved, r[0]).abs() < 1e-6 && dot(moved, r[1]).abs() < 1e-6,
        "no sideways slide: {moved:?}"
    );
}

#[test]
fn two_images_per_position_keep_their_kind() {
    // b0 at 0..4, b1000 at 5..9: one position each, twice
    let st0 = even(10);
    let ipps: Vec<Option<V3>> = (0..10)
        .map(|i| Some([0.0, 0.0, (i % 5) as f64 * 2.0]))
        .collect();
    let st = with_positions(&st0, &ipps).unwrap();
    assert_eq!(
        st.used.as_ref().unwrap(),
        &vec![1, 1, 1, 1, 1, 0, 0, 0, 0, 0]
    );
    let stacks = [Some(st)];
    // viewing b1000 at 4 mm (index 7): a tap at 6 mm goes to b1000 at 6 mm (index 8), not b0 (index 3)
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 6.0], None, 0.0, Some(7)),
        Some(Pick { s: 0, i: 8 })
    );
    // a tap on the shown image itself stays on it
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 4.0], None, 0.0, Some(7)),
        Some(Pick { s: 0, i: 7 })
    );
    // viewing b0: b0
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 6.0], None, 0.0, Some(2)),
        Some(Pick { s: 0, i: 3 })
    );
}

#[test]
fn a_missing_image_does_not_change_the_kind() {
    // stored kind after kind, b0 of 4 mm missing: b0 at 0, 2, 6, 8 (0..3), b1000 at 0..8 (4..8)
    let zs = [0.0, 2.0, 6.0, 8.0, 0.0, 2.0, 4.0, 6.0, 8.0];
    let ipps: Vec<Option<V3>> = zs.iter().map(|&z| Some([0.0, 0.0, z])).collect();
    let st = with_positions(&even(zs.len()), &ipps).unwrap();
    let stacks = [Some(st)];
    // viewing b1000 at 4 mm, the only image there: a tap at 6 mm is b1000 (index 7), not b0 (index 2)
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 6.0], None, 0.0, Some(6)),
        Some(Pick { s: 0, i: 7 })
    );
    // stored interleaved (b0, b1000 at each position): the kind is the place at the position
    let zs = [0.0, 0.0, 2.0, 2.0, 4.0, 4.0];
    let ipps: Vec<Option<V3>> = zs.iter().map(|&z| Some([0.0, 0.0, z])).collect();
    let stacks = [Some(with_positions(&even(zs.len()), &ipps).unwrap())];
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 4.0], None, 0.0, Some(3)),
        Some(Pick { s: 0, i: 5 })
    );
}

#[test]
fn instance_numbers_tell_which_file_is_missing() {
    // interleaved b0, b1000 at 0, 2, 4, 6 mm; the b0 of 4 mm (instance 5) is missing
    let zs = [0.0, 0.0, 2.0, 2.0, 4.0, 6.0, 6.0];
    let inst = [1.0, 2.0, 3.0, 4.0, 6.0, 7.0, 8.0];
    let ipps: Vec<Option<V3>> = zs.iter().map(|&z| Some([0.0, 0.0, z])).collect();
    let mut st = with_positions(&even(zs.len()), &ipps).unwrap();
    st.inst = Some(inst.iter().map(|&x| Some(x)).collect());
    let stacks = [Some(st.clone())];
    // from the b1000 of 4 mm (index 4, alone at its position): b1000 at 6 mm (index 6), b1000 at 0 mm (index 1)
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 6.0], None, 0.0, Some(4)),
        Some(Pick { s: 0, i: 6 })
    );
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 0.0], None, 0.0, Some(4)),
        Some(Pick { s: 0, i: 1 })
    );
    // from b0 at 2 mm (index 2) a tap at 4 mm, where b0 is missing: b0 of the next position, not the b1000 there
    let p = slice_pick(&stacks, 0, [8.0, 8.0, 4.0], None, 0.0, Some(2)).unwrap();
    assert!(p.i == 2 || p.i == 5, "{p:?}");
    // numbering by twos is no slot count: the file order decides (and a full series keeps its kinds)
    let zs = [0.0, 0.0, 2.0, 2.0, 4.0, 4.0];
    let ipps: Vec<Option<V3>> = zs.iter().map(|&z| Some([0.0, 0.0, z])).collect();
    let mut st = with_positions(&even(zs.len()), &ipps).unwrap();
    st.inst = Some((0..6).map(|i| Some(1.0 + 2.0 * i as f64)).collect());
    let stacks = [Some(st)];
    assert_eq!(
        slice_pick(&stacks, 0, [8.0, 8.0, 4.0], None, 0.0, Some(3)),
        Some(Pick { s: 0, i: 5 })
    );
}

#[test]
fn the_volume_is_one_kind_and_a_lost_file_stays_a_gap() {
    // b0 at 0, 2, 6, 8 mm (the 4 mm one lost), then b1000 at 0..8: the build uses b0 only
    let zs = [0.0, 2.0, 6.0, 8.0, 0.0, 2.0, 4.0, 6.0, 8.0];
    let ipps: Vec<Option<V3>> = zs.iter().map(|&z| Some([0.0, 0.0, z])).collect();
    let st = with_positions(&even(zs.len()), &ipps).unwrap();
    assert_eq!(st.used.as_ref().unwrap(), &vec![1, 1, 1, 1, 0, 0, 0, 0, 0]);
    // one image per position, stored odd then even (acquisition order): one kind, every image used
    let zs = [0.0, 4.0, 8.0, 2.0, 6.0];
    let ipps: Vec<Option<V3>> = zs.iter().map(|&z| Some([0.0, 0.0, z])).collect();
    let st = with_positions(&even(zs.len()), &ipps).unwrap();
    assert_eq!(st.used.as_ref().unwrap(), &vec![1, 1, 1, 1, 1]);
}

#[test]
fn the_fly_through_starts_above_the_head_looking_down_and_ends_below() {
    let (_, g, _) = ball();
    let c = cam_top(&g, None);
    let r = view_rotation(c.yaw, c.pitch);
    // the eye above the top of the scan (z 0..31 mm, LPS z = up), looking straight down, the face up the picture
    assert!(c.pos[2] > 31.0 && c.pos[2] < 31.0 + g.radius, "{:?}", c.pos);
    assert!(r[2][2] > 0.999, "the view's back is up: {:?}", r[2]);
    assert!(
        r[1][1] < -0.999,
        "anterior (LPS -y) up the picture: {:?}",
        r[1]
    );
    assert!(
        r[0][0] < -0.999,
        "the patient's left on the left: {:?}",
        r[0]
    );
    assert!(!cam_below(&g, c));
    // flying forward goes down through the scan, then below it
    let mut k = c;
    let mut steps = 0;
    while !cam_below(&g, k) && steps < 1000 {
        let before = k.pos[2];
        k = cam_move(&g, k, 0.0, 0.0, 0.05);
        assert!(k.pos[2] < before, "each step goes down");
        steps += 1;
    }
    assert!(
        cam_below(&g, k) && steps < 1000,
        "{steps} steps, eye at {:?}",
        k.pos
    );
    // a drag can look straight down too (no jump at the first touch), and no further
    assert_eq!(cam_turn(c, 0.0, 0.0).pitch, CAM_PITCH_MAX);
    assert_eq!(cam_turn(c, 0.0, 0.3).pitch, CAM_PITCH_MAX);
}

#[test]
fn the_fly_through_starts_over_the_point_looked_at() {
    let (_, g, _) = ball();
    // aimed at a point off the middle: the flight starts over it; aimed outside the scan: over its edge
    let mut aim = cam_default(&g, DEFAULT_VIEW);
    aim.target = [5.0, 25.0, 3.0];
    let c = cam_top(&g, Some(aim));
    assert!(
        (c.pos[0] - 5.0).abs() < 1e-9 && (c.pos[1] - 25.0).abs() < 1e-9,
        "{:?}",
        c.pos
    );
    aim.target = [500.0, -500.0, 0.0];
    let c = cam_top(&g, Some(aim));
    let sp = box_span(&g);
    assert!(
        (c.pos[0] - sp[0][1]).abs() < 1e-9 && (c.pos[1] - sp[1][0]).abs() < 1e-9,
        "{:?}",
        c.pos
    );
    aim.target = [f64::NAN, 0.0, 0.0];
    assert_eq!(cam_top(&g, Some(aim)).pos[0], g.center[0]);
}

#[test]
fn a_detail_box_is_sharper_and_reads_only_its_slices() {
    let (st, _, _) = ball();
    let b = Budget {
        max_xy: 8,
        max_z: 8,
    };
    let whole = plan_grid(std::slice::from_ref(&st), b);
    let rg = detail_region(std::slice::from_ref(&st), b, [10.0, 10.0, 10.0]);
    assert_eq!(rg.half, DETAIL_HALF_MIN, "a tiny budget: the smallest box");
    let d = plan_grid_in(std::slice::from_ref(&st), b, Some(&rg)).unwrap();
    assert!(d.voxel < whole.voxel, "{} vs {}", d.voxel, whole.voxel);
    // only the slices that meet the box (z 0..20 of 0..31, a slice's half gap either side)
    let c = choose_slices(&d, &st);
    assert!(
        !c.list.is_empty() && c.list.iter().all(|&i| (i as f64) <= 21.0),
        "{:?}",
        c.list
    );
    // the whole grid still reads the whole stack
    let w = choose_slices(&whole, &st);
    assert!(w.list.contains(&0) && w.list.contains(&31));
    // a box beside the scan: no grid
    let off = Region {
        center: [500.0, 0.0, 0.0],
        half: 10.0,
    };
    assert!(plan_grid_in(std::slice::from_ref(&st), b, Some(&off)).is_none());
    let nan = Region {
        center: [f64::NAN, 0.0, 0.0],
        half: 10.0,
    };
    assert!(plan_grid_in(std::slice::from_ref(&st), b, Some(&nan)).is_none());
}

#[test]
fn instance_numbers_place_a_kind_whose_first_file_is_lost() {
    // b0 then b1000 over 0..8 mm, stored centre out (4, 6, 2, 8, 0), numbered 1..10; b0 at 4 mm (number 1) lost
    let order = [4.0, 6.0, 2.0, 8.0, 0.0];
    let mut zs = Vec::new();
    let mut inst = Vec::new();
    for (k, kind) in [0, 1].iter().enumerate() {
        for (j, z) in order.iter().enumerate() {
            if *kind == 0 && j == 0 {
                continue;
            }
            zs.push(Some(*z));
            inst.push(Some((k * 5 + j + 1) as f64));
        }
    }
    let got = kinds_from(&zs, Some(&inst));
    let want: Vec<Option<(usize, usize)>> =
        (0..9).map(|i| Some((usize::from(i >= 4), 0))).collect();
    assert_eq!(got, want);
    // numbers that do not fit (two of one kind at one position): the positions decide
    let mut bad = inst.clone();
    bad[4] = Some(4.5);
    assert!(kinds_by_number(&zs, Some(&bad), 2, 5, &[]).is_none());
}

#[test]
fn a_new_volume_can_keep_the_eyes_direction_and_aim() {
    let (_, g, _) = ball();
    let c = cam_aim(&g, 1.2, 0.4, Some([3.0, 4.0, 5.0]), None);
    assert_eq!((c.yaw, c.pitch), (1.2, 0.4));
    assert_eq!(c.target, [3.0, 4.0, 5.0]);
    assert!((c.dist - cam_default(&g, DEFAULT_VIEW).dist).abs() < 1e-9);
    assert_eq!(
        cam_aim(&g, f64::NAN, f64::NAN, Some([f64::NAN, 0.0, 0.0]), None).target,
        g.center
    );
    // an eye nearer than the default stays where it was (from inside: nothing new between it and the point)
    let e = cam_aim(&g, 1.2, 0.4, Some([3.0, 4.0, 5.0]), Some([3.0, 4.0, 15.0]));
    assert!((e.dist - 10.0).abs() < 1e-9, "{}", e.dist);
}

#[test]
fn a_plane_beyond_the_box_cuts_nothing() {
    assert!(plane_meets_box(Plane {
        n: [0.0, 0.0, 1.0],
        c: 0.5
    }));
    assert!(plane_meets_box(Plane {
        n: [0.0, 0.0, 1.0],
        c: 1.0
    }));
    assert!(!plane_meets_box(Plane {
        n: [0.0, 0.0, 1.0],
        c: 1.2
    }));
    assert!(!plane_meets_box(Plane {
        n: [0.0, 0.0, -1.0],
        c: 0.3
    }));
    assert!(!plane_meets_box(Plane {
        n: [f64::NAN, 0.0, 0.0],
        c: 0.0
    }));
}

#[test]
fn a_long_press_on_the_slice_turns_the_eye_to_face_it_at_that_point() {
    let (_, g, _) = ball();
    // the pixel's centre: col 0.5, row 0.5 is ipp itself
    let p = slice_point(
        [1.0, 2.0, 3.0],
        [1.0, 0.0, 0.0],
        [0.0, 1.0, 0.0],
        0.5,
        0.25,
        10.5,
        4.5,
    );
    assert_eq!(p, [6.0, 3.0, 3.0]);
    let c0 = cam_default(&g, DEFAULT_VIEW);
    let at = [5.0, -3.0, 2.0];
    // a coronal slice (normal along y): seen from the front, where the eye is now, centred on the point
    let c = cam_face(&g, &c0, at, [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]).unwrap();
    assert!((c.pitch).abs() < 1e-9 && c.target == at, "{c:?}");
    let to = sub(c.pos, at);
    assert!(
        to[1] < 0.0 && to[0].abs() < 1e-9 && to[2].abs() < 1e-9,
        "{c:?}"
    );
    assert!(len(to) <= len(sub(c0.pos, at)) + 1e-9);
    // an axial slice from above: straight down, the picture's up the image's up (anterior, -y)
    let mut above = c0;
    above.pos = [0.0, 0.0, 500.0];
    let c = cam_face(&g, &above, at, [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]).unwrap();
    assert_eq!(c.pitch, CAM_PITCH_MAX);
    let r = view_rotation(c.yaw, c.pitch);
    assert!(r[1][1] < -0.99, "up {:?}", r[1]);
    assert!(c.pos[2] > at[2]);
    // from below the same slice: looks up, still the image's up on top
    above.pos = [0.0, 0.0, -500.0];
    let c = cam_face(&g, &above, at, [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]).unwrap();
    assert_eq!(c.pitch, -CAM_PITCH_MAX);
    assert!(view_rotation(c.yaw, c.pitch)[1][1] < -0.99 && c.pos[2] < at[2]);
    // nothing to face
    assert!(cam_face(&g, &c0, at, [0.0, 0.0, 0.0], [0.0, 1.0, 0.0]).is_none());
    assert!(cam_face(
        &g,
        &c0,
        [f64::NAN, 0.0, 0.0],
        [0.0, 0.0, 1.0],
        [0.0, 1.0, 0.0]
    )
    .is_none());
}

#[test]
fn a_tilted_slice_is_faced_along_its_normal_with_its_up_on_top() {
    let (_, g, _) = ball();
    let at = [5.0, -3.0, 2.0];
    for tdeg in [1.0f64, 5.0, 8.0, 12.0, 25.0, -12.0] {
        let t = tdeg.to_radians();
        let (y, n) = ([0.0, t.cos(), t.sin()], [0.0, -t.sin(), t.cos()]);
        let up = scale(y, -1.0);
        for side in [500.0, -500.0] {
            let mut c0 = cam_default(&g, DEFAULT_VIEW);
            c0.pos = [0.0, 40.0, side];
            let c = cam_face(&g, &c0, at, n, up).unwrap();
            let r = view_rotation(c.yaw, c.pitch);
            assert!(
                dot(r[2], n).abs() > 0.99999,
                "{tdeg} {side}: off the normal {:?}",
                r[2]
            );
            assert!(dot(r[1], up) > 0.99999, "{tdeg} {side}: up {:?}", r[1]);
            // a drag goes on from that pose, a Detail rebuild keeps it
            let d = cam_turn(c, 0.0, 0.01);
            assert!(
                (d.pitch - c.pitch).abs() < 0.0101,
                "{} -> {}",
                c.pitch,
                d.pitch
            );
            let a = cam_aim(&g, c.yaw, c.pitch, Some(at), Some(c.pos));
            assert!((a.pitch - c.pitch).abs() < 1e-12 && (a.yaw - c.yaw).abs() < 1e-12);
        }
    }
}

#[test]
fn a_slice_leaning_sideways_keeps_its_up() {
    let (_, g, _) = ball();
    let at = [5.0, -3.0, 2.0];
    // a near-axial slice leaning about the front-back axis (noise in Image Orientation): the image's up on top
    for ldeg in [0.01f64, 1.0, 10.0] {
        let t = ldeg.to_radians();
        let (x, y) = ([t.cos(), 0.0, t.sin()], [0.0, 1.0, 0.0]);
        let n = cross(x, y);
        let up = scale(y, -1.0);
        let mut c0 = cam_default(&g, DEFAULT_VIEW);
        c0.pos = [0.0, 0.0, 500.0];
        let c = cam_face(&g, &c0, at, n, up).unwrap();
        let r = view_rotation(c.yaw, c.pitch);
        assert!(dot(r[1], up) > 0.99, "{ldeg}: up {:?}", r[1]);
        assert!(
            dot(r[2], n).abs() > (ldeg + 0.5).to_radians().cos(),
            "{ldeg}: {:?}",
            r[2]
        );
    }
    // (a drag past straight down: test/review/opus_d3_r16_turn_past.test.js)
}

#[test]
fn a_flight_reaches_only_a_point_in_the_scan_box() {
    let (_, g, _) = ball();
    assert!(fly_reaches(&g, g.center));
    let sp = box_span(&g);
    assert!(!fly_reaches(&g, [sp[0][1] + 1.0, g.center[1], g.center[2]]));
    assert!(!fly_reaches(&g, [g.center[0], g.center[1], sp[2][0] - 1.0]));
    assert!(!fly_reaches(&g, [f64::NAN, 0.0, 0.0]));
}

#[test]
fn a_volume_too_big_for_the_memory_is_an_answer_not_a_crash() {
    let d = |n| Dims {
        nx: n,
        ny: n,
        nz: n,
    };
    assert!(volume_buffers(d(4)).is_some_and(|v| v.vol.len() == 64 && v.qual == vec![255; 64]));
    assert!(volume_buffers(d(2_000_000)).is_none());
    assert!(volume_buffers(d(usize::MAX / 2)).is_none());
}

#[test]
fn the_scan_is_in_the_picture_or_not() {
    let (_, g, _) = ball();
    let half = view_half(1.3, 1.0);
    let c = cam_default(&g, DEFAULT_VIEW);
    assert!(cam_sees(&g, c, half));
    // from every side, also from below; inside it, looking out
    for (yaw, pitch) in [(0.0, -1.4), (3.0, 0.2), (1.5, 1.4)] {
        let v = cam_default(
            &g,
            View {
                yaw,
                pitch,
                zoom: 1.0,
            },
        );
        assert!(cam_sees(&g, v, half));
        assert!(cam_sees(&g, cam_at(g.center, 0.1, yaw, pitch), half));
        // swum through to the far side: nothing ahead
        let mut k = v;
        for _ in 0..200 {
            k = cam_move(&g, k, 0.0, 0.0, 0.1);
        }
        assert!(!cam_inside(&g, k) && !cam_sees(&g, k, half), "{:?}", k.pos);
        // the same eye turned right round
        let w = view_rotation(yaw, pitch)[2];
        let away = cam_at(
            add(v.pos, scale(w, 10.0)),
            10.0,
            yaw + std::f64::consts::PI,
            -pitch,
        );
        assert!(len(sub(away.pos, v.pos)) < 1e-9 && !cam_sees(&g, away, half));
    }
    // the flight's start sees it, its end does not
    let mut f = cam_top(&g, None);
    assert!(cam_sees(&g, f, half));
    while !cam_below(&g, f) {
        f = cam_move(&g, f, 0.0, 0.0, 0.1);
    }
    assert!(!cam_sees(&g, f, half));
}

#[test]
fn a_distance_nobody_gave_is_a_guess_and_x_ray_views_are_no_stack() {
    let h = |modality: &str, thickness: Option<f64>, z: Option<f64>| Header {
        cols: Some(8.0),
        rows: Some(8.0),
        thickness,
        modality: Some(modality.into()),
        ipp: z.map(|z| vec![Some(0.0), Some(0.0), Some(z)]),
        ..Header::default()
    };
    let st = |m, t, z: bool| {
        let (a, b) = (h(m, t, z.then_some(0.0)), h(m, t, z.then_some(8.0)));
        stack_info(Some(&a), Some(&b), 5, None, None)
    };
    assert_eq!(st("CT", None, false).unwrap().gap_guessed, Some(true));
    assert_eq!(st("CT", Some(3.0), false).unwrap().gap_guessed, None);
    assert_eq!(st("CT", None, true).unwrap().gap_guessed, None);
    // five chest or tooth pictures without positions: views; an angiography that has positions stays what it says
    assert!(st("DX", Some(3.0), false).is_none() && st("CR", None, false).is_none());
    assert!(st("XA", None, true).is_some());
}
