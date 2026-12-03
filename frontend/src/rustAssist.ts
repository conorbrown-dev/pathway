// Editor help for the Rust exercises: completions, hovers and parameter hints that work in the
// browser, with no language server. It reads the learner's own file for its functions, types,
// methods and variables, and adds the keywords, macros and standard-library items the course uses.
// Everything here is plain data so it can be unit tested without Monaco; rustMonaco.ts plugs it in.

export type RustSymbolKind =
  | "function"
  | "method"
  | "struct"
  | "enum"
  | "trait"
  | "type"
  | "const"
  | "variable"
  | "field"
  | "variant";

export type RustSymbol = {
  name: string;
  kind: RustSymbolKind;
  /** A one-line signature, like `fn midpoint(a: i32, b: i32) -> i32`. */
  detail: string;
  /** The `///` doc comment above the item, if any. */
  doc?: string;
  /** 1-based line the item is declared on. */
  line: number;
  /** Parameter list of a function or method, `self` left out. */
  params?: string[];
  /** The type a method, associated function, field or variant belongs to. */
  owner?: string;
  /** True for `fn` items inside an impl whose first parameter is a form of `self`. */
  takesSelf?: boolean;
};

export type RustCompletionKind = RustSymbolKind | "keyword" | "snippet" | "macro" | "module";

export type RustCompletion = {
  label: string;
  kind: RustCompletionKind;
  /** Text to insert; a snippet when `snippet` is true (`${1:name}` placeholders). */
  insertText: string;
  snippet: boolean;
  detail: string;
  documentation?: string;
  /** Lower sorts first. */
  rank: number;
};

export type RustSignature = {
  label: string;
  params: string[];
  activeParam: number;
  doc?: string;
};

// ---------------------------------------------------------------- reading the learner's file

/** Blanks out comments (except doc comments, which we read separately), strings and chars,
 * keeping line breaks and lengths so offsets and line numbers still match the original. */
export function maskRustSource(code: string): string {
  let out = "";
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (c === "/" && next === "/") {
      const end = code.indexOf("\n", i);
      const stop = end === -1 ? code.length : end;
      out += " ".repeat(stop - i);
      i = stop;
    } else if (c === "/" && next === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < code.length && depth > 0) {
        if (code[j] === "/" && code[j + 1] === "*") { depth++; j += 2; }
        else if (code[j] === "*" && code[j + 1] === "/") { depth--; j += 2; }
        else j++;
      }
      out += code.slice(i, j).replace(/[^\n]/g, " ");
      i = j;
    } else if (c === '"' || (c === "r" && (next === '"' || next === "#") && !/\w/.test(code[i - 1] ?? ""))) {
      // "..." or r"..." / r#"..."#
      let j = i;
      let hashes = 0;
      if (c === "r") {
        j++;
        while (code[j] === "#") { hashes++; j++; }
        if (code[j] !== '"') { out += c; i++; continue; }
      }
      j++;
      const closing = '"' + "#".repeat(hashes);
      while (j < code.length) {
        if (hashes === 0 && code[j] === "\\") { j += 2; continue; }
        if (code.startsWith(closing, j)) { j += closing.length; break; }
        j++;
      }
      out += code.slice(i, j).replace(/[^\n]/g, " ");
      i = j;
    } else if (c === "'" && /^'(\\.|[^\\'\n])'/.test(code.slice(i, i + 4)) ) {
      const m = /^'(\\.|[^\\'\n])'/.exec(code.slice(i, i + 4))!;
      out += " ".repeat(m[0].length);
      i += m[0].length;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length;

/** Index of the bracket that closes the one at `open`, or -1. */
function matching(text: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]", "<": ">" };
  const close = pairs[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === text[open]) depth++;
    else if (text[i] === close) {
      // `->` is not a closing angle bracket.
      if (close === ">" && text[i - 1] === "-") continue;
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Splits `a: i32, b: Vec<(u8, u8)>` on top-level commas. */
export function splitTopLevel(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if ("([{<".includes(c)) depth++;
    else if (")]}".includes(c) || (c === ">" && list[i - 1] !== "-")) depth--;
    if (c === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += c;
  }
  parts.push(current);
  return parts.map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
}

function docAbove(lines: string[], line: number): string | undefined {
  const doc: string[] = [];
  for (let i = line - 2; i >= 0; i--) {
    const text = lines[i].trim();
    if (text.startsWith("///")) doc.unshift(text.replace(/^\/\/\/ ?/, ""));
    else if (text.startsWith("#[")) continue;
    else break;
  }
  return doc.length ? doc.join("\n") : undefined;
}

const isSelfParam = (param: string) => /^(&\s*('\w+\s+)?(mut\s+)?)?(mut\s+)?self\b/.test(param);

/** The functions, types, methods, fields, variants and variables declared in a Rust file. */
export function rustSymbols(code: string): RustSymbol[] {
  const masked = maskRustSource(code);
  const lines = code.split("\n");
  const symbols: RustSymbol[] = [];

  // impl and trait blocks, so methods know which type they belong to.
  const blocks: { owner: string; start: number; end: number }[] = [];
  for (const match of masked.matchAll(/\b(impl|trait)\b/g)) {
    const brace = masked.indexOf("{", match.index);
    const semicolon = masked.indexOf(";", match.index);
    if (brace === -1 || (semicolon !== -1 && semicolon < brace)) continue;
    const header = masked.slice(match.index + match[0].length, brace).replace(/\bwhere\b[\s\S]*$/, "");
    let owner: string | undefined;
    if (match[1] === "trait") owner = /^\s*(\w+)/.exec(header)?.[1];
    else {
      // `impl<T> Trait for Type<T>` belongs to Type; `impl Type` to Type.
      const target = /\bfor\s+([\w:]+)/.exec(header)?.[1] ?? /^\s*(?:<[^{]*?>\s*)?([\w:]+)/.exec(header)?.[1];
      owner = target?.split("::").at(-1);
    }
    const end = matching(masked, brace);
    if (owner && end !== -1) blocks.push({ owner, start: brace, end });
  }
  const ownerAt = (offset: number) =>
    blocks.filter((block) => block.start < offset && offset < block.end).sort((a, b) => b.start - a.start)[0]?.owner;

  for (const match of masked.matchAll(/\bfn\s+(\w+)\s*(<)?/g)) {
    const name = match[1];
    let cursor = match.index + match[0].length;
    if (match[2]) {
      const close = matching(masked, cursor - 1);
      if (close === -1) continue;
      cursor = close + 1;
    }
    const open = masked.indexOf("(", cursor - 1);
    if (open === -1) continue;
    const close = matching(masked, open);
    if (close === -1) continue;
    const params = splitTopLevel(code.slice(open + 1, close));
    const tail = /^\s*(->\s*[^{;]*?)?\s*(where\b[^{;]*)?[{;]/.exec(masked.slice(close + 1));
    const returns = tail?.[1]?.replace(/\s+/g, " ").trim();
    const owner = ownerAt(match.index);
    const takesSelf = params.length > 0 && isSelfParam(params[0]);
    const line = lineAt(masked, match.index);
    const head = code.slice(match.index, open).replace(/\s+/g, " ").trim();
    symbols.push({
      name,
      kind: owner ? "method" : "function",
      detail: `${head}(${params.join(", ")})${returns ? ` ${returns}` : ""}`,
      doc: docAbove(lines, line),
      line,
      params: takesSelf ? params.slice(1) : params,
      owner,
      takesSelf: owner ? takesSelf : undefined,
    });
  }

  for (const match of masked.matchAll(/\b(struct|enum|trait|type|union)\s+(\w+)/g)) {
    const keyword = match[1];
    const name = match[2];
    const line = lineAt(masked, match.index);
    const kind: RustSymbolKind = keyword === "enum" ? "enum" : keyword === "trait" ? "trait" : keyword === "type" ? "type" : "struct";
    const lineText = lines[line - 1].trim().replace(/\s*\{.*$/, "").replace(/;$/, "");
    symbols.push({ name, kind, detail: lineText, doc: docAbove(lines, line), line });
    if (keyword !== "struct" && keyword !== "enum") continue;
    const after = match.index + match[0].length;
    const brace = masked.indexOf("{", after);
    const stop = /[;(]/.exec(masked.slice(after))?.index;
    if (brace === -1 || (stop !== undefined && after + stop < brace)) continue;
    const end = matching(masked, brace);
    if (end === -1) continue;
    let searchFrom = brace + 1;
    for (const part of splitTopLevel(masked.slice(brace + 1, end))) {
      const first = /\w+/.exec(part.replace(/^#\[[^\]]*\]\s*/, "").replace(/^pub(?:\([^)]*\))?\s+/, ""))?.[0] ?? "";
      const found = first ? new RegExp(`\\b${first}\\b`).exec(masked.slice(searchFrom, end)) : null;
      const offset = found ? searchFrom + found.index : -1;
      if (offset !== -1) searchFrom = offset + first.length;
      const partLine = offset === -1 ? line : lineAt(masked, offset);
      const originalLine = lines[partLine - 1]?.trim() ?? part;
      if (keyword === "struct") {
        const field = /^(?:pub(?:\([^)]*\))?\s+)?(\w+)\s*:\s*(.+)$/.exec(part);
        if (field) symbols.push({ name: field[1], kind: "field", detail: `${field[1]}: ${field[2]}`, owner: name, line: partLine, doc: docAbove(lines, partLine) });
      } else {
        const variant = /^(\w+)/.exec(part.replace(/^#\[[^\]]*\]\s*/, ""));
        if (variant) symbols.push({ name: variant[1], kind: "variant", detail: `${name}::${originalLine.replace(/,$/, "")}`, owner: name, line: partLine, doc: docAbove(lines, partLine) });
      }
    }
  }

  for (const match of masked.matchAll(/\b(const|static)\s+(?:mut\s+)?([A-Z_][A-Z0-9_]*)\s*:\s*([^=;]+)/g)) {
    const line = lineAt(masked, match.index);
    symbols.push({ name: match[2], kind: "const", detail: `${match[1]} ${match[2]}: ${match[3].trim()}`, line, doc: docAbove(lines, line) });
  }

  // Variables: `let`, `for x in`, `if let Some(x)` / `while let`, closure parameters are skipped.
  for (const match of masked.matchAll(/\blet\s+(?:mut\s+)?(\w+)\s*(?::\s*([^=;]+?))?\s*(?:=|;)/g)) {
    if (match[1] === "_") continue;
    symbols.push({ name: match[1], kind: "variable", detail: `let ${match[1]}${match[2] ? `: ${match[2].trim()}` : ""}`, line: lineAt(masked, match.index) });
  }
  for (const match of masked.matchAll(/\bfor\s+(?:\(([^)]*)\)|(\w+))\s+in\b/g)) {
    const names = (match[1] ?? match[2]).split(",").map((name) => name.trim().replace(/^mut\s+/, "")).filter((name) => /^\w+$/.test(name) && name !== "_");
    for (const name of names) symbols.push({ name, kind: "variable", detail: `loop variable ${name}`, line: lineAt(masked, match.index) });
  }
  // Function parameters are variables inside that function.
  for (const fn of symbols.filter((symbol) => symbol.kind === "function" || symbol.kind === "method")) {
    for (const param of fn.params ?? []) {
      const name = /^(?:mut\s+)?(\w+)\s*:/.exec(param)?.[1];
      if (name && name !== "_") symbols.push({ name, kind: "variable", detail: `${param} (parameter of ${fn.name})`, line: fn.line });
    }
  }
  return symbols;
}

// ---------------------------------------------------------------- what the course uses from std

type StdItem = { label: string; insert?: string; detail: string; doc: string };

const keywords = [
  "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern", "false", "fn",
  "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return", "self", "Self",
  "static", "struct", "super", "trait", "true", "type", "unsafe", "use", "where", "while",
];

const snippets: StdItem[] = [
  { label: "fn", insert: "fn ${1:name}(${2}) -> ${3:()} {\n\t$0\n}", detail: "function", doc: "Declare a function." },
  { label: "pub fn", insert: "pub fn ${1:name}(${2}) -> ${3:()} {\n\t$0\n}", detail: "public function", doc: "Declare a function other modules can call." },
  { label: "struct", insert: "struct ${1:Name} {\n\t${2:field}: ${3:Type},\n}", detail: "struct", doc: "Declare a struct with named fields." },
  { label: "enum", insert: "enum ${1:Name} {\n\t${2:Variant},\n}", detail: "enum", doc: "Declare an enum." },
  { label: "impl", insert: "impl ${1:Type} {\n\t$0\n}", detail: "impl block", doc: "Add methods to a type." },
  { label: "impl trait", insert: "impl ${1:Trait} for ${2:Type} {\n\t$0\n}", detail: "trait impl", doc: "Implement a trait for a type." },
  { label: "match", insert: "match ${1:value} {\n\t${2:pattern} => ${3:result},\n\t_ => ${4:other},\n}", detail: "match expression", doc: "Branch on the shape of a value. Every case must be covered; `_` catches the rest." },
  { label: "if let", insert: "if let ${1:Some(value)} = ${2:option} {\n\t$0\n}", detail: "if let", doc: "Run a block only when a value matches one pattern." },
  { label: "let else", insert: "let ${1:Some(value)} = ${2:option} else {\n\t${3:return};\n};", detail: "let … else", doc: "Bind a pattern or leave the function early." },
  { label: "while let", insert: "while let ${1:Some(item)} = ${2:iter.next()} {\n\t$0\n}", detail: "while let", doc: "Loop for as long as a value keeps matching a pattern." },
  { label: "for", insert: "for ${1:item} in ${2:items} {\n\t$0\n}", detail: "for loop", doc: "Loop over anything that can be turned into an iterator." },
  { label: "for range", insert: "for ${1:i} in ${2:0}..${3:n} {\n\t$0\n}", detail: "for i in 0..n", doc: "Loop over a range. `0..n` stops before n; `0..=n` includes n." },
  { label: "loop", insert: "loop {\n\t$0\n}", detail: "loop", doc: "Loop until a `break`." },
  { label: "test", insert: "#[test]\nfn ${1:it_works}() {\n\tassert_eq!(${2:actual}, ${3:expected});\n}", detail: "#[test] function", doc: "A test that `cargo test` runs." },
  { label: "derive", insert: "#[derive(${1:Debug, Clone, PartialEq})]", detail: "#[derive(...)]", doc: "Generate common trait impls for a struct or enum." },
  { label: "closure", insert: "|${1:x}| ${2:x}", detail: "closure", doc: "An anonymous function that can capture variables around it." },
];

const macros: StdItem[] = [
  { label: "println!", insert: 'println!("${1:{}}", ${2:value});', detail: "print a line to stdout", doc: "Formats like `format!` and prints with a newline. `{}` uses Display, `{:?}` uses Debug." },
  { label: "print!", insert: 'print!("${1:{}}", ${2:value});', detail: "print to stdout", doc: "Like `println!` without the newline." },
  { label: "eprintln!", insert: 'eprintln!("${1:{}}", ${2:value});', detail: "print a line to stderr", doc: "Like `println!`, to standard error." },
  { label: "format!", insert: 'format!("${1:{}}", ${2:value})', detail: "-> String", doc: "Build a `String` from a format string, like `println!` but returning it." },
  { label: "vec!", insert: "vec![${1}]", detail: "-> Vec<T>", doc: "Create a `Vec` from a list: `vec![1, 2, 3]`, or `vec![0; n]` for n zeros." },
  { label: "assert!", insert: "assert!(${1:condition});", detail: "panic unless true", doc: "Panics if the condition is false." },
  { label: "assert_eq!", insert: "assert_eq!(${1:left}, ${2:right});", detail: "panic unless equal", doc: "Panics if the two values differ, printing both." },
  { label: "assert_ne!", insert: "assert_ne!(${1:left}, ${2:right});", detail: "panic if equal", doc: "Panics if the two values are equal." },
  { label: "panic!", insert: 'panic!("${1:message}")', detail: "stop with an error", doc: "Stops the current thread with a message." },
  { label: "todo!", insert: "todo!()", detail: "not written yet", doc: "Compiles anywhere, and panics with 'not yet implemented' if reached." },
  { label: "unreachable!", insert: "unreachable!()", detail: "this can't happen", doc: "Panics if reached. Use it for cases the logic rules out." },
  { label: "matches!", insert: "matches!(${1:value}, ${2:pattern})", detail: "-> bool", doc: "True when the value matches the pattern." },
  { label: "dbg!", insert: "dbg!(${1:value})", detail: "debug print and return", doc: "Prints the file, line, expression and value to stderr, then returns the value." },
  { label: "write!", insert: 'write!(${1:f}, "${2:{}}", ${3:value})', detail: "-> fmt::Result", doc: "Write formatted text into a formatter or buffer, as in a `Display` impl." },
];

const prelude: StdItem[] = [
  { label: "String", detail: "growable UTF-8 text", doc: "An owned, growable string. `&str` borrows text; `String` owns it." },
  { label: "Vec", detail: "growable list", doc: "An owned, growable array: `Vec<T>`." },
  { label: "Option", detail: "Some(T) or None", doc: "A value that may be missing." },
  { label: "Some", insert: "Some(${1})", detail: "Option::Some", doc: "An `Option` that holds a value." },
  { label: "None", detail: "Option::None", doc: "An `Option` with no value." },
  { label: "Result", detail: "Ok(T) or Err(E)", doc: "The outcome of something that can fail." },
  { label: "Ok", insert: "Ok(${1})", detail: "Result::Ok", doc: "A successful `Result`." },
  { label: "Err", insert: "Err(${1})", detail: "Result::Err", doc: "A failed `Result` carrying the error." },
  { label: "Box", detail: "heap pointer", doc: "Owns a value on the heap: `Box<T>`." },
  { label: "HashMap", detail: "std::collections::HashMap", doc: "Key-value map. Needs `use std::collections::HashMap;`." },
  { label: "HashSet", detail: "std::collections::HashSet", doc: "Set of unique values. Needs `use std::collections::HashSet;`." },
  { label: "BTreeMap", detail: "std::collections::BTreeMap", doc: "Key-value map kept in key order." },
  { label: "Rc", detail: "std::rc::Rc", doc: "Shared ownership with a reference count, on one thread." },
  { label: "Arc", detail: "std::sync::Arc", doc: "Shared ownership that is safe across threads." },
  { label: "Mutex", detail: "std::sync::Mutex", doc: "Lets one thread at a time change the value inside." },
  { label: "RefCell", detail: "std::cell::RefCell", doc: "Borrow rules checked at run time instead of compile time." },
  { label: "Default", detail: "trait", doc: "Types with a default value: `T::default()`." },
  { label: "Clone", detail: "trait", doc: "Types that can be explicitly copied with `.clone()`." },
  { label: "Debug", detail: "trait", doc: "Formatting with `{:?}`. Usually derived." },
  { label: "Display", detail: "std::fmt::Display", doc: "Formatting with `{}`. Implement `fmt` yourself." },
  { label: "PartialEq", detail: "trait", doc: "Comparison with `==`. Usually derived." },
  { label: "Iterator", detail: "trait", doc: "Anything with a `next()` that yields items one by one." },
  { label: "From", detail: "trait", doc: "Conversion from another type: `T::from(value)`." },
  { label: "Into", detail: "trait", doc: "The other side of `From`: `value.into()`." },
];

const primitives = ["i8", "i16", "i32", "i64", "i128", "isize", "u8", "u16", "u32", "u64", "u128", "usize", "f32", "f64", "bool", "char", "str"];

/** Methods offered after a dot. The editor doesn't know the receiver's type, so all are offered,
 * with the learner's own methods first. */
const methods: StdItem[] = [
  { label: "len", insert: "len()", detail: "-> usize", doc: "Number of elements (bytes, for a string)." },
  { label: "is_empty", insert: "is_empty()", detail: "-> bool", doc: "True when there are no elements." },
  { label: "push", insert: "push(${1:value})", detail: "Vec::push", doc: "Add an item to the end of a `Vec`." },
  { label: "push_str", insert: "push_str(${1:text})", detail: "String::push_str", doc: "Append a `&str` to a `String`." },
  { label: "pop", insert: "pop()", detail: "-> Option<T>", doc: "Remove and return the last item, or `None` when empty." },
  { label: "get", insert: "get(${1:index})", detail: "-> Option<&T>", doc: "Look up an index or key without panicking." },
  { label: "insert", insert: "insert(${1:key}, ${2:value})", detail: "insert", doc: "Insert into a map, set or `Vec`." },
  { label: "remove", insert: "remove(${1:key})", detail: "remove", doc: "Remove by index or key." },
  { label: "contains", insert: "contains(${1:value})", detail: "-> bool", doc: "True if the value is present." },
  { label: "contains_key", insert: "contains_key(${1:key})", detail: "-> bool", doc: "True if a map has the key." },
  { label: "entry", insert: "entry(${1:key})", detail: "map entry", doc: "Get-or-insert access to a map key: `.entry(k).or_insert(0)`." },
  { label: "or_insert", insert: "or_insert(${1:default})", detail: "-> &mut V", doc: "Insert the default if the key was missing, then return the value." },
  { label: "iter", insert: "iter()", detail: "borrowing iterator", doc: "Iterate over `&T` without consuming the collection." },
  { label: "iter_mut", insert: "iter_mut()", detail: "mutable iterator", doc: "Iterate over `&mut T` to change items in place." },
  { label: "into_iter", insert: "into_iter()", detail: "owning iterator", doc: "Iterate over `T`, consuming the collection." },
  { label: "map", insert: "map(|${1:x}| ${2:x})", detail: "transform", doc: "Transform each item (iterator), or the value inside an `Option`/`Result`." },
  { label: "filter", insert: "filter(|${1:x}| ${2:true})", detail: "keep matching", doc: "Keep only items for which the closure returns true. The closure gets `&item`." },
  { label: "filter_map", insert: "filter_map(|${1:x}| ${2:Some(x)})", detail: "filter and map", doc: "Map each item to an `Option` and keep the `Some` values." },
  { label: "enumerate", insert: "enumerate()", detail: "(index, item)", doc: "Pair each item with its position, starting at 0." },
  { label: "zip", insert: "zip(${1:other})", detail: "pair up", doc: "Walk two iterators together as pairs." },
  { label: "rev", insert: "rev()", detail: "reverse", doc: "Iterate from the back." },
  { label: "skip", insert: "skip(${1:n})", detail: "skip n", doc: "Skip the first n items." },
  { label: "take", insert: "take(${1:n})", detail: "first n", doc: "Stop after n items." },
  { label: "chain", insert: "chain(${1:other})", detail: "then another", doc: "Continue with a second iterator." },
  { label: "fold", insert: "fold(${1:0}, |${2:acc}, ${3:x}| ${4:acc + x})", detail: "accumulate", doc: "Combine all items into one value, starting from an initial value." },
  { label: "sum", insert: "sum::<${1:i32}>()", detail: "total", doc: "Add up all items. Often needs the type: `sum::<i32>()`." },
  { label: "count", insert: "count()", detail: "-> usize", doc: "Number of items the iterator yields." },
  { label: "min", insert: "min()", detail: "-> Option<T>", doc: "Smallest item, or `None` when empty." },
  { label: "max", insert: "max()", detail: "-> Option<T>", doc: "Largest item, or `None` when empty." },
  { label: "any", insert: "any(|${1:x}| ${2:true})", detail: "-> bool", doc: "True if the closure is true for at least one item." },
  { label: "all", insert: "all(|${1:x}| ${2:true})", detail: "-> bool", doc: "True if the closure is true for every item." },
  { label: "find", insert: "find(|${1:x}| ${2:true})", detail: "-> Option<T>", doc: "First item for which the closure is true." },
  { label: "position", insert: "position(|${1:x}| ${2:true})", detail: "-> Option<usize>", doc: "Index of the first item for which the closure is true." },
  { label: "collect", insert: "collect::<${1:Vec<_>}>()", detail: "build a collection", doc: "Gather an iterator into a `Vec`, `String`, `HashMap`… The target type comes from a type hint." },
  { label: "sort", insert: "sort()", detail: "sort in place", doc: "Sort a `Vec` or slice in place." },
  { label: "sort_by_key", insert: "sort_by_key(|${1:x}| ${2:x})", detail: "sort by a key", doc: "Sort in place by the key the closure returns." },
  { label: "dedup", insert: "dedup()", detail: "drop repeats", doc: "Remove consecutive duplicates (sort first to remove all)." },
  { label: "extend", insert: "extend(${1:items})", detail: "append many", doc: "Append every item from an iterator." },
  { label: "clone", insert: "clone()", detail: "-> Self", doc: "An owned copy of the value." },
  { label: "to_string", insert: "to_string()", detail: "-> String", doc: "Turn anything that implements Display into an owned `String`." },
  { label: "to_owned", insert: "to_owned()", detail: "owned copy", doc: "Owned version of borrowed data, like `&str` to `String`." },
  { label: "as_str", insert: "as_str()", detail: "-> &str", doc: "Borrow a `String` as `&str`." },
  { label: "chars", insert: "chars()", detail: "iterator of char", doc: "Iterate over the characters of a string." },
  { label: "bytes", insert: "bytes()", detail: "iterator of u8", doc: "Iterate over the bytes of a string." },
  { label: "split", insert: "split(${1:' '})", detail: "split text", doc: "Split a string on a pattern." },
  { label: "split_whitespace", insert: "split_whitespace()", detail: "words", doc: "Split on any run of whitespace." },
  { label: "lines", insert: "lines()", detail: "lines", doc: "Iterate over the lines of a string." },
  { label: "trim", insert: "trim()", detail: "-> &str", doc: "The string without leading and trailing whitespace." },
  { label: "parse", insert: "parse::<${1:i32}>()", detail: "-> Result<T, _>", doc: "Parse a string into a number or other type. Returns a `Result`." },
  { label: "starts_with", insert: "starts_with(${1:prefix})", detail: "-> bool", doc: "True if the string begins with the prefix." },
  { label: "to_uppercase", insert: "to_uppercase()", detail: "-> String", doc: "Upper-cased copy." },
  { label: "to_lowercase", insert: "to_lowercase()", detail: "-> String", doc: "Lower-cased copy." },
  { label: "unwrap", insert: "unwrap()", detail: "value or panic", doc: "The value inside `Some`/`Ok`; panics on `None`/`Err`." },
  { label: "expect", insert: 'expect("${1:reason}")', detail: "value or panic with a message", doc: "Like `unwrap`, with your own panic message." },
  { label: "unwrap_or", insert: "unwrap_or(${1:default})", detail: "value or default", doc: "The value inside, or the default you give." },
  { label: "unwrap_or_default", insert: "unwrap_or_default()", detail: "value or Default", doc: "The value inside, or the type's default (0, empty…)." },
  { label: "unwrap_or_else", insert: "unwrap_or_else(|${1:e}| ${2:default})", detail: "value or computed default", doc: "The value inside, or what the closure returns." },
  { label: "ok_or", insert: "ok_or(${1:error})", detail: "Option -> Result", doc: "Turn `None` into `Err(error)`." },
  { label: "and_then", insert: "and_then(|${1:x}| ${2:Some(x)})", detail: "chain", doc: "Run the closure on the value inside; it returns another `Option`/`Result`." },
  { label: "is_some", insert: "is_some()", detail: "-> bool", doc: "True if the `Option` holds a value." },
  { label: "is_none", insert: "is_none()", detail: "-> bool", doc: "True if the `Option` is `None`." },
  { label: "is_ok", insert: "is_ok()", detail: "-> bool", doc: "True if the `Result` is `Ok`." },
  { label: "is_err", insert: "is_err()", detail: "-> bool", doc: "True if the `Result` is `Err`." },
  { label: "as_ref", insert: "as_ref()", detail: "borrow inside", doc: "`Option<T>` to `Option<&T>`, without moving the value." },
  { label: "take", insert: "take()", detail: "Option::take", doc: "Move the value out of an `Option`, leaving `None`." },
  { label: "abs", insert: "abs()", detail: "absolute value", doc: "Absolute value of a number." },
  { label: "pow", insert: "pow(${1:2})", detail: "integer power", doc: "Raise an integer to a `u32` power." },
  { label: "checked_add", insert: "checked_add(${1:other})", detail: "-> Option<T>", doc: "Add, or `None` if the result overflows." },
  { label: "checked_sub", insert: "checked_sub(${1:other})", detail: "-> Option<T>", doc: "Subtract, or `None` if the result overflows." },
  { label: "checked_mul", insert: "checked_mul(${1:other})", detail: "-> Option<T>", doc: "Multiply, or `None` if the result overflows." },
  { label: "saturating_sub", insert: "saturating_sub(${1:other})", detail: "clamped subtract", doc: "Subtract, stopping at the type's minimum instead of overflowing." },
  { label: "wrapping_add", insert: "wrapping_add(${1:other})", detail: "wrap-around add", doc: "Add, wrapping around on overflow." },
  { label: "min", insert: "min(${1:other})", detail: "smaller of two", doc: "The smaller of two numbers (on a number, not an iterator)." },
  { label: "max", insert: "max(${1:other})", detail: "larger of two", doc: "The larger of two numbers (on a number, not an iterator)." },
  { label: "clamp", insert: "clamp(${1:min}, ${2:max})", detail: "limit to a range", doc: "The number limited to between min and max." },
  { label: "lock", insert: "lock().unwrap()", detail: "Mutex::lock", doc: "Wait for the lock and get access to the value inside." },
  { label: "borrow", insert: "borrow()", detail: "RefCell::borrow", doc: "Shared access to the value inside a `RefCell`." },
  { label: "borrow_mut", insert: "borrow_mut()", detail: "RefCell::borrow_mut", doc: "Exclusive access to the value inside a `RefCell`." },
  { label: "await", detail: "wait for a future", doc: "Wait for an async value to finish." },
];

/** Associated functions offered after `Type::` for common std types. */
const associated: Record<string, StdItem[]> = {
  String: [
    { label: "new", insert: "new()", detail: "-> String", doc: "An empty `String`." },
    { label: "from", insert: "from(${1:\"text\"})", detail: "-> String", doc: "A `String` copied from a `&str`." },
    { label: "with_capacity", insert: "with_capacity(${1:n})", detail: "-> String", doc: "An empty `String` with room for n bytes." },
  ],
  Vec: [
    { label: "new", insert: "new()", detail: "-> Vec<T>", doc: "An empty `Vec`." },
    { label: "with_capacity", insert: "with_capacity(${1:n})", detail: "-> Vec<T>", doc: "An empty `Vec` with room for n items." },
    { label: "from", insert: "from(${1:[1, 2, 3]})", detail: "-> Vec<T>", doc: "A `Vec` from an array or slice." },
  ],
  HashMap: [{ label: "new", insert: "new()", detail: "-> HashMap<K, V>", doc: "An empty map." }],
  HashSet: [{ label: "new", insert: "new()", detail: "-> HashSet<T>", doc: "An empty set." }],
  BTreeMap: [{ label: "new", insert: "new()", detail: "-> BTreeMap<K, V>", doc: "An empty ordered map." }],
  Box: [{ label: "new", insert: "new(${1:value})", detail: "-> Box<T>", doc: "Move a value onto the heap." }],
  Rc: [
    { label: "new", insert: "new(${1:value})", detail: "-> Rc<T>", doc: "Shared ownership of a value." },
    { label: "clone", insert: "clone(&${1:rc})", detail: "-> Rc<T>", doc: "Another owner of the same value (count + 1)." },
  ],
  Arc: [
    { label: "new", insert: "new(${1:value})", detail: "-> Arc<T>", doc: "Thread-safe shared ownership of a value." },
    { label: "clone", insert: "clone(&${1:arc})", detail: "-> Arc<T>", doc: "Another owner of the same value (count + 1)." },
  ],
  Mutex: [{ label: "new", insert: "new(${1:value})", detail: "-> Mutex<T>", doc: "Wrap a value so one thread at a time can change it." }],
  RefCell: [{ label: "new", insert: "new(${1:value})", detail: "-> RefCell<T>", doc: "Wrap a value to borrow-check it at run time." }],
  std: [
    { label: "collections", detail: "module", doc: "HashMap, HashSet, BTreeMap, VecDeque…" },
    { label: "fmt", detail: "module", doc: "Formatting traits like Display." },
    { label: "rc", detail: "module", doc: "Rc, reference-counted pointers." },
    { label: "sync", detail: "module", doc: "Arc, Mutex and other thread-safe types." },
    { label: "cell", detail: "module", doc: "Cell and RefCell." },
    { label: "mem", detail: "module", doc: "size_of, swap, replace, take." },
    { label: "thread", detail: "module", doc: "Spawn and join threads." },
  ],
};
for (const int of ["i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "usize", "isize"])
  associated[int] = [
    { label: "MAX", detail: `largest ${int}`, doc: `The largest value an ${int} can hold.` },
    { label: "MIN", detail: `smallest ${int}`, doc: `The smallest value an ${int} can hold.` },
    { label: "from", insert: "from(${1:value})", detail: `-> ${int}`, doc: "Lossless conversion from a smaller type." },
    { label: "try_from", insert: "try_from(${1:value})", detail: `-> Result<${int}, _>`, doc: "Conversion that fails if the value doesn't fit." },
  ];

// ---------------------------------------------------------------- completions

const word = (text: string) => /[A-Za-z_]\w*$/.exec(text)?.[0] ?? "";

function snippetFor(symbol: RustSymbol): { insert: string; snippet: boolean } {
  if ((symbol.kind === "function" || symbol.kind === "method") && symbol.params) {
    const args = symbol.params.map((param, index) => `\${${index + 1}:${(/^(?:mut\s+)?(\w+)/.exec(param)?.[1] ?? "arg").replace(/[$}\\]/g, "")}}`);
    return { insert: `${symbol.name}(${args.join(", ")})`, snippet: true };
  }
  if (symbol.kind === "variant" && /\(/.test(symbol.detail)) return { insert: `${symbol.name}(\${1})`, snippet: true };
  return { insert: symbol.name, snippet: false };
}

const fromSymbol = (symbol: RustSymbol, rank: number): RustCompletion => {
  const { insert, snippet } = snippetFor(symbol);
  return { label: symbol.name, kind: symbol.kind, insertText: insert, snippet, detail: symbol.detail, documentation: symbol.doc, rank };
};

const fromStd = (item: StdItem, kind: RustCompletionKind, rank: number): RustCompletion => ({
  label: item.label,
  kind,
  insertText: item.insert ?? item.label,
  snippet: item.insert !== undefined,
  detail: item.detail,
  documentation: item.doc,
  rank,
});

/** What to offer at the cursor. `before` is the text of the cursor's line up to the cursor;
 * `line` is the cursor's 1-based line, used to offer only variables declared above it. */
export function rustCompletions(code: string, before: string, line: number): RustCompletion[] {
  const symbols = rustSymbols(code);
  const typed = word(before);
  const prefix = before.slice(0, before.length - typed.length);

  // `Type::` or `module::`
  const path = /([A-Za-z_]\w*)::$/.exec(prefix);
  if (path) {
    const owner = path[1];
    const own = symbols.filter((symbol) => symbol.owner === owner && (symbol.kind === "variant" || (symbol.kind === "method" && !symbol.takesSelf)));
    const ownMethods = symbols.filter((symbol) => symbol.owner === owner && symbol.kind === "method" && symbol.takesSelf);
    return [
      ...own.map((symbol) => fromSymbol(symbol, 0)),
      // `Type::method(&value)` is valid too, but rarer.
      ...ownMethods.map((symbol) => fromSymbol(symbol, 2)),
      ...(associated[owner] ?? []).map((item) => fromStd(item, owner === "std" ? "module" : "function", 1)),
    ];
  }

  // `value.`
  if (/\.\s*$/.test(prefix) && !/\.\.\s*$/.test(prefix) && !/\d\.$/.test(prefix)) {
    const fields = symbols.filter((symbol) => symbol.kind === "field");
    const own = symbols.filter((symbol) => symbol.kind === "method" && symbol.takesSelf);
    return [
      ...fields.map((symbol) => fromSymbol(symbol, 0)),
      ...own.map((symbol) => fromSymbol(symbol, 0)),
      ...methods.map((item) => fromStd(item, "method", 1)),
    ];
  }

  const seen = new Set<string>();
  const results: RustCompletion[] = [];
  const add = (completion: RustCompletion) => {
    const key = `${completion.kind}:${completion.label}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(completion);
  };
  // Variables nearest the cursor first; only those declared on or above it.
  symbols
    .filter((symbol) => symbol.kind === "variable" && symbol.line <= line)
    .sort((a, b) => b.line - a.line)
    .forEach((symbol) => add(fromSymbol(symbol, 0)));
  symbols
    .filter((symbol) => ["function", "struct", "enum", "trait", "type", "const"].includes(symbol.kind))
    .forEach((symbol) => add(fromSymbol(symbol, 0)));
  macros.forEach((item) => add(fromStd(item, "macro", 1)));
  prelude.forEach((item) => add(fromStd(item, /^[A-Z][a-z]/.test(item.label) && !["Some", "None", "Ok", "Err"].includes(item.label) ? "struct" : "variant", 2)));
  primitives.forEach((name) => add({ label: name, kind: "type", insertText: name, snippet: false, detail: "primitive type", rank: 3 }));
  snippets.forEach((item) => add(fromStd(item, "snippet", 3)));
  keywords.forEach((name) => add({ label: name, kind: "keyword", insertText: name, snippet: false, detail: "keyword", rank: 4 }));
  return results;
}

// ---------------------------------------------------------------- hover and parameter hints

/** What to show when the pointer rests on `name`. */
export function rustHover(code: string, name: string): { signature: string; doc?: string } | null {
  const symbols = rustSymbols(code);
  const own =
    symbols.find((symbol) => symbol.name === name && symbol.kind !== "variable") ??
    symbols.filter((symbol) => symbol.name === name).at(-1);
  if (own) return { signature: own.detail, doc: own.doc };
  const bare = name.replace(/!$/, "");
  const std =
    macros.find((item) => item.label === `${bare}!`) ??
    prelude.find((item) => item.label === bare);
  if (std) return { signature: `${std.label}: ${std.detail}`, doc: std.doc };
  return null;
}

/** Parameter hints for the innermost unfinished call in `before` (text from the file start to the cursor). */
export function rustSignature(code: string, before: string): RustSignature | null {
  const masked = maskRustSource(before);
  let depth = 0;
  let commas = 0;
  for (let i = masked.length - 1; i >= 0; i--) {
    const c = masked[i];
    if (c === ")" || c === "]" || c === "}") depth++;
    else if (c === "[" || c === "{") {
      if (depth === 0) return null;
      depth--;
    } else if (c === "(") {
      if (depth > 0) { depth--; continue; }
      const name = /([A-Za-z_]\w*)(!)?\s*$/.exec(masked.slice(0, i));
      if (!name || name[2]) return null;
      const symbols = rustSymbols(code);
      const fn = symbols.find((symbol) => symbol.name === name[1] && (symbol.kind === "function" || symbol.kind === "method"));
      if (!fn?.params) return null;
      return { label: fn.detail, params: fn.params, activeParam: Math.min(commas, Math.max(fn.params.length - 1, 0)), doc: fn.doc };
    } else if (c === "," && depth === 0) commas++;
    else if (c === ";" && depth === 0) return null;
  }
  return null;
}
