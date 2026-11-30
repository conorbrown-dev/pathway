fn add_points(current: u8, earned: u8) -> u8 {
    let sum = current as u16 + earned as u16;
    if sum > 255 { 255 } else { sum as u8 }
}

fn midpoint(a: u8, b: u8) -> u8 {
    let low = if a < b { a } else { b };
    let high = if a < b { b } else { a };
    low + (high - low) / 2
}

fn average_cents(total_cents: u64, count: u32) -> f64 {
    (total_cents as f64) / (count as f64)
}

fn next_tick(tick: u16) -> u16 {
    if tick == u16::MAX { 0 } else { tick + 1 }
}
