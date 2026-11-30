use std::collections::BTreeMap;

// len() counts UTF-8 bytes, so "héllo" reports 6.
fn char_count(text: &str) -> usize {
    text.len()
}

fn initials(name: &str) -> String {
    let mut result = String::new();
    for word in name.split_whitespace() {
        if let Some(first) = word.chars().next() {
            for upper in first.to_uppercase() {
                result.push(upper);
            }
        }
    }
    result
}

fn word_frequencies(text: &str) -> Vec<(String, usize)> {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for raw in text.split_whitespace() {
        let word = raw.trim_matches(['.', ',', '!', '?', ';', ':']).to_lowercase();
        if !word.is_empty() {
            *counts.entry(word).or_insert(0) += 1;
        }
    }
    let mut pairs = Vec::new();
    for (word, count) in counts {
        pairs.push((word, count));
    }
    pairs
}
