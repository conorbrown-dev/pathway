fn add_points(current: u8, earned: u8) -> u8 {
    current.saturating_add(earned)
}

fn checked_total(subtotal: u32, tax: u32, shipping: u32) -> Option<u32> {
    let first_two = subtotal.checked_add(tax)?;
    first_two.checked_add(shipping)
}

fn to_byte(value: i32) -> Option<u8> {
    u8::try_from(value).ok()
}

fn next_tick(tick: u16) -> u16 {
    tick.wrapping_add(1)
}
