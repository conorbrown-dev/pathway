fn add_points(current: u8, earned: u8) -> u8 {
    current.saturating_add(earned)
}

fn midpoint(a: u8, b: u8) -> u8 {
    // Widen to u16 first: the sum of two u8 values always fits in a u16.
    ((a as u16 + b as u16) / 2) as u8
}

fn average_cents(total_cents: u64, count: u32) -> f64 {
    total_cents as f64 / count as f64
}

fn next_tick(tick: u16) -> u16 {
    tick.wrapping_add(1)
}
