//! One rule from a file, once, in a process of its own: `one rule.py '{"state":1}' '{"soc":50}'`
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let src = std::fs::read_to_string(&a[1]).expect("a rule");
    let j = |i: usize| serde_json::from_str(a.get(i).map_or("{}", |s| s)).expect("JSON");
    let t = std::time::Instant::now();
    let r = py_rules::read(&src).and_then(|mut r| py_rules::run(&mut r, &j(2), &j(3)));
    println!(
        "{} ms: {}",
        t.elapsed().as_millis(),
        r.map_or_else(|e| e, |v| v.to_string())
            .chars()
            .take(200)
            .collect::<String>()
    );
}
