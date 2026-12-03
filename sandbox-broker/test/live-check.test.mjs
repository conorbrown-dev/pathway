// The compile-only check behind the editor's live Rust errors. Compiles with the local rustc when
// it's installed (CI sets PATHWAY_REQUIRE_RUSTC); the command shape is checked either way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkFixtureFor, checkResult, validateRequest } from '../src/evaluator.mjs'

const hasRustc = spawnSync('rustc', ['--version']).status === 0
const skip = !hasRustc && !process.env.PATHWAY_REQUIRE_RUSTC
const solution = readFileSync(fileURLToPath(new URL('./rust-solutions/rust-bindings-types.pass.rs', import.meta.url)), 'utf8')

const starter = `fn add_points(current: u8, earned: u8) -> u8 {
    todo!()
}

fn midpoint(a: u8, b: u8) -> u8 {
    todo!()
}

fn average_cents(total_cents: u64, count: u32) -> f64 {
    todo!()
}

fn next_tick(tick: u16) -> u16 {
    todo!()
}
`

function check(slug, code) {
  const fixture = checkFixtureFor(slug, code)
  assert.ok(fixture, `no check for ${slug}`)
  const workspace = mkdtempSync(join(tmpdir(), `check-${slug}-`))
  for (const [path, contents] of Object.entries(fixture.files)) writeFileSync(join(workspace, path), contents)
  const command = fixture.command.map(part => part.replaceAll('/workspace', workspace))
  const result = spawnSync(command[0], command.slice(1), { encoding: 'utf8', timeout: 60_000 })
  return checkResult(fixture, result.status ?? 1, result.stdout, result.stderr)
}

test('a live check compiles the graded file to metadata only and runs nothing', () => {
  const fixture = checkFixtureFor('rust-bindings-types', solution)
  const [shell, flag, script] = fixture.command
  assert.equal(shell, '/bin/sh')
  assert.equal(flag, '-c')
  assert.match(script, /^cd \/workspace && rustc --error-format=json --edition=2024 \/workspace\/main\.rs --emit=metadata -o \/workspace\/__pathway_check\.rmeta$/)
  assert.doesNotMatch(script, /&& \/workspace\/main|\.\/main/, 'the program is never run')
  // The checks are compiled too, so a missing function or a wrong signature shows up live.
  assert.match(fixture.files['main.rs'], /assert_eq!/)
})

test('live checks keep #[test] graders and crate-linking compiles, and skip other languages', () => {
  assert.match(checkFixtureFor('rust-debugging-tests', solution).command[2], /rustc --error-format=json --edition=2024 --test \/workspace\/main\.rs --emit=metadata/)
  assert.match(checkFixtureFor('rust-serde-formats', solution).command[2], /pathway-rustc --error-format=json \/workspace\/main\.rs --emit=metadata/)
  assert.equal(checkFixtureFor('python-functions', 'def greet(name): return name'), null)
  assert.equal(validateRequest({ lessonSlug: 'rust-bindings-types', code: solution }), null)
})

test('a timed-out check reports no errors rather than stale ones', () => {
  const fixture = checkFixtureFor('rust-bindings-types', solution)
  assert.deepEqual(checkResult(fixture, 124, '', ''), { compiled: null, diagnostics: [], message: 'The compiler took too long to check this code.' })
})

test('a correct solution and the untouched starter code show no problems', { skip }, () => {
  assert.deepEqual(check('rust-bindings-types', solution), { compiled: true, diagnostics: [], message: null })
  // Unused parameters in functions that still say todo!() are expected, not warnings.
  assert.deepEqual(check('rust-bindings-types', starter).diagnostics, [])
})

test('errors in the learner code keep their exact place and the compiler hint', { skip }, () => {
  const code = starter
    .replace('fn add_points(current: u8, earned: u8) -> u8 {\n    todo!()', 'fn add_points(current: u8, earned: u8) -> u8 {\n    current + earned as u16')
    .replace('fn midpoint(a: u8, b: u8) -> u8 {\n    todo!()', 'fn midpoint(a: u8, b: u8) -> u8 {\n    let unused = a;\n    b')
  const result = check('rust-bindings-types', code)
  assert.equal(result.compiled, false)
  const mismatch = result.diagnostics.find(d => /mismatched types/.test(d.message))
  assert.deepEqual({ severity: mismatch.severity, line: mismatch.line, column: mismatch.column, endLine: mismatch.endLine }, { severity: 'error', line: 2, column: 15, endLine: 2 })
  assert.match(mismatch.message, /expected `u8`, found `u16`/)
  const unused = result.diagnostics.find(d => d.severity === 'warning')
  assert.equal(unused?.line, 6)
  assert.match(unused.message, /unused variable: `unused`/)
})

test('errors the checks hit point at the function they are about', { skip }, () => {
  const wrongType = check('rust-bindings-types', starter.replace('count: u32) -> f64 {\n    todo!()', 'count: u32) -> u64 {\n    total_cents / count as u64'))
  const averages = wrongType.diagnostics.filter(d => d.severity === 'error')
  assert.equal(averages.length, 1, 'the same failure in several checks is one marker')
  assert.equal(averages[0].line, 9)
  assert.equal(averages[0].column, null)
  assert.match(averages[0].message, /Check the parameter and return types of average_cents\. \(3 checks fail this way\.\)$/)

  const misspelt = check('rust-bindings-types', starter.replace('fn midpoint', 'fn mid_point'))
  assert.equal(misspelt.diagnostics.length, 1)
  assert.match(misspelt.diagnostics[0].message, /The checks use `midpoint`, but your code doesn't define it/)
  assert.equal(misspelt.diagnostics[0].line, 5, 'placed on the similarly named function')
})

test('an unclosed brace is reported in the learner code, not at the end of the checks', { skip }, () => {
  const result = check('rust-bindings-types', starter.replace(/\}\n$/, ''))
  assert.equal(result.compiled, false)
  assert.equal(result.diagnostics.length, 1)
  assert.ok(result.diagnostics[0].line >= 1 && result.diagnostics[0].line <= 15, JSON.stringify(result.diagnostics[0]))
})
