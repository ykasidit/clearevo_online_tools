# py_rules

The person's own rules as a pure Python function, for the app and the page alike:

```python
def rule(state, now):
    """The heater off under 20 %, on again from 40 %."""
    if now["soc"] < 20:
        return {**state, "heater": False}
    if now["soc"] >= 40:
        return {**state, "heater": True}
    return state
```

`new_state = rule(state, measurements)`: two dicts in, one out. The state holds what the rule wants switched and what it
wants to remember. The caller keeps it and does the switching. The function reaches no file, no network, no clock (the
time is a measurement) and no chance, and cannot sleep, so a rule is tried on recorded readings before it switches anything.

`examples/one.rs` runs one rule from a file. Run by [Monty](https://github.com/pydantic/monty) (Rust, MIT), a subset of Python made for running code safely: no CPython,
no pip packages. It is a beta: the version is pinned and `tests/rules.rs` holds what is relied on.

A trial, not wired to anything. Known:

- A loop without an end is stopped after 200 ms, endless recursion too. One long sum (`10 ** (10 ** 9)`) is not: it does
  not look at the clock. Memory is not limited either. So the app has to run the rules in a process of their own, the
  page in a worker, and end that when no answer comes.
- Size (release, one rule): 8.9 MB for 64-bit ARM, 6.8 MB for 32-bit, 9.4 MB for the browser; 4.0, 3.8 and 3.2 MB packed.
- On a PC a rule is read in 0.1 ms and run in under 0.01 ms. Not measured on a phone.
- A new state holds at most 10,000 values.
- An error is Python's own text, with the line; only the stop after 200 ms names none.

`cargo test --release` (the first build takes minutes). Copyright (C) 2026 Kasidit Yusuf, GPL v2 or later.
