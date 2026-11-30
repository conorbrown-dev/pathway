use std::collections::HashMap;

fn char_count(text: &str) -> usize {
    let mut count = 0;
    for _ in text.chars() {
        count += 1;
    }
    count
}

fn initials(name: &str) -> String {
    let mut result = String::new();
    for word in name.split_whitespace() {
        let first = word.chars().next().unwrap();
        result.extend(first.to_uppercase());
    }
    result
}

fn word_frequencies(text: &str) -> Vec<(String, usize)> {
    // A HashMap has no order, so collect the words and sort them before returning.
    let mut counts: HashMap<String, usize> = HashMap::new();
    for raw in text.split_whitespace() {
        let word = raw.trim_matches(['.', ',', '!', '?', ';', ':']).to_lowercase();
        if !word.is_empty() {
            *counts.entry(word).or_insert(0) += 1;
        }
    }
    let mut words: Vec<String> = Vec::new();
    for word in counts.keys() {
        words.push(word.clone());
    }
    words.sort();
    let mut pairs = Vec::new();
    for word in words {
        let count = counts[&word];
        pairs.push((word, count));
    }
    pairs
}
