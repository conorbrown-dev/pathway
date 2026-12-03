// Per-check grading for Rust exercises (src/rust-report.mjs): each check runs on its own, the
// counter adds up what passed, and every message names the learner's function, the input, what
// came back and what was expected. Compile errors point at the learner's own lines.
// The parser tests run anywhere; the end-to-end tests need rustc (CI sets PATHWAY_REQUIRE_RUSTC).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluationResult, fixtureFor } from '../src/evaluator.mjs'
import { checkSites, learnerItems, maskRust } from '../src/rust-report.mjs'

const solutionsDir = fileURLToPath(new URL('./rust-solutions/', import.meta.url))
const hasRustc = spawnSync('rustc', ['--version']).status === 0
const needsRustc = { skip: !hasRustc && !process.env.PATHWAY_REQUIRE_RUSTC ? 'rustc is not installed' : false }
const reference = readFileSync(join(solutionsDir, 'rust-bindings-types.pass.rs'), 'utf8')

function grade(slug, code) {
  const fixture = fixtureFor(slug, code)
  const workspace = mkdtempSync(join(tmpdir(), `${slug}-report-`))
  for (const [path, contents] of Object.entries(fixture.files)) writeFileSync(join(workspace, path), contents)
  const command = fixture.command.map(part => part.replaceAll('/workspace', workspace))
  const run = spawnSync(command[0], command.slice(1), { encoding: 'utf8', env: { ...process.env, RUST_BACKTRACE: '0' }, timeout: 60_000 })
  return evaluationResult(fixture, run.status ?? 1, `${run.stdout}${run.stderr}`, { stdout: run.stdout, stderr: run.stderr })
}

const part = (result, name) => result.checks.find(check => check.name === name)

test('masking blanks comments and strings but keeps line numbers', () => {
  const masked = maskRust('let a = "fn fake() {}"; // fn other()\nfn real() {}')
  assert.doesNotMatch(masked, /fake|other/)
  assert.match(masked, /fn real/)
  assert.equal(masked.split('\n').length, 2)
})

test('finds the learner\'s functions, types and macros with their lines', () => {
  const items = learnerItems('struct Lease { name: String }\n\nimpl Lease {\n    fn new(name: &str) -> Self { Lease { name: name.into() } }\n}\n\nfn hand_over(lease: Lease) -> usize {\n    lease.name.len()\n}\nmacro_rules! twice { ($e:expr) => { $e * 2 } }\n')
  assert.deepEqual(items.functions.map(fn => [fn.name, fn.line]).sort(), [['hand_over', 7], ['new', 4]])
  assert.ok(items.types.has('Lease'))
  assert.equal(items.typeLines.get('Lease'), 1)
  assert.ok(items.macros.has('twice'))
})

test('names the function each check tests', () => {
  const code = 'struct Counter;\nimpl Counter { fn new() -> Self { Counter } }\nfn total(xs: &[u32]) -> u32 { xs.iter().sum() }\nfn label(n: u32) -> String { n.to_string() }\n'
  const grader = [
    'fn main() {',
    '    assert_eq!(total(&[1, 2]), 3, "total adds the values");',
    '    let text = label(7);',
    '    assert_eq!(text, "7", "label prints the number");',
    '    let lock = std::sync::Mutex::new(0);',
    '    assert_eq!(*lock.lock().unwrap(), 0, "label is used below");',
    '    assert!(std::mem::size_of::<Counter>() == 0, "a unit struct takes no space");',
    '}',
  ].join('\n')
  const source = `${code}\n${grader}`
  const sites = checkSites(source, code.length + 1, learnerItems(code))
  assert.deepEqual(sites.map(site => site.part), ['total', 'label', 'label', 'Counter'])
  assert.equal(sites[0].line, 7)
})

test('a Rust fixture is instrumented so each check reports on its own', () => {
  const fixture = fixtureFor('rust-bindings-types', reference)
  assert.ok(fixture.rust)
  assert.ok(fixture.files['main.rs'].startsWith(reference), 'the learner\'s code comes first, so line numbers match the editor')
  assert.ok(fixture.command.some(part => part.includes('--error-format=json')))
})

test('a correct answer passes every check', needsRustc, () => {
  const result = grade('rust-bindings-types', reference)
  assert.equal(result.passed, true, result.feedback)
  assert.equal(result.passingTests, result.totalTests)
  assert.ok(result.totalTests > 4)
  assert.deepEqual(result.checks.map(check => check.name), ['add_points', 'midpoint', 'average_cents', 'next_tick'])
  assert.ok(result.checks.every(check => check.passed && check.passingChecks === check.totalChecks))
})

test('one wrong function costs only its own checks, not the whole counter', needsRustc, () => {
  const code = reference.replace('((a as u16 + b as u16) / 2) as u8', 'a / 2 + b / 2')
  const result = grade('rust-bindings-types', code)
  assert.equal(result.passed, false)
  const midpoint = part(result, 'midpoint')
  assert.equal(midpoint.passed, false)
  assert.ok(midpoint.passingChecks < midpoint.totalChecks)
  assert.equal(result.passingTests, result.totalTests - (midpoint.totalChecks - midpoint.passingChecks), 'the counter adds up the checks that passed')
  for (const name of ['add_points', 'average_cents', 'next_tick']) assert.equal(part(result, name).passed, true, name)
  assert.equal(midpoint.line, 5)
  const detail = midpoint.details.join('\n')
  assert.match(detail, /`midpoint\([^`]*\)` returned `\d+`, but it should be `\d+`/)
  assert.match(detail, /This check: /)
  assert.match(result.feedback, /^\d+ of \d+ checks passed\. midpoint needs a fix\./)
})

test('a panic in the learner\'s code names the input and the line', needsRustc, () => {
  const code = reference.replace('current.saturating_add(earned)', 'current.checked_add(earned).unwrap()')
  const result = grade('rust-bindings-types', code)
  const addPoints = part(result, 'add_points')
  assert.equal(addPoints.passed, false)
  assert.match(addPoints.details.join('\n'), /`add_points\([^`]*\)` panicked: .*\(your code, line 2, in add_points\)/)
  assert.equal(part(result, 'next_tick').passed, true, 'checks after the panic still run')
})

test('compile errors point at the learner\'s line and function, without the rustc noise', needsRustc, () => {
  const code = reference
    .replace('((a as u16 + b as u16) / 2) as u8', '{ let total: u16 = a + b; (total / 2) as u8 }')
    .replace(/fn next_tick[\s\S]*$/, '')
  const result = grade('rust-bindings-types', code)
  assert.equal(result.passed, false)
  assert.equal(result.passingTests, 0)
  assert.match(result.feedback, /^Your code didn't compile/)
  assert.match(result.feedback, /Line 7, in midpoint: mismatched types .*\[E0308\]/)
  assert.match(result.feedback, /The checks use `next_tick`, but your code doesn't define it/)
  assert.doesNotMatch(result.feedback, /-->|\^\^\^|For more information about this error/)
  assert.equal(result.feedback.match(/next_tick/g).length, 1, 'repeated errors are shown once')
  assert.equal(part(result, 'midpoint').line, 7)
})

test('an unclosed brace points at the learner\'s line, not the grader', needsRustc, () => {
  const result = grade('rust-bindings-types', reference.replace(/tick\.wrapping_add\(1\)\n\}/, 'tick.wrapping_add(1)\n'))
  assert.match(result.feedback, /Line 14: this file contains an unclosed delimiter/)
  assert.doesNotMatch(result.feedback, /assert_eq!/)
})

test('the learner\'s own assert_eq! keeps working as usual', needsRustc, () => {
  const code = reference.replace('tick.wrapping_add(1)', '{ assert_eq!(1 + 1, 2); tick.wrapping_add(1) }')
  assert.equal(grade('rust-bindings-types', code).passed, true)
})
