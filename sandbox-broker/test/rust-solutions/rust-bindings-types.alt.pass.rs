fn add_points(current: u8, earned: u8) -> u8 {
    let sum = current as u16 + earned as u16;
    if sum > 255 { 255 } else { sum as u8 }
}

fn checked_total(subtotal: u32, tax: u32, shipping: u32) -> Option<u32> {
    let sum = subtotal as u64 + tax as u64 + shipping as u64;
    if sum > u32::MAX as u64 { None } else { Some(sum as u32) }
}

fn to_byte(value: i32) -> Option<u8> {
    if (0..=255).contains(&value) { Some(value as u8) } else { None }
}

fn next_tick(tick: u16) -> u16 {
    if tick == u16::MAX { 0 } else { tick + 1 }
}
