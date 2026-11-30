fn find_setting(config: &str, key: &str) -> Option<String> {
    for line in config.lines() {
        let line = line.trim();
        if line.starts_with('#') {
            continue;
        }
        let Some((name, value)) = line.split_once('=') else { continue };
        if name.trim() == key {
            return Some(value.trim().to_string());
        }
    }
    None
}

fn port(config: &str) -> Result<u16, String> {
    let raw = find_setting(config, "port").ok_or(String::from("missing port"))?;
    match raw.parse::<u16>() {
        Ok(number) => Ok(number),
        Err(_) => Err(format!("invalid port: {raw}")),
    }
}

fn parse_all(inputs: &[&str]) -> Result<Vec<i32>, String> {
    let mut numbers = Vec::new();
    for input in inputs {
        let trimmed = input.trim();
        match trimmed.parse::<i32>() {
            Ok(n) => numbers.push(n),
            Err(_) => return Err(format!("bad number: {trimmed}")),
        }
    }
    Ok(numbers)
}
