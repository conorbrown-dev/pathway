fn add_points(current: u8, earned: u8) -> u8 {
    current.saturating_add(earned)
}

fn midpoint(a: u8, b: u8) -> u8 {
    ((a as u16 + b as u16) / 2) as u8
}

// Integer division drops the fraction: 1 / 2 is 0, not 0.5.
fn average_cents(total_cents: u64, count: u32) -> f64 {
    (total_cents / count as u64) as f64
}

fn next_tick(tick: u16) -> u16 {
    tick.wrapping_add(1)
}
