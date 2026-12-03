// Per-check grading and readable feedback for Rust exercises.
//
// A Rust fixture's grader is a `main()` (or `#[test]` functions) full of assert_eq!/assert!/
// assert_ne! calls appended after the learner's code. Run as is, the first failed assert or panic
// stops the program, so one mistake reads as "nothing passed" and the learner sees raw rustc or
// panic text. instrumentRustFixture() inserts a small prelude between the learner's code and the
// grader that shadows those three macros (macro_rules! shadow the prelude macros for the code that
// follows them, so the learner's own asserts keep their usual meaning). Each check then:
//   - runs on its own: a failed comparison is recorded and the program carries on, and a panic
//     inside the check is caught (in async graders, where a check may .await, a panic still ends
//     the run, and the checks after it count as not run);
//   - prints one tagged line per check site (the first pass and the first few failures), with the
//     source line, the expression, the expected and actual values, and any panic and its location.
// rustc runs with --error-format=json so compile errors can be traced to the learner's own lines.
// rustEvaluationResult() reads all of that back, groups the checks by the exercise function they
// test, and writes feedback that names the function, the call, what came back and what should have.
import { randomBytes } from 'node:crypto'

const TAG_PREFIX = '@@PATHWAY'
const MAX_DETAILS_PER_PART = 3
const MAX_COMPILE_ERRORS = 6
const MAX_PROGRAM_OUTPUT = 1_200

/** The Rust inserted between the learner's code and the grader. Keep it free of warnings. */
function prelude(tag, mode) {
  const sync = mode === 'sync'
  // In sync mode the operands are evaluated inside catch_unwind so a panic in learner code fails
  // only that check. In async mode (the grader .awaits inside checks) they're evaluated inline.
  const run = body => sync
    ? `{ let __body = || -> ::std::option::Option<(::std::string::String, ::std::string::String)> { ${body} }; $crate::__pathway::guarded(__body) }`
    : `{ let __outcome: ::std::option::Option<(::std::string::String, ::std::string::String)> = { ${body} }; ::std::result::Result::Ok(__outcome) }`
  const eq = (op) => run(`match (&$left, &$right) { (__l, __r) => if ${op === 'eq' ? '*__l == *__r' : '*__l != *__r'} { ::std::option::Option::None } else { ::std::option::Option::Some(($crate::__pathway::show(__l), $crate::__pathway::show(__r))) } }`)
  const truth = run(`if $cond { ::std::option::Option::None } else { ::std::option::Option::Some((::std::string::String::from("false"), ::std::string::String::from("true"))) }`)
  const site = `{ static __SITE: $crate::__pathway::Site = $crate::__pathway::Site::new(); &__SITE }`
  return `
#[allow(dead_code, unused, clippy::all)]
mod __pathway {
    use std::cell::{Cell, RefCell};
    use std::io::Write;
    use std::sync::atomic::{AtomicU32, Ordering};

    const TAG: &str = ${JSON.stringify(tag)};

    pub struct Site { passes: AtomicU32, fails: AtomicU32 }
    impl Site { pub const fn new() -> Site { Site { passes: AtomicU32::new(0), fails: AtomicU32::new(0) } } }

    thread_local! {
        static IN_CHECK: Cell<bool> = const { Cell::new(false) };
        static LAST_PANIC: RefCell<Option<(String, String, u32)>> = const { RefCell::new(None) };
    }
    static HOOK: std::sync::Once = std::sync::Once::new();

    fn escape(text: &str) -> String {
        let mut out = String::with_capacity(text.len() + 2);
        out.push('"');
        for ch in text.chars() {
            match ch {
                '"' => out.push_str("\\\\\\""),
                '\\\\' => out.push_str("\\\\\\\\"),
                '\\n' => out.push_str("\\\\n"),
                '\\r' => out.push_str("\\\\r"),
                '\\t' => out.push_str("\\\\t"),
                c if (c as u32) < 0x20 => out.push_str(&format!("\\\\u{:04x}", c as u32)),
                c => out.push(c),
            }
        }
        out.push('"');
        out
    }

    pub fn emit(kind: &str, fields: &[(&str, Option<String>)]) {
        let mut line = format!("{TAG}:{kind}\\t{{");
        let mut first = true;
        for (key, value) in fields {
            if let Some(value) = value {
                if !first { line.push(','); }
                first = false;
                line.push_str(&escape(key));
                line.push(':');
                line.push_str(&escape(value));
            }
        }
        line.push_str("}\\n");
        let stdout = std::io::stdout();
        let mut lock = stdout.lock();
        let _ = lock.write_all(line.as_bytes());
        let _ = lock.flush();
    }

    fn clip(text: String) -> String {
        if text.chars().count() <= 300 { return text; }
        let mut short: String = text.chars().take(300).collect();
        short.push_str("…");
        short
    }

    pub fn show<T: std::fmt::Debug + ?Sized>(value: &T) -> String { clip(format!("{value:?}")) }

    fn thread_name() -> Option<String> { std::thread::current().name().map(String::from) }

    /// Called at the start of the grader's main(), and by every check (for #[test] graders).
    pub fn start() {
        HOOK.call_once(|| {
            let args: Vec<String> = std::env::args().skip(1).collect();
            emit("START", &[("args", Some(args.join(" ")))]);
            let previous = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                let message = info.payload_as_str().unwrap_or("Box<dyn Any>").to_string();
                let (file, line) = info.location().map(|l| (l.file().to_string(), l.line())).unwrap_or_default();
                if IN_CHECK.with(|flag| flag.get()) {
                    LAST_PANIC.with(|last| *last.borrow_mut() = Some((message, file, line)));
                } else {
                    emit("PANIC", &[("message", Some(clip(message))), ("file", Some(file)), ("line", Some(line.to_string())), ("thread", thread_name())]);
                    previous(info);
                }
            }));
        });
    }

    pub fn guarded<F: FnOnce() -> Option<(String, String)>>(body: F) -> std::thread::Result<Option<(String, String)>> {
        let outer = IN_CHECK.with(|flag| flag.replace(true));
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(body));
        IN_CHECK.with(|flag| flag.set(outer));
        result
    }

    pub fn record(site: &Site, line: u32, kind: &str, expr: &str, expected: &str, outcome: std::thread::Result<Option<(String, String)>>, message: &dyn Fn() -> Option<String>) {
        match outcome {
            Ok(None) => {
                if site.passes.fetch_add(1, Ordering::Relaxed) == 0 {
                    emit("CHECK", &[("line", Some(line.to_string())), ("status", Some("pass".into()))]);
                }
            }
            Ok(Some((left, right))) => {
                if site.fails.fetch_add(1, Ordering::Relaxed) < 3 {
                    emit("CHECK", &[
                        ("line", Some(line.to_string())), ("status", Some("fail".into())), ("kind", Some(kind.into())),
                        ("expr", Some(expr.into())), ("expected", Some(expected.into())),
                        ("left", Some(left)), ("right", Some(right)), ("message", message().map(clip)), ("thread", thread_name()),
                    ]);
                }
            }
            Err(payload) => {
                let caught = LAST_PANIC.with(|last| last.borrow_mut().take());
                let (text, file, at) = match caught {
                    Some((text, file, at)) => (text, Some(file), Some(at.to_string())),
                    None => (payload.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| payload.downcast_ref::<String>().cloned()).unwrap_or_else(|| "a panic".into()), None, None),
                };
                if site.fails.fetch_add(1, Ordering::Relaxed) < 3 {
                    emit("CHECK", &[
                        ("line", Some(line.to_string())), ("status", Some("panic".into())), ("kind", Some(kind.into())),
                        ("expr", Some(expr.into())), ("expected", Some(expected.into())), ("panic", Some(clip(text))),
                        ("panicFile", file), ("panicLine", at), ("message", message().map(clip)), ("thread", thread_name()),
                    ]);
                }
            }
        }
    }
}

#[allow(unused_macros)]
macro_rules! assert_eq {
    (@pathway $left:expr, $right:expr, $message:expr) => {{
        $crate::__pathway::start();
        let __outcome = ${eq('eq')};
        $crate::__pathway::record(${site}, ::std::line!(), "eq", ::std::stringify!($left), ::std::stringify!($right), __outcome, &|| $message);
    }};
    ($left:expr, $right:expr $(,)?) => { assert_eq!(@pathway $left, $right, ::std::option::Option::None::<::std::string::String>) };
    ($left:expr, $right:expr, $($arg:tt)+) => { assert_eq!(@pathway $left, $right, ::std::option::Option::Some(::std::format!($($arg)+))) };
}

#[allow(unused_macros)]
macro_rules! assert_ne {
    (@pathway $left:expr, $right:expr, $message:expr) => {{
        $crate::__pathway::start();
        let __outcome = ${eq('ne')};
        $crate::__pathway::record(${site}, ::std::line!(), "ne", ::std::stringify!($left), ::std::stringify!($right), __outcome, &|| $message);
    }};
    ($left:expr, $right:expr $(,)?) => { assert_ne!(@pathway $left, $right, ::std::option::Option::None::<::std::string::String>) };
    ($left:expr, $right:expr, $($arg:tt)+) => { assert_ne!(@pathway $left, $right, ::std::option::Option::Some(::std::format!($($arg)+))) };
}

#[allow(unused_macros)]
macro_rules! assert {
    (@pathway $cond:expr, $message:expr) => {{
        $crate::__pathway::start();
        let __outcome = ${truth};
        $crate::__pathway::record(${site}, ::std::line!(), "assert", ::std::stringify!($cond), "true", __outcome, &|| $message);
    }};
    ($cond:expr $(,)?) => { assert!(@pathway $cond, ::std::option::Option::None::<::std::string::String>) };
    ($cond:expr, $($arg:tt)+) => { assert!(@pathway $cond, ::std::option::Option::Some(::std::format!($($arg)+))) };
}
`
}

// ---------------------------------------------------------------------------------------------
// Source scanning

/** Blanks out comments and the insides of string and char literals, keeping every offset. */
export function maskRust(text) {
  const out = text.split('')
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ' }
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      blank(i, stop)
      i = stop
    } else if (ch === '/' && next === '*') {
      let depth = 1
      let k = i + 2
      while (k < text.length && depth > 0) {
        if (text[k] === '/' && text[k + 1] === '*') { depth++; k += 2 } else if (text[k] === '*' && text[k + 1] === '/') { depth--; k += 2 } else k++
      }
      blank(i, k)
      i = k
    } else if (ch === 'r' && /^r#*"/.test(text.slice(i, i + 260)) && !/\w/.test(text[i - 1] ?? '') ) {
      const hashes = /^r(#*)"/.exec(text.slice(i))[1]
      const open = i + 2 + hashes.length
      const close = text.indexOf(`"${hashes}`, open)
      const stop = close === -1 ? text.length : close + 1 + hashes.length
      blank(open, stop - 1 - hashes.length)
      i = stop
    } else if (ch === '"') {
      let k = i + 1
      while (k < text.length && text[k] !== '"') k += text[k] === '\\' ? 2 : 1
      blank(i + 1, k)
      i = k + 1
    } else if (ch === "'") {
      // A char literal ('x', '\n', '\u{1F600}') or a lifetime ('a, 'static).
      if (next === '\\') {
        const close = text.indexOf("'", i + 2)
        const stop = close === -1 ? text.length : close
        blank(i + 1, stop)
        i = stop + 1
      } else {
        const width = text.codePointAt(i + 1) > 0xffff ? 2 : 1
        if (text[i + 1 + width] === "'") { blank(i + 1, i + 1 + width); i += 2 + width } else i++
      }
    } else i++
  }
  return out.join('')
}

const lineAt = (text, index) => { let line = 1; for (let k = 0; k < index; k++) if (text.charCodeAt(k) === 10) line++; return line }

/** The index just past the parenthesis that closes the one at `open` (masked text). */
function closingParen(masked, open) {
  let depth = 0
  for (let k = open; k < masked.length; k++) {
    const c = masked[k]
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return k + 1 }
  }
  return masked.length
}

/** Functions (with their line ranges), types and macros the learner's code defines. */
export function learnerItems(code) {
  const masked = maskRust(code)
  const functions = []
  const stack = []
  let pending = null
  let depth = 0
  let nest = 0
  let line = 1
  for (let k = 0; k < masked.length; k++) {
    const c = masked[k]
    if (c === '\n') { line++; continue }
    if (c === 'f' && masked.startsWith('fn', k) && !/\w/.test(masked[k - 1] ?? '') && /\s/.test(masked[k + 2] ?? '')) {
      const match = /^fn\s+([A-Za-z_]\w*)/.exec(masked.slice(k, k + 200))
      if (match) pending = { name: match[1], line }
    } else if (c === '(' || c === '[') {
      nest++
    } else if (c === ')' || c === ']') {
      nest--
    } else if (c === ';' && pending && nest === 0) {
      pending = null // a declaration without a body (trait method, extern fn)
    } else if (c === '{') {
      if (pending) { stack.push({ ...pending, depth, end: null }); pending = null }
      depth++
    } else if (c === '}') {
      depth--
      if (stack.length && stack.at(-1).depth === depth) { const done = stack.pop(); done.end = line; functions.push(done) }
    }
  }
  const typeLines = new Map()
  for (const m of masked.matchAll(/\b(?:struct|enum|trait|union|type)\s+([A-Za-z_]\w*)/g)) if (!typeLines.has(m[1])) typeLines.set(m[1], lineAt(masked, m.index))
  const macros = [...masked.matchAll(/\bmacro_rules!\s*([A-Za-z_]\w*)/g)].map(m => m[1])
  return { functions, names: new Set(functions.map(f => f.name)), types: new Set(typeLines.keys()), typeLines, macros: new Set(macros) }
}

/** The innermost learner function that contains `line` (1-based, in the learner's code). */
export function enclosingFunction(items, line) {
  let best = null
  for (const fn of items.functions) if (fn.line <= line && line <= fn.end && (!best || fn.line >= best.line)) best = fn
  return best
}

const GENERIC = new Set(['new', 'default', 'from', 'into', 'fmt', 'clone', 'eq', 'drop', 'main'])

/** Picks the exercise function a piece of grader code exercises, or null. */
function partIn(maskedSnippet, items, extraNames = new Set(), allowGeneric = true) {
  const isFn = name => items.names.has(name) || extraNames.has(name)
  const ranked = []
  for (const match of maskedSnippet.matchAll(/(\.|::)?\s*\b([A-Za-z_]\w*)\b(\s*!)?(\s*\()?/g)) {
    const [, before, name, bang, call] = match
    let rank = null
    if (bang && items.macros.has(name)) rank = 2
    else if (!isFn(name) || bang) continue
    else if (call && !before) rank = 0
    else if (call && before === '::') rank = 1
    else if (call && before === '.') rank = 3
    else rank = 4
    let label = bang ? `${name}!` : name
    if (before === '::') {
      // Type::name — only the learner's own types (std's Mutex::new is not part of the exercise).
      const owner = /([A-Za-z_]\w*)\s*::\s*$/.exec(maskedSnippet.slice(0, match.index + match[0].indexOf(name)))?.[1]
      if (owner && /^[A-Z]/.test(owner) && !items.types.has(owner)) continue
      if (owner && GENERIC.has(name)) label = `${owner}::${name}`
    }
    if (GENERIC.has(name) && !allowGeneric && !label.includes('::')) continue
    ranked.push({ rank: GENERIC.has(name) ? rank + 10 : rank, index: match.index, label })
  }
  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index)
  return ranked[0]?.label ?? null
}

/** The first exercise function named, as a whole word, in a check's own message. */
function partInMessage(rawSnippet, items, extraNames) {
  for (const literal of rawSnippet.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    for (const word of literal[1].matchAll(/[A-Za-z_]\w*/g)) {
      if ((items.names.has(word[0]) || extraNames.has(word[0])) && !GENERIC.has(word[0])) return word[0]
    }
  }
  return null
}

/**
 * Finds every check site (assert!, assert_eq!, assert_ne!) in the grader and names the exercise
 * function each one tests. `graderStart` is the offset of the grader within `source`.
 */
function typeIn(text, items) {
  for (const match of text.matchAll(/\b[A-Z]\w*\b/g)) if (items.types.has(match[0])) return match[0]
  return null
}

/** The line a part (a function, `Type::fn`, `macro!` or a type) starts on in the learner's code. */
export function partLine(items, name) {
  const bare = name.replace(/!$/, '').split('::').at(-1)
  return items.functions.find(f => f.name === bare)?.line ?? items.typeLines?.get(name) ?? null
}

export function checkSites(source, graderStart, items, extraNames = new Set()) {
  const masked = maskRust(source)
  const grader = masked.slice(graderStart)
  const sites = []
  let previousEnd = 0
  for (const match of grader.matchAll(/\b(assert_eq|assert_ne|assert)\s*!\s*\(/g)) {
    const start = match.index
    const end = closingParen(grader, start + match[0].length - 1)
    const raw = source.slice(graderStart + start, graderStart + end)
    const own = grader.slice(start, end)
    let part = partInMessage(raw, items, extraNames) ?? partIn(own, items, extraNames)
    if (!part) {
      // Follow the variables the check reads back to the `let` that produced them.
      const before = grader.slice(0, start)
      for (const word of own.matchAll(/\b[a-z_]\w*\b/g)) {
        const binding = [...before.matchAll(new RegExp(`\\blet\\s+(?:mut\\s+)?(?:\\(?[^=;]*\\b)?${word[0]}\\b[^=;]*=([^;]*);`, 'g'))].at(-1)
        part = binding ? partIn(binding[1], items, extraNames, false) : null
        if (part) break
      }
    }
    if (!part) part = partIn(grader.slice(previousEnd, start), items, extraNames, false)
    // A check about one of the learner's types (its size, its Drop) belongs to that type.
    if (!part) part = typeIn(own, items) ?? typeIn(grader.slice(previousEnd, start), items)
    if (!part) part = sites.at(-1)?.part ?? 'other checks'
    sites.push({ line: lineAt(source, graderStart + start), part, text: source.slice(graderStart + start, graderStart + end).replace(/\s+/g, ' ') })
    previousEnd = end
  }
  return sites
}

// ---------------------------------------------------------------------------------------------
// Building the fixture

/**
 * Rewrites a Rust fixture so its checks report one by one. Returns the fixture unchanged if its
 * main.rs doesn't start with the learner's code (nothing to instrument).
 */
export function instrumentRustFixture(fixture, code) {
  const original = fixture.files['main.rs']
  if (typeof original !== 'string' || !original.startsWith(code)) return fixture
  const tag = `${TAG_PREFIX}:${randomBytes(6).toString('hex')}`
  const grader = original.slice(code.length).replace(/^\n*/, '')
  const mode = /\.await\b/.test(maskRust(grader)) ? 'async' : 'sync'
  const head = `${code}\n\n${prelude(tag, mode)}\n`
  // Announce the run (and install the panic hook) first thing in main, on the same line.
  const startedGrader = grader.replace(/\bfn main\(\)\s*\{/, match => `${match} __pathway::start();`)
  const source = `${head}${startedGrader}`
  const items = learnerItems(code)
  const command = fixture.command.map(part => typeof part === 'string'
    ? part
      // JSON diagnostics for every compile of main.rs (not the probes, whose output is hidden).
      .replace(/\b(pathway-rustc|rustc)\b(?=[^&;|]*\bmain\.rs\b)/g, '$1 --error-format=json')
      // Show what the grader's #[test] functions print, so their checks are reported.
      .replace(/(\/workspace\/main|\.\/main) --test-threads=1/, '$1 --test-threads=1 --nocapture')
    : part)
  return {
    ...fixture,
    files: { ...fixture.files, 'main.rs': source },
    command,
    rust: { tag, mode, code, codeLines: code.split('\n').length, graderStart: head.length, source, items },
  }
}

// ---------------------------------------------------------------------------------------------
// Reading the results

function parseMarkers(text, tag) {
  const markers = []
  const lines = []
  for (const line of text.split('\n')) {
    const at = line.indexOf(`${tag}:`)
    if (at === -1) { lines.push(line); continue }
    if (at > 0) lines.push(line.slice(0, at))
    const rest = line.slice(at + tag.length + 1)
    const tab = rest.indexOf('\t')
    try { markers.push({ ...JSON.parse(rest.slice(tab + 1)), marker: rest.slice(0, tab) }) } catch { /* torn line */ }
  }
  return { markers, lines }
}

function parseDiagnostics(lines) {
  const diagnostics = []
  const rest = []
  for (const line of lines) {
    if (line.startsWith('{"$message_type"') || line.startsWith('{"message"')) {
      try { diagnostics.push(JSON.parse(line)); continue } catch { /* not ours */ }
    }
    rest.push(line)
  }
  return { diagnostics, rest }
}

/** Drops Rust's default panic report (already described from the hook's record) from the output. */
function withoutPanicNoise(lines) {
  const kept = []
  for (let k = 0; k < lines.length; k++) {
    if (/^thread '.*'(?: \(\d+\))? panicked at /.test(lines[k])) { k++; continue }
    if (/^note: run with `RUST_BACKTRACE=1`/.test(lines[k])) continue
    kept.push(lines[k])
  }
  return kept
}

const isMain = file => typeof file === 'string' && /(^|\/)main\.rs$/.test(file)
const code = text => `\`${text}\``
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Lists names as "a", "a and b", "a, b and c". */
function listing(names) {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** Where a main.rs line is: the learner's line and function, or the grader check around it. */
function locate(rust, sites, line) {
  if (line >= 1 && line <= rust.codeLines) {
    const fn = enclosingFunction(rust.items, line)
    return { learner: true, line, fn: fn?.name ?? null }
  }
  const graderFirstLine = lineAt(rust.source, rust.graderStart)
  if (line < graderFirstLine) return { learner: false, prelude: true }
  const site = [...sites].reverse().find(s => s.line <= line) ?? null
  return { learner: false, site }
}

function primarySpan(diagnostic, rust) {
  const spans = diagnostic.spans ?? []
  let span = spans.find(s => s.is_primary) ?? spans[0]
  // Errors inside the inserted macros point back at the check that used them.
  const graderFirstLine = lineAt(rust.source, rust.graderStart)
  while (span && isMain(span.file_name) && span.line_start > rust.codeLines && span.line_start < graderFirstLine && span.expansion?.span) span = span.expansion.span
  // A syntax error (an unclosed brace, say) is often reported at the end of the file: point at the
  // learner's line it starts from instead.
  if (span && !diagnostic.code && !(span.line_start <= rust.codeLines)) {
    const learnerSpan = spans.find(s => isMain(s.file_name) && s.line_start <= rust.codeLines)
    if (learnerSpan) span = learnerSpan
  }
  return span
}

/** The compiler's help (or a short note) for a diagnostic, with a one-piece suggestion quoted. */
function compilerHelp(diagnostic) {
  const helpChild = (diagnostic.children ?? []).find(child => child.level === 'help' && child.message)
  // Only quote a suggestion that is one whole replacement; multi-part ones read as stray brackets.
  const suggestions = (helpChild?.spans ?? []).filter(s => typeof s.suggested_replacement === 'string' && s.suggested_replacement.trim())
  const suggestion = suggestions.length === 1 && suggestions[0].suggested_replacement.length <= 80 && /\w/.test(suggestions[0].suggested_replacement) ? suggestions[0].suggested_replacement : null
  return helpChild ? `${helpChild.message}${suggestion ? `: ${code(suggestion.trim())}` : ''}`
    : (diagnostic.children ?? []).find(child => child.level === 'note' && child.message && child.message.length < 200)?.message
}

function describeCompileError(diagnostic, rust, sites) {
  const span = primarySpan(diagnostic, rust)
  const where = span && isMain(span.file_name) ? locate(rust, sites, span.line_start) : null
  const label = span?.label && !diagnostic.message.includes(span.label) ? ` (${span.label})` : ''
  const help = compilerHelp(diagnostic)
  const errorCode = diagnostic.code?.code ? ` [${diagnostic.code.code}]` : ''
  let text
  let name
  let line = null
  if (where?.learner) {
    line = where.line
    name = where.fn ?? `line ${where.line}`
    const sourceLine = rust.code.split('\n')[where.line - 1]?.trim()
    text = `Line ${where.line}${where.fn ? `, in ${where.fn}` : ''}: ${diagnostic.message}${label}${errorCode}.${sourceLine ? ` The line: ${code(sourceLine)}.` : ''}`
  } else if (where?.site) {
    name = where.site.part
    const missing = /^cannot find (?:function|value|macro|type|struct) `([^`]+)`/.exec(diagnostic.message)?.[1]
    const noMethod = /^no (?:method|associated item|function or associated item) named `([^`]+)`/.exec(diagnostic.message)?.[1]
    if (missing) { name = missing; text = `The checks use ${code(missing)}, but your code doesn't define it. Check the name and spelling${errorCode}.` }
    else if (noMethod) { name = noMethod; text = `The checks call ${code(noMethod)}, but your code doesn't define it there${label}. Check the name and which type it belongs to${errorCode}.` }
    else text = `The check ${code(where.site.text)} doesn't compile against your code: ${diagnostic.message}${label}${errorCode}. Check the parameter and return types of ${where.site.part}.`
    const fn = rust.items.functions.find(f => f.name === name)
    if (fn) line = fn.line
  } else {
    name = 'your code'
    text = `${diagnostic.message}${label}${errorCode}.`
  }
  if (help) text += ` Hint from the compiler: ${help.replace(/\.$/, '')}.`
  return { name, line, text }
}

function describeFailure(record, site) {
  const call = code(record.expr ?? site?.text ?? 'the check')
  const hint = record.message ? ` This check: ${record.message.replace(/\.?$/, '.')}` : ''
  const thread = record.thread && !['main', 'tokio-runtime-worker'].includes(record.thread) && !record.thread.startsWith('pathway_grader::') ? ` (in thread ${record.thread})` : ''
  if (record.status === 'panic') {
    return { text: `${call} panicked: ${record.panic}${record.where ? ` (${record.where})` : ''}.${hint}${thread}`, panicLine: record.learnerLine ?? null }
  }
  if (record.kind === 'assert') return { text: `${call} should be true, but it was false.${hint}${thread}` }
  if (record.kind === 'ne') return { text: `${call} should not equal ${code(record.expected)}, but both were ${code(record.left)}.${hint}${thread}` }
  return { text: `${call} returned ${code(record.left)}, but it should be ${code(record.right)}.${hint}${thread}` }
}

/**
 * The broker's result for a Rust fixture built by instrumentRustFixture(). `stdout` and `stderr`
 * are the program's full output (pass the combined output as stdout if that's all there is).
 */
/**
 * A setup step may compile the learner's own file on its own (e.g. as #![no_std]) with
 * --error-format=short, whose lines match the learner's. Keep each error as "Line N, in fn: ..."
 * and drop rustc's notes and summary lines.
 */
function shortDiagnostics(output, rust) {
  if (!/^\S+\.rs:\d+:\d+: error/m.test(output)) return output
  const kept = []
  for (const line of output.split('\n')) {
    const diagnostic = /^\S+\.rs:(\d+):\d+: error(?:\[(E\d+)\])?: (.*)$/.exec(line)
    if (diagnostic) {
      const lineNumber = Number(diagnostic[1])
      const fn = enclosingFunction(rust.items, lineNumber)?.name
      const sourceLine = rust.code.split('\n')[lineNumber - 1]?.trim()
      const text = `- Line ${lineNumber}${fn ? `, in ${fn}` : ''}: ${diagnostic[3]}${diagnostic[2] ? ` [${diagnostic[2]}]` : ''}.${sourceLine ? ` The line: ${code(sourceLine)}.` : ''}`
      if (!kept.includes(text)) kept.push(text)
    } else if (!/^\S+\.rs:\d+:\d+: |^error: aborting|^Some errors have|^For more information|^\s*$/.test(line)) kept.push(line)
  }
  return kept.join('\n')
}

export function rustEvaluationResult(fixture, exitCode, stdout = '', stderr = '') {
  const rust = fixture.rust
  const { markers, lines: plainStdout } = parseMarkers(stdout, rust.tag)
  const { markers: errMarkers, lines: plainStderr } = parseMarkers(stderr, rust.tag)
  markers.push(...errMarkers)
  const { diagnostics, rest } = parseDiagnostics([...plainStdout, ...plainStderr])
  const errors = diagnostics.filter(d => d.level === 'error' && (d.spans ?? []).length > 0)

  // Names the checks expect that the learner hasn't written yet still count as parts.
  const extraNames = new Set(errors.map(d => /^cannot find (?:function|value) `([^`]+)`|^no (?:method|function or associated item) named `([^`]+)`/.exec(d.message)).filter(Boolean).map(m => m[1] ?? m[2]))
  const sites = checkSites(rust.source, rust.graderStart, rust.items, extraNames)
  const parts = [...new Set(sites.map(s => s.part))]
  const isTestHarness = fixture.command.some(part => typeof part === 'string' && part.includes('--test '))
  if (isTestHarness) parts.push('your #[test] functions')
  // The counter counts check sites (a check inside a loop counts once), plus the learner's own tests.
  const totalTests = Math.max(sites.length + (isTestHarness ? 1 : 0), 1)
  const programOutput = withoutPanicNoise(rest).filter(line => line.trim() && line.trim() !== 'PATHWAY_TEST_PASS').join('\n').trim()
  const clippedOutput = programOutput.length > MAX_PROGRAM_OUTPUT ? `${programOutput.slice(0, MAX_PROGRAM_OUTPUT)}\n[output truncated]` : programOutput

  const result = (passed, passingTests, feedback, checks) => ({ passed, passingTests, totalTests, feedback, nextLessonSlug: null, checks })

  // 1. It didn't compile: nothing ran. Point at each error.
  if (errors.length > 0) {
    const described = errors.slice(0, MAX_COMPILE_ERRORS).map(d => describeCompileError(d, rust, sites))
    const byName = new Map()
    for (const item of described) {
      const entry = byName.get(item.name) ?? { name: item.name, passed: false, line: item.line, details: [], passingChecks: 0, totalChecks: 0 }
      if (!entry.details.includes(item.text)) entry.details.push(item.text)
      byName.set(item.name, entry)
    }
    const checks = [...byName.values()]
    const more = errors.length > MAX_COMPILE_ERRORS ? `\n(${errors.length - MAX_COMPILE_ERRORS} more compiler errors not shown.)` : ''
    const feedback = `Your code didn't compile, so none of the ${plural(totalTests, 'check')} ran. Fix ${errors.length === 1 ? 'this error' : 'these errors'} first:\n${checks.map(c => c.details.map(d => `- ${d}`).join('\n')).join('\n')}${more}`
    return result(false, 0, feedback, checks)
  }

  const started = markers.some(m => m.marker === 'START' || m.marker === 'CHECK')
  // 2. It compiled but no check ran: a setup check failed (its message is the output) or it timed out.
  if (!started) {
    const message = exitCode === 124
      ? `Your program ran past the time limit before any check finished. Look for a loop that never ends in ${sites[0]?.part ?? 'your code'}.`
      : (shortDiagnostics(clippedOutput, rust) || 'The checks did not run. Make sure your code compiles and does not exit early.')
    // Nothing ran, so there is no per-function breakdown: the message says what to fix.
    return result(false, 0, message, [])
  }

  // 3. It ran: collect each site's records.
  const bySite = new Map(sites.map(site => [site.line, { site, pass: false, failures: [] }]))
  let uncaught = null
  let run = ''
  for (const marker of markers) {
    if (marker.marker === 'START') { run = marker.args ?? ''; continue }
    if (marker.marker === 'PANIC') { if (!uncaught || marker.thread === 'main') uncaught = marker; continue }
    if (marker.marker !== 'CHECK') continue
    const entry = bySite.get(Number(marker.line))
    if (!entry) continue
    if (marker.status === 'pass') { entry.pass = true; continue }
    if (marker.panicLine && isMain(marker.panicFile)) {
      const where = locate(rust, sites, Number(marker.panicLine))
      if (where.learner) { marker.where = `your code, line ${where.line}${where.fn ? `, in ${where.fn}` : ''}`; marker.learnerLine = where.line }
    }
    entry.failures.push({ ...marker, run })
  }

  // libtest's own lines report the learner's #[test] functions.
  const learnerTests = []
  if (isTestHarness) {
    // With --nocapture a test's own output can split "test name ... " from its status line.
    let pending = null
    for (const line of rest) {
      const trimmed = line.trim()
      const test = /^test (\S+) \.\.\.(?: (ok|FAILED|ignored))?/.exec(trimmed)
      const status = test ? test[2] : /^(ok|FAILED|ignored)$/.exec(trimmed)?.[1]
      if (test) pending = test[1]
      if (pending && status) {
        if (!pending.startsWith('pathway_grader::')) learnerTests.push({ name: pending, ok: status !== 'FAILED' })
        pending = null
      }
    }
  }

  const completed = exitCode === 0 && /^PATHWAY_TEST_PASS\s*$/m.test(rest.join('\n'))
  const ran = entry => entry.pass || entry.failures.length > 0
  // A panic outside any check, or the time limit, stops the run: blame the first check that never ran.
  let stopReason = null
  if (!completed) {
    const nextSite = sites.find(site => !ran(bySite.get(site.line)))
    const learnerTestPanic = isTestHarness && uncaught && uncaught.thread && uncaught.thread !== 'main' && !uncaught.thread.startsWith('pathway_grader::')
    if (learnerTestPanic) {
      stopReason = { part: 'your #[test] functions', text: null }
    } else if (uncaught) {
      const where = isMain(uncaught.file) ? locate(rust, sites, Number(uncaught.line)) : null
      const at = where?.learner ? ` at line ${where.line} of your code${where.fn ? `, in ${where.fn}` : ''}` : where?.site ? ` while setting up ${code(where.site.text)}` : ''
      stopReason = { part: where?.learner && where.fn && parts.includes(where.fn) ? where.fn : (where?.site?.part ?? nextSite?.part ?? parts.at(-1)), text: `Your code panicked${at}: ${uncaught.message}. The checks after this point didn't run.` }
    } else if (exitCode === 124) {
      stopReason = { part: nextSite?.part, text: `Your program ran past the time limit${nextSite ? ` while checking ${nextSite.part}. Look for a loop that never ends there` : ''}.` }
    } else if (isTestHarness && learnerTests.some(t => !t.ok)) {
      stopReason = { part: 'your #[test] functions', text: null }
    } else if (nextSite) {
      stopReason = { part: nextSite.part, text: `Your program stopped before checking ${code(nextSite.text)}${clippedOutput ? '' : ' (did it call std::process::exit?)'}.` }
    } else {
      stopReason = { part: parts.at(-1), text: clippedOutput ? null : 'Your program exited with an error after the checks ran.' }
    }
  }

  const runs = new Set(markers.filter(m => m.marker === 'START').map(m => m.args ?? ''))
  const checks = parts.map(name => {
    const entries = sites.filter(site => site.part === name).map(site => bySite.get(site.line))
    const failures = entries.flatMap(entry => entry.failures)
    const details = failures.slice(0, MAX_DETAILS_PER_PART).map(failure => {
      const text = describeFailure(failure, failure.site ?? entries.find(e => e.site.line === Number(failure.line))?.site).text
      return runs.size > 1 && failure.run ? `In the ${failure.run} run: ${text}` : text
    })
    if (failures.length > MAX_DETAILS_PER_PART) details.push(`${failures.length - MAX_DETAILS_PER_PART} more failed checks like these.`)
    const unrun = completed ? [] : entries.filter(entry => !ran(entry))
    if (name === 'your #[test] functions') {
      for (const t of learnerTests.filter(t => !t.ok)) {
        const panic = errMarkers.concat(markers).find(m => m.marker === 'PANIC' && m.thread === t.name)
        const where = panic && isMain(panic.file) ? locate(rust, sites, Number(panic.line)) : null
        details.push(`Your test ${code(t.name)} failed${panic ? `: ${panic.message}${where?.learner ? ` (line ${where.line})` : ''}` : ''}. Check whether the test or the code it tests is wrong.`)
      }
      if (stopReason?.part === name && !stopReason.text && !details.length) details.push('One of your tests failed. Its message is in the program output.')
    }
    if (stopReason?.part === name && stopReason.text) details.push(stopReason.text)
    else if (unrun.length && !details.length) details.push(`Not checked: the run stopped before reaching ${plural(unrun.length, 'check')} here.`)
    const passed = failures.length === 0 && unrun.length === 0 && stopReason?.part !== name && details.length === 0
    const fn = rust.items.functions.find(f => f.name === name.replace(/!$/, '') || `${f.name}` === name.split('::').at(-1))
    const panicLine = failures.find(f => f.learnerLine)?.learnerLine
    const harness = name === 'your #[test] functions'
    const passingChecks = harness ? (passed ? 1 : 0) : entries.filter(entry => entry.failures.length === 0 && (completed || ran(entry))).length
    return { name, passed, line: panicLine ?? fn?.line ?? partLine(rust.items, name), details, passingChecks, totalChecks: harness ? 1 : entries.length }
  })

  // A run that failed with every part passing would read as a contradiction: say why it failed.
  if (!completed && checks.length && checks.every(c => c.passed)) {
    const last = checks.at(-1)
    last.passed = false
    last.details.push(clippedOutput ? 'Your program exited with an error after the checks ran. Its output is below.' : 'Your program exited with an error after the checks ran.')
  }
  const passed = completed && checks.every(c => c.passed)
  let passingTests = checks.reduce((sum, c) => sum + c.passingChecks, 0)
  // A run that failed only after every check passed (a late panic, a non-zero exit) still isn't a pass.
  if (!passed && passingTests >= totalTests) passingTests = totalTests - 1
  if (passed) return result(true, totalTests, `All ${plural(totalTests, 'check')} passed: ${listing(parts)}.`, checks)

  const failing = checks.filter(c => !c.passed)
  const passing = checks.filter(c => c.passed)
  const lineNote = c => (c.line ? ` (line ${c.line})` : '')
  const summary = `${passingTests} of ${plural(totalTests, 'check')} passed. ${listing(failing.map(c => c.name))} ${failing.length === 1 ? 'needs' : 'need'} a fix.${passing.length ? ` ${listing(passing.map(c => c.name))} ${passing.length === 1 ? 'passes' : 'pass'}.` : ''}`
  const body = failing.map(c => `${c.name}${lineNote(c)}, ${c.passingChecks} of ${c.totalChecks} passed:\n${c.details.map(d => `- ${d}`).join('\n')}`).join('\n')
  const output = clippedOutput && (!completed || isTestHarness) ? `\nProgram output:\n${clippedOutput}` : ''
  return result(false, passingTests, `${summary}\n${body}${output}`, checks)
}

// ---------------------------------------------------------------------------------------------
// Live compiler checks
//
// While the learner types, the editor asks for a compile-only check: the same instrumented file the
// grader builds (so a missing function or a wrong signature shows up too), compiled with
// --emit=metadata, which type-checks and borrow-checks without generating code or running anything.

const MAX_LIVE_DIAGNOSTICS = 30
const CHECK_OUTPUT = '/workspace/__pathway_check.rmeta'

/**
 * The compile-only version of an instrumented Rust fixture: its first compile of main.rs, with
 * --emit=metadata in place of the binary. Null when the fixture can't be checked this way.
 */
export function rustCheckFixture(fixture) {
  if (!fixture?.rust) return null
  const script = fixture.command.find(part => typeof part === 'string' && /\bmain\.rs\b/.test(part))
  const compile = script && /\b(?:pathway-rustc|rustc)\b[^&;|]*\bmain\.rs\b[^&;|]*/.exec(script)?.[0]
  if (!compile) return null
  const flags = compile.replace(/\s-o\s+\S+/g, '').replace(/\s+$/, '')
  return {
    ...fixture,
    command: ['/bin/sh', '-c', `cd /workspace && ${flags} --emit=metadata -o ${CHECK_OUTPUT}`],
  }
}

/**
 * Editor markers from a compile-only check. Errors and warnings in the learner's lines keep their
 * exact place; errors in the checks (a function the checks call that doesn't exist yet, say) are
 * described the way the grader describes them and placed on the function they're about, or have
 * no line when that function isn't written yet. Warnings outside the learner's code are dropped.
 */
export function rustCheckResult(fixture, exitCode, stdout = '', stderr = '') {
  const rust = fixture.rust
  if (exitCode === 124) return { compiled: null, diagnostics: [], message: 'The compiler took too long to check this code.' }
  const { diagnostics } = parseDiagnostics([...stdout.split('\n'), ...stderr.split('\n')])
  const relevant = diagnostics.filter(d => (d.level === 'error' || d.level === 'warning') && (d.spans ?? []).length > 0)
  const errors = relevant.filter(d => d.level === 'error')
  const extraNames = new Set(errors.map(d => /^cannot find (?:function|value) `([^`]+)`|^no (?:method|function or associated item) named `([^`]+)`/.exec(d.message)).filter(Boolean).map(m => m[1] ?? m[2]))
  const sites = checkSites(rust.source, rust.graderStart, rust.items, extraNames)
  const lines = rust.code.split('\n')
  const markers = []
  const seen = new Map()
  for (const diagnostic of relevant) {
    const span = primarySpan(diagnostic, rust)
    const inLearnerCode = span && isMain(span.file_name) && span.line_start >= 1 && span.line_start <= rust.codeLines
    // A function that still says todo!() hasn't been written yet: its unused parameters and the
    // like are expected, and "prefix it with an underscore" would be the wrong advice.
    if (inLearnerCode && diagnostic.level === 'warning') {
      const fn = enclosingFunction(rust.items, span.line_start)
      if (fn && /\b(?:todo|unimplemented)!/.test(maskRust(lines.slice(fn.line - 1, fn.end).join('\n')))) continue
    }
    let marker
    if (inLearnerCode) {
      const label = span.label && !diagnostic.message.includes(span.label) ? ` (${span.label})` : ''
      const errorCode = diagnostic.code?.code ? ` [${diagnostic.code.code}]` : ''
      const help = compilerHelp(diagnostic)
      // A span that runs past the learner's code (into the checks) is cut at the end of its first line.
      const cut = span.line_end > rust.codeLines
      marker = {
        severity: diagnostic.level,
        message: `${diagnostic.message}${label}${errorCode}${help ? `\nHint from the compiler: ${help.replace(/\.$/, '')}.` : ''}`,
        line: span.line_start,
        column: span.column_start,
        endLine: cut ? span.line_start : span.line_end,
        endColumn: cut ? (lines[span.line_start - 1]?.length ?? 0) + 1 : span.column_end,
      }
    } else if (diagnostic.level === 'error') {
      const described = describeCompileError(diagnostic, rust, sites)
      // "A function with a similar name exists": point at the learner's misspelt function.
      const similar = /similar name exists: `([^`]+)`/.exec(described.text)?.[1]
      const line = described.line ?? rust.items.functions.find(f => f.name === similar)?.line ?? null
      marker = { severity: 'error', message: described.text, line, column: null, endLine: null, endColumn: null }
    } else continue
    // Several checks that fail to compile the same way (a wrong return type, say) read as one marker.
    const key = inLearnerCode ? `${marker.severity}:${marker.line}:${marker.column}:${marker.message}` : `checks:${marker.line}:${diagnostic.message}`
    const earlier = seen.get(key)
    if (earlier) { earlier.count += 1; continue }
    seen.set(key, { marker, count: 1 })
    markers.push(marker)
    if (markers.length >= MAX_LIVE_DIAGNOSTICS) break
  }
  for (const { marker, count } of seen.values()) if (count > 1) marker.message += ` (${count} checks fail this way.)`
  const errorCount = markers.filter(m => m.severity === 'error').length
  return { compiled: errorCount === 0 && exitCode === 0, diagnostics: markers, message: errorCount === 0 && exitCode !== 0 ? 'The compiler stopped without an error message.' : null }
}
