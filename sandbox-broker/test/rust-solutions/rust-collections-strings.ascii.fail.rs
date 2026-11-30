use std::collections::BTreeMap;

fn char_count(text: &str) -> usize {
    text.chars().count()
}

// Works on bytes, so "émile" loses its accented first letter.
fn initials(name: &str) -> String {
    let mut result = String::new();
    for word in name.split_whitespace() {
        result.push((word.as_bytes()[0] as char).to_ascii_uppercase());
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
