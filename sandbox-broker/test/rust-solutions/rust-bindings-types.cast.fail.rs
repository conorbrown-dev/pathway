fn add_points(current: u8, earned: u8) -> u8 {
    current.saturating_add(earned)
}

// Adding in u8 overflows (and panics in a debug build) before the division happens.
fn midpoint(a: u8, b: u8) -> u8 {
    (a + b) / 2
}

fn average_cents(total_cents: u64, count: u32) -> f64 {
    total_cents as f64 / count as f64
}

fn next_tick(tick: u16) -> u16 {
    tick.wrapping_add(1)
}
