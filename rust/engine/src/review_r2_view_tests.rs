// Review round 2 (Fable; bluetooth_gnss docs/phase3_spec.md "After the review"). Two more inputs
// where the Dart code and the view module differ, found by a second differential fuzz
// (bluetooth_gnss test/review_r2_fuzz_test.dart: 30 seeds x 2500 inputs; everything else it drew -
// 64-bit edges, zero signs, list / map params, caps met by entries that do not count, boundary
// gaps - replays the same in debug and release builds). The files were written by
// bluetooth_gnss test/review_r2_view_test.dart from the Dart code.
use crate::view_replay::replay_file;

fn replay(name: &str) {
	let p = std::path::PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/view")).join(format!("{name}.ndjson.gz"));
	if let Err(e) = replay_file(&p) {
		panic!("{name}: Dart gave another view state:\n{e}");
	}
}

/// R2-V1: dart_int_parse (and the hold speed's double parse) trim with str::trim(), Unicode's
/// White_Space. Dart's int.tryParse / double.tryParse trim Dart's whitespace list, which also has
/// U+FEFF (the byte order mark). "<BOM>4" as a fix quality is 4 in Dart and unknown here; a hold
/// speed "<BOM>5" is 5 in Dart and 1 ("held", speed unknown) here.
#[test]
fn r2_v1_a_number_text_behind_a_byte_order_mark_is_its_number() {
	replay("r2_1_bom_blank");
}

/// R2-V2: fix_index lowers a fix type's name with str::to_lowercase (full case mapping: U+0130
/// becomes "i" + U+0307); Dart's String.toLowerCase gives "i". "\u{130}nvalid" is fix 0 in Dart.
#[test]
fn r2_v2_a_fix_name_is_lowered_as_dart_lowers_it() {
	replay("r2_2_fix_name_dotted_i");
}
