// Review of batray_merge phase 2 (the engine crate). FAILS on bf260d4.
//
// P2-6. lib.rs is a NEW crate root and opens with #![allow(warnings)]. The app's house rule:
// "No new #![allow(warnings)]; new Rust code is clippy-clean." The moved parsers had it in their
// old crate; here it also silences every warning of code still to come in this crate (the
// phase 3 view-state builders), and with it rustc's unused-result and unreachable-pattern
// lints. Suggested: allow per moved module (#[allow(warnings)] on each `mod`), none crate-wide.
#[test]
fn p2_6_no_crate_wide_allow_warnings_in_the_new_crate() {
	let lib = include_str!("../src/lib.rs");
	let hit: Vec<&str> = lib.lines().filter(|l| l.trim_start().starts_with("#![allow(warnings)]")).collect();
	assert!(hit.is_empty(), "crate-wide: {hit:?}");
}
